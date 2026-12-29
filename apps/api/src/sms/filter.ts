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

// Check the entire original message, including any footer, before extracting fields.
export function containsSecret(body: string) {
  const text = body
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
  const compact = text.toLowerCase().replace(/[\s._:/–—-]+/g, '')
  return (
    /otp|onetime(?:pass|pwd|pin|code|key)|pass(?:word|code|wd)|cvv|cvc|verificationcode|securitycode|authenticationcode|authori[sz]ationcode|do(?:not|n['’]?t)share|nevershare/.test(
      compact,
    ) ||
    /(?:^|[^a-z])(?:[miut]?pin|upi[- ]?pin|pwd|2fa|mfa|code|login|sign[- ]?in|verify|verification|authenticate|authentication|authorize|authorise|valid for|expires? in)(?![a-z])/i.test(
      text,
    ) ||
    /ओटीपी|वनटाइमपास|पासवर्ड|सत्यापनकोड|गोपनीयकोड|ओटिपी|ஓடிபி|ஓடீபீ|கடவுச்சொல்|ஒருமுறைகடவு|சரிபார்ப்புக்குறியீடு/.test(
      compact,
    )
  )
}

export function isBankAlert(sender: string, body: string) {
  if (!isBankSender(sender) || body.length > 16000 || containsSecret(body)) return false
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
  const posted =
    /\b(?:debited|credited|dr|cr|withdrawn|deposited|spent|paid|received|sent|transferred|refunded|remitted)\b/i.test(
      text,
    )
  const transaction =
    /\b(?:txn|transaction)\b/i.test(text) &&
    /\b(?:a\/c|acct|account|upi|imps|neft|rtgs|card)\b/i.test(text)
  return money && (posted || transaction)
}
