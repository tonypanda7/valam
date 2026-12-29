import { paymentText } from './filter'
import { bankTime, clockToken, fields } from './fields'
import { parseDate } from '../statement-pdf'
import type { ParesedTransaction } from './sarvamService'

export { fields }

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
export function postingTime(source: string | ReturnType<typeof bankTime>, receivedAt: Date) {
  const { bankDate, bankClock } = typeof source === 'string' ? bankTime(source) : source
  const date = bankDate && parseDate(bankDate)
  const clock = bankClock?.match(clockToken)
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
