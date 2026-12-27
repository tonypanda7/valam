import { paymentText } from './filter'
import { parseDate } from '../statement-pdf'
import type { ParesedTransaction } from './sarvamService'

// Account labels can describe either party. Prefer the movement's subject,
// and never use a later remitter/beneficiary field as the user's account.
function ownAccount(text: string, direction: 'EXPENSE' | 'INCOME' | null) {
  const candidates = text.matchAll(
    /\b(?:(?:a\s*\/\s*c|acct|account|card)\b[ .:#-]*(?:(?:no|number)\b[ .:#-]*)?(?:ending(?: in| with)?\b[ .:#-]*)?[x*]*|[x*]{2,})(\d{2,18})\b/gi,
  )
  const possible = new Set<string>()
  for (const m of candidates) {
    const before = text.slice(0, m.index).trimEnd()
    const after = text.slice(m.index + m[0].length)
    if (
      /\b(?:remitter|sender|payer|payee|beneficiary|recipient|receiver)(?:['’]s)?(?: bank)?[. :\-]*$/i.test(
        before,
      )
    )
      continue
    if (direction === 'INCOME' && /\b(?:from|by)\s*(?:bank)?$/i.test(before)) continue
    if (direction === 'EXPENSE' && /\b(?:to|into)\s*(?:bank)?$/i.test(before)) continue
    const digits = m[1].slice(-4)
    if (
      /\b(?:your|credited to|credited into|debited from)(?: (?:your )?bank)?$/i.test(before) ||
      /^\s+(?:(?:has been|is|was)\s+)?(?:debited|credited|dr|cr)\b/i.test(after)
    )
      return digits
    possible.add(digits)
  }
  return possible.size === 1 ? [...possible][0] : null
}

// Work in integer paise. Never use an available balance, limit or fee as
// evidence for a different amount returned by the model.
export function fields(body: string) {
  const text = paymentText(body)
  const amounts: number[] = []
  let balance: number | null = null
  const currency =
    /(?:\bINR|\bRs\.?|₹)\s*:?\s*(\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?!\d|[.,]\d)/gi
  for (const m of text.matchAll(currency)) {
    const value = Number(m[1].replaceAll(',', '') + (m[2] ?? '').padEnd(2, '0'))
    const before = text.slice(Math.max(0, m.index - 45), m.index)
    if (/\b(?:bal(?:ance)?|available funds|avl|avail)\b[. :\-]*(?:is|of)?\s*$/i.test(before))
      balance = value
    else if (
      !/\b(?:limit|lmt|fees?|charges?|gst|tax|outstanding|due)\b[. :\-]*(?:is|of)?\s*$/i.test(
        before,
      )
    )
      amounts.push(value)
  }
  const incoming =
    /\b(?:transferred|sent|paid|remitted) to your (?:bank )?(?:account|acct|a\/c)\b/i.test(text)
  const debit =
    !incoming && /\b(?:debited|dr|withdrawn|spent|paid|sent|transferred to)\b/i.test(text)
  const credit = incoming || /\b(?:credited|cr|deposited|received|refunded)\b/i.test(text)
  const direction = debit === credit ? null : debit ? ('EXPENSE' as const) : ('INCOME' as const)
  const accountNumber = ownAccount(text, direction)
  const remitter = text.match(
    /\b(?:NEFT|RTGS|IMPS)\s+(?:by|from)\s+(?:(?:sender|remitter)[: ]+)?([^,;|]+)/i,
  )
  const upi = text.match(/\bUPI\/(?:(?:P2[AMP]|DR|CR)\/)?\d{10,18}\/([^/;|,]+)/i)
  const labelled = text.match(
    /\b(?:payee|merchant|beneficiary|remitter|sender)(?: name)?\s*[:=-]\s*([^;,|/]+)/i,
  )
  const candidates = [
    ...text.matchAll(
      /\b(to|from|at|info:)\s+(?!(?:your |a\/c|acct|account|card|INR\b|Rs\b|[x*]+\d|\d|₹))([^;|,]+?)(?=\s+(?:on |via |thru |upi\b|bal\b|avl\b|ref\b|using |for |at \d)|[;,|]|\.\s|$)/gi,
    ),
  ].filter((m) => !/\b(?:bank|a\/c|account|acct|card|xx+\d+)\b/i.test(m[2]))
  const party =
    candidates.find((m) => m[1].toLowerCase() === (credit ? 'from' : 'to')) ?? candidates[0]
  const card = text.match(/@UPI_([^;|,]+?)\s+\d{2}-\d{2}-\d{4}\b/i)
  const description = (labelled?.[1] ?? upi?.[1] ?? remitter?.[1] ?? card?.[1] ?? party?.[2])
    ?.trim()
    .replace(/[.\s]+$/, '')
    .slice(0, 120)
  return { amounts, balance, direction, accountNumber, description }
}

// Undefined means extraction is uncertain. The caller batches only these alerts.
export function extractSms(body: string): ParesedTransaction | undefined {
  const { amounts, balance, direction, accountNumber, description } = fields(body)
  if (
    !direction ||
    amounts.length !== 1 ||
    amounts[0] <= 0 ||
    amounts[0] > 5000000000 ||
    /\b(?:self|own account|reversal|refund|failed|mandate|request|credit limit|reward|cashback|statement|points|bonus|loan|if (?:you )?(?:have )?(?:paid|received))\b/i.test(
      paymentText(body),
    )
  )
    return
  return {
    type: direction,
    amount: amounts[0],
    accountNumber,
    balance,
    bankName: null,
    description: description || (direction === 'INCOME' ? 'Credit' : 'Debit'),
    dateTime: null,
  }
}

// Indian bank timestamps are local wall times. A date alone does not assert
// a transaction time; receipt time is kept separately for audit and ordering.
export function postingTime(body: string, receivedAt: Date) {
  const text = paymentText(body)
  const rawDate = text.match(
    /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}(?:[-/.]\d{1,2}[-/.]|[ ./-][a-z]{3,9}[ ./-])(?:\d{4}|\d{2}))\b/i,
  )
  const date = rawDate && parseDate(rawDate[0])
  const clock = text.match(/\b(\d{1,2}):(\d\d)(?::(\d\d))?\s*(am|pm)?\b/i)
  const receiptDay = new Date(+receivedAt + 19800000).toISOString().slice(0, 10)
  if (!clock) {
    const recordedAt = date && date !== receiptDay ? new Date(date + 'T12:00:00+05:30') : receivedAt
    return { recordedAt, timeSource: date ? 'date' : 'receipt' }
  }
  let hour = Number(clock[1])
  if (hour > 23 || +clock[2] > 59 || +(clock[3] ?? 0) > 59 || (clock[4] && (hour < 1 || hour > 12)))
    throw Error('Invalid bank timestamp')
  if (clock[4]) hour = (hour % 12) + (clock[4].toLowerCase() === 'pm' ? 12 : 0)
  const recordedAt = new Date(
    `${date || receiptDay}T${String(hour).padStart(2, '0')}:${clock[2]}:${clock[3] ?? '00'}+05:30`,
  )
  if (!date && +recordedAt - +receivedAt > 43200000)
    recordedAt.setUTCDate(recordedAt.getUTCDate() - 1)
  return { recordedAt, timeSource: 'bank' }
}
