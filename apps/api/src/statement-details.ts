import { parseDate } from './statement-pdf'

// Narrations describe the payment rail, not necessarily the issuing bank.
// Preserve empty fields: a missing remark must not shift a reference into its slot.
export function statementDetails(text: string, day: string) {
  const stamp = text.match(
    /(?:^|[ /-])(\d\d\/\d\d\/(?:\d{4}|\d{2}))\s+((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\/\d+)?$/,
  )
  const time = stamp && parseDate(stamp[1]) === day ? stamp[2] : undefined
  const body = stamp ? text.slice(0, stamp.index) : text
  const fields = body.split('/').map((s) => s.trim())
  const upi = /^UPI\/(?:P2[AMP]|DR|CR)\/\d{10,18}\//i.test(body)
  let remark = body.match(/(?:^|[;|/ ])(?:note|remarks?|memo)\s*[:=]\s*([^;|/]+)/i)?.[1]
  if (upi && !remark) {
    const [, mode, , , first, second, third] = fields
    if (/^(DR|CR)$/i.test(mode)) {
      if (/^[a-z]{4}$/i.test(first) && /^(?:\*+|x{2,})|@/i.test(second ?? '')) remark = third
    } else {
      // A bank code followed by the remark and a trailing separator,
      // or a remark followed by the receiving institution.
      remark = /^[A-Z]{4}$/.test(first ?? '') && fields.at(-1) === '' && second ? second : first
    }
  }
  const candidate = remark?.trim()
  const note =
    candidate &&
    candidate.length <= 500 &&
    /\p{L}/u.test(candidate) &&
    !/@|\*{2}|\d{6}|\bbank\b/i.test(candidate) &&
    !/^(?:upi(?:intent|payment|transaction)?|pay(?:ing|to|vi[a]?|fo[r]?|men[t]?)?|paid(?:v(?:i[a]?)?)?|custref|na|none|null|(?:paidvia|sentusing)(?:gpay|googlepay|phonepe|paytm))$/i.test(
      candidate.replace(/\s/g, ''),
    )
      ? candidate
      : undefined
  return { party: upi ? fields[3] : body, note, time }
}

export function noteCategory(note?: string) {
  if (!note) return
  if (/\b(gym|fitness|yoga|workout|medicine|doctor|pharmacy)\b/i.test(note)) return 'Health'
  if (/\b(dress|clothes|shoes|shopping)\b/i.test(note)) return 'Shopping'
  if (/\b(food|lunch|breakfast|dinner|groceries|snacks|coffee)\b/i.test(note)) return 'Food'
  if (/\b(bus|train|metro|taxi|cab|petrol|fuel)\b/i.test(note)) return 'Transport'
  if (/\b(electricity|broadband|recharge|rent)\b/i.test(note)) return 'Bills'
  if (/\b(movie|cinema|concert)\b/i.test(note)) return 'Entertainment'
}
