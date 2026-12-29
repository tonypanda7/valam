// Shared by Android inbox sync, daily sync and pasted alerts. No server dependencies.
import { senderCode } from './banks'
import { containsSecret, isBankAlert, paymentText } from './filter'
import { bankReference, bankTime, fields } from './fields'

export type RawSms = { smsId: string; sender: string; timeStamp: number; smsBody: string }

// Only a short name, never a UPI address, phone number, URL or free-form note.
export function isPaymentName(value: string) {
  return (
    value.length <= 64 &&
    /^[\p{L}\p{M} .&'’_-]+$/u.test(value) &&
    /\p{L}/u.test(value) &&
    !/\b(?:call|share|visit|click|http|www|ref|message|note|remarks?|balance|available|contact|please|your|you)\b/i.test(
      value,
    ) &&
    !containsSecret(value)
  )
}

function payment({ smsId, sender, timeStamp, smsBody }: RawSms) {
  const code = senderCode(sender)
  if (!code || !isBankAlert(sender, smsBody)) return
  if (!/^(?:\d{1,20}|[a-f0-9]{64})$/.test(smsId)) return
  const text = paymentText(smsBody)
  const { amounts, direction, accountNumber, balance, description } = fields(text)
  // Never fall back to uploading an unclear message for remote parsing.
  if (!direction || amounts.length !== 1 || amounts[0] <= 0 || amounts[0] > 5_000_000_000) return
  if (
    /\b(?:request|if (?:you )?(?:have )?(?:paid|received)|reward points|credit limit)\b/i.test(text)
  )
    return
  const name = description?.split(/\.\s+|\s+(?:on|via|ref|upi|bal|avl|for|at)\s+/i)[0].trim()
  return {
    smsId,
    sender: code,
    timeStamp,
    amount: amounts[0],
    type: direction,
    accountNumber,
    balance: Number.isSafeInteger(balance) ? balance : null,
    description: name && isPaymentName(name) ? name : null,
    reference: bankReference(text),
    merchantPayment: /\bUPI\/(?:P2M\/|DR\/\d+\/[^/]+\/[A-Z]{4}\/q\d{8,}\/)/i.test(text),
    ...bankTime(text),
  }
}

export type SmsPayment = NonNullable<ReturnType<typeof payment>>

export function smsUpload(messages: RawSms[]) {
  const payments: SmsPayment[] = []
  for (const message of messages) {
    const item = payment(message)
    if (item) payments.push(item)
  }
  return payments.length ? { payments } : null
}
