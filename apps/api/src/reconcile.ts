type Payment = {
  account: string | null
  reference: string | null
  merchant: string
  narration?: string
  recordedAt: Date
  paise: number
}

// Only accept labelled bank identifiers, never phone numbers or amounts.
export function bankReference(text: string) {
  const token = text.match(
    /\b(?:UPI(?:\/P2[AMP])?|RRN|UTR|IMPS|NEFT|REF(?:ERENCE)?)(?:\s*(?:REF|NO|ID|NUM(?:BER)?))*[. :#/-]+([A-Z0-9]{12,22})\b/i,
  )?.[1]
  return token && /\d{6}/.test(token) ? token.toUpperCase() : null
}
function ref(p: Payment) {
  const raw = p.reference?.toUpperCase()
  return raw && /^[A-Z0-9]{12,22}$/.test(raw) && /\d{6}/.test(raw)
    ? raw
    : (bankReference(raw ?? '') ?? bankReference(p.narration ?? p.merchant))
}
const istDay = (date: Date) => Math.floor((+date + 19800000) / 86400000)
export function comparePayment(a: Payment, b: Payment) {
  if (a.paise !== b.paise) return
  const leftAccount = a.account === '0000' ? '' : (a.account ?? '')
  const rightAccount = b.account === '0000' ? '' : (b.account ?? '')
  if (!leftAccount.endsWith(rightAccount) && !rightAccount.endsWith(leftAccount)) return
  const known = leftAccount.length === 4 && rightAccount.length === 4
  const days = Math.abs(istDay(a.recordedAt) - istDay(b.recordedAt))
  const left = ref(a),
    right = ref(b)
  if (left && left === right && days <= 7) return known ? 'exact' : 'review'
  if (days <= 3) return 'review'
}
