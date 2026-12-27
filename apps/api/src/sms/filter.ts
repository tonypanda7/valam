// Shared with the Expo inbox reader. Keep this module free of server dependencies.
import { bankFromSender } from './banks'

export function isBankSender(sender: string) {
  return !!bankFromSender(sender)
}

export function paymentText(body: string) {
  return body
    .replace(/\s+/g, ' ')
    .split(
      /\b(?:not you\?|if not (?:you|done by you)|dial 1930|to report fraud|if unauthori[sz]ed)/i,
    )[0]
    .trim()
}

export function isBankAlert(sender: string, body: string) {
  if (!isBankSender(sender) || /\b(?:otp|password|one[- ]time pin|verification code)\b/i.test(body))
    return false
  const text = paymentText(body)
  if (
    /\b(?:will be|to be|scheduled|upcoming|pending|processing|initiated|collect request|pre[- ]debit|minimum due|due date|kyc|offer|newsletter|lottery|click here|not (?:been )?(?:debited|credited|paid|processed|successful)|unsuccessful|no amount (?:has been )?(?:debited|credited))\b/i.test(
      text,
    )
  )
    return false
  if (
    /\b(?:failed|insufficient funds|unsuccessful|declined|rejected|cancelled|reversed|timed out)\b/i.test(
      text,
    ) &&
    !/\b(?:refund|reversal)\b.*\bcredited\b/i.test(text)
  )
    return false
  const money = /(?:\bINR|\bRs\.?|₹)\s*:?\s*\d/i.test(text)
  const movement =
    /\b(?:debited|credited|debit|credit|dr|cr|withdrawn|deposited|spent|paid|received|sent|transferred|transfer|refunded|txn|transaction|purchase|payment)\b/i.test(
      text,
    )
  const account = /\b(?:a\/c|acct|account|upi|imps|neft|rtgs|card|bank)\b/i.test(text)
  return money && (movement || account)
}
