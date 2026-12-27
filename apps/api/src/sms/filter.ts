// Shared with the Expo inbox reader. Keep this module free of server dependencies.
const bankIds = new Set([
  'AXISBK',
  'AXIS',
  'CANBNK',
  'CANARA',
  'CANARA BANK',
  'INDBNK',
  'HDFCBK',
  'HDFC',
  'ICICIB',
  'ICICI',
  'SBIN',
  'SBI',
  'SBIBNK',
  'SBIINB',
  'KOTAK',
  'KOTAKB',
  'PAYTM',
])
const telecom = [
  'AIRTEL',
  'AIRINF',
  'AIRPRM',
  'AIRTL',
  'VODAFO',
  'VODAF',
  'VDFN',
  'VIINDI',
  'IDEA',
  'BSNL',
  'MTNL',
  'RJIO',
  'JIOSMS',
  'JIOPRO',
  'JIOOFR',
  'JIOCARE',
  'JIOINF',
  'TATAPL',
  'TATASK',
  'TATADO',
  'DISHTV',
  'ACTFIB',
  'HATHWY',
]
export function isBankSender(sender: string) {
  const id = sender
    .toUpperCase()
    .replace(/^[A-Z]{2}-/, '')
    .replace(/-[A-Z]$/, '')
  return (
    !telecom.some((prefix) => id.startsWith(prefix)) &&
    (bankIds.has(id) || /^[A-Z]{2}-[A-Z0-9]{6}(?:-[ST])?$/i.test(sender))
  )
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
  const known = bankIds.has(
    sender
      .toUpperCase()
      .replace(/^[A-Z]{2}-/, '')
      .replace(/-[A-Z]$/, ''),
  )
  const account = /\b(?:a\/c|acct|account|upi|imps|neft|rtgs|card|bank)\b/i.test(text)
  return money && (movement || (known && account)) && (known || account)
}
