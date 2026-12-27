import { paymentText } from './filter'
import { parseDate } from '../statement-pdf'
import type { ParesedTransaction } from './sarvamService'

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
      !/\b(?:limit|fees?|charges?|gst|tax|outstanding|due)\b[. :\-]*(?:is|of)?\s*$/i.test(before)
    )
      amounts.push(value)
  }
  const debit = /\b(?:debited|dr|withdrawn|spent|paid|sent|transferred to)\b/i.test(text)
  const credit = /\b(?:credited|cr|deposited|received|refunded)\b/i.test(text)
  const direction = debit === credit ? null : debit ? ('EXPENSE' as const) : ('INCOME' as const)
  const account = text.match(
    /\b(?:a\s*\/\s*c|acct|account|card)\b[ .:#-]*(?:(?:no|number|ending(?: in)?)\b[ .:#-]*)?[x*]*(\d{2,18})\b/i,
  )
  const accountNumber = account?.[1].slice(-4) ?? null
  const upi = text.match(/\bUPI\/(?:P2[AMP]\/)?\d{10,18}\/([^/;|,]+)/i)
  const party = text.match(
    /\b(?:to|from|at|info:)\s+(?!(?:your |a\/c|acct|account|card|INR\b|Rs\b|[x*]+\d|\d|₹))([^;|,]+?)(?=\s+(?:on |via |thru |upi\b|bal\b|avl\b|ref\b|using |for |at \d)|[;,|]|\.\s|$)/i,
  )
  const description = (upi?.[1] ?? party?.[1])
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
