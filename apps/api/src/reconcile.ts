type Payment = {
  account: string | null
  bank?: string
  timeSource?: string | null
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
const istDay = (date: Date) => Math.floor((+date + 19800000) / 86400000)
export function paymentKey(p: Payment) {
  if (
    !p.bank ||
    !p.account ||
    p.account === '0000' ||
    p.account.length !== 4 ||
    p.timeSource !== 'bank'
  )
    return
  return `${p.bank}:${p.account}:${p.paise}:${p.recordedAt.toISOString()}`
}
export function comparePayment(a: Payment, b: Payment) {
  // Partial account masks are resolved by resolveBank before matching.
  if (!a.account || a.account === '0000' || a.account !== b.account || a.paise !== b.paise) return
  if (a.bank && b.bank && a.bank !== b.bank) return
  if (istDay(a.recordedAt) !== istDay(b.recordedAt)) return
  if (a.timeSource !== 'bank' || b.timeSource !== 'bank') return 'review'
  if (+a.recordedAt !== +b.recordedAt) return
  const key = paymentKey(a)
  return key && key === paymentKey(b) ? 'exact' : 'review'
}
