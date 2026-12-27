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
    if (/^[a-z]{4}$/i.test(first) && third && (/^(DR|CR)$/i.test(mode) || second?.includes('@'))) {
      // The payer's remark follows the handle, even when the handle
      // has been shortened and no longer contains an @ sign.
      remark = third
    } else if (/^(DR|CR)$/i.test(mode)) {
      if (second?.includes('@')) remark = third
      else if (first?.includes('@')) remark = second
      else if (!second && !/^[A-Z]{4}$/.test(first)) remark = first
    } else {
      // A bank code followed by the remark and a trailing separator,
      // or a remark followed by the receiving institution.
      remark = /^[A-Z]{4}$/.test(first ?? '') && fields.at(-1) === '' && second ? second : first
    }
  }
  const candidate = remark
    ?.replace(/\s*(?:\b(?:ref(?:erence)?|rrn|utr)(?:\s*no\.?)?\s*[:#-]?\s*)?\d{10,18}\b.*$/i, '')
    .trim()
  const note =
    candidate &&
    candidate.length <= 500 &&
    /\p{L}/u.test(candidate) &&
    !/@|\*{2}|\d{6}|\bbank\b|^(?:sent|pa|mops|exec)$/i.test(candidate) &&
    !/^(?:upi(?:intent|payment|transaction)?|pay(?:ing|to|vi[a]?|fo[r]?|men[t]?)?|paid(?:v(?:i[a]?)?)?|custref|na|none|null|(?:paidvia|sentusing|paymentfrom|paidusing|sentvia)(?:gpay|googlepay|phonepe|paytm))$/i.test(
      candidate.replace(/\s/g, ''),
    )
      ? candidate
      : undefined
  const transfer = body.match(/^(?:NEFT|RTGS)\*[^*]+\*[^*]+\*([^*]+)/i)
  const party = upi
    ? fields[3]
    : (transfer?.[1] ?? (/^IMPS\/\d+\/[^/]*XX\d+|^INTEREST CREDIT$/i.test(body) ? '' : body))
  return { party, note, time }
}

export function noteCategory(note?: string) {
  if (!note) return
  if (/\b(gym|gim|fitness|yoga|workout|medicine|doctor|pharmacy)\b/i.test(note)) return 'Health'
  if (/\b(dress|clothes|shoes|shopping)\b/i.test(note)) return 'Shopping'
  if (/\b(food|lunch|breakfast|dinner|groceries|snacks|coffee)\b/i.test(note)) return 'Food'
  if (/\b(bus|train|metro|taxi|cab|petrol|fuel)\b/i.test(note)) return 'Transport'
  if (/\b(electricity|broadband|recharge|rent)\b/i.test(note)) return 'Bills'
  if (/\b(movie|cinema|concert)\b/i.test(note)) return 'Entertainment'
}
