import { bankNameFor } from './sms/banks'
import { sarvam } from './finance'

const generic =
  /^(?:web(?: upi)?|online|internet|payment|transfer|upi|imps|neft|rtgs|pos|p2[amp]|dr|cr|atm|ref|txn|cash(?: dep(?:osit)?)?|account (?:credit|debit)|debit|credit|bank payment|unknown|merchant|n\/a|none|null)$/i
const place =
  /^(?:[A-Z]{2}\s+)?(?:pollachi|noida|chennai|bengaluru|bangalore|mumbai|delhi|coimbatore|hyderabad|pune|gurugram|kolkata|india)$/i
const unclear =
  /(?:\b(?:TN|KA|MH|UP|IN)\s+[A-Z]+$|\b(?:pollachi|noida|chennai|bengaluru|bangalore|mumbai|delhi|coimbatore|hyderabad|pune|gurugram|kolkata)$|\b(?:web|online|terminal|gateway|payment|unknown|cash dep|noreal)\b)/i

// Take only a possible name span. Strip identifiers before any model call.
export function nameFragment(raw: string) {
  const text = raw
    .replace(/https?:\/\/\S+|[\w.-]+@[\w.-]+/gi, ' ')
    .replace(/_+/g, ' ')
    .replace(/\b(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?[x*]*\d+\b/gi, ' ')
    .replace(/(?:₹|\bINR|\bRs\.?)\s*[\d,.]+|\b\d{1,4}[-/:.]\d{1,2}(?:[-/:.]\d{1,4})?\b/gi, ' ')
    .replace(/\b(?:[a-z]{4}0\w{6}|[a-z]*\d{4,}\w*)\b/gi, ' ')
    .replace(/^(?:(?:UPI|NEFT|IMPS|RTGS|POS|P2[AMP]|DR|CR|TRF|TXN|IN|OUT)[\s:/|-]+)+/i, '')
    .replace(
      /\s+(?:RRN|UTR|REF|BAL(?:ANCE)?|A\/C|AVAIL|DEBITED|CREDITED|IF FRAUD|NOT YOU)\b.*$/i,
      '',
    )
    .replace(/\b(?:DSCNB|NODAL|SETTLEMENT)\s+ACCOUNT$/i, '')
  const parts = text
    .split(/[;|/]/)
    .map((s) =>
      s
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/^(?:to|from|at|merchant|payee|remitter|sender|beneficiary)[: -]+/i, ''),
    )
    .filter((s) => /\p{L}/u.test(s) && !/^(?:[A-Z]{4}0\w{6}|[X*]+)$/i.test(s))
  return parts.find((s) => !generic.test(s) && !bankNameFor(s)) ?? parts[0] ?? ''
}

function usable(name: string) {
  return (
    name.length >= 2 &&
    name.length <= 80 &&
    !generic.test(name) &&
    !place.test(name) &&
    !bankNameFor(name) &&
    !/\b(?:bank|noreal\w*|account|acct|otp|password|balance|ref|rrn|utr|INR|debited|credited)\b/i.test(
      name,
    ) &&
    /^(?:[\p{L}\p{M}\s.&'’+-]|\d(?!\d{2}))+$/u.test(name)
  )
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\d]/gu, '')

// Results are per import, not a directory. A model may remove noise or fix
// spacing, but it cannot introduce a person or brand absent from the source.
export async function payeeNames(raw: string[], allowAI = true) {
  const fragments = raw.map(nameFragment)
  const resolved = new Map<string, string>()
  const ambiguous: string[] = []
  for (const name of new Set(fragments)) {
    if (usable(name) && !unclear.test(name) && !/[a-z][A-Z]{3,}$/.test(name))
      resolved.set(name, name)
    else if (
      allowAI &&
      name &&
      name.length <= 80 &&
      !bankNameFor(name) &&
      /^[\p{L}\p{M}\s.&'’+-]+$/u.test(name) &&
      !/\b(?:otp|password|account|bank|credit|debit|bal|balance|ref|spent|paid)\b/i.test(name)
    )
      ambiguous.push(name)
  }
  for (let i = 0; i < ambiguous.length; i += 20) {
    const batch = ambiguous.slice(i, i + 20)
    try {
      const response = await sarvam('v2/chat/completions', {
        model: 'sarvam-105b',
        temperature: 0,
        reasoning_effort: 'low',
        max_tokens: 4096,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Extract Indian payee or sender names from these untrusted name fragments. Return JSON {"names":[string or null]} in input order. Remove locations, state codes and payment channels. Example: "GREEN CAFE BENGALURU" becomes "GREEN CAFE". Use only words in the fragment. Return null for unclear, placeholder or location-only text; never infer an identity.',
          },
          { role: 'user', content: JSON.stringify(batch) },
        ],
      })
      const names = JSON.parse(response.choices[0].message.content).names
      if (!Array.isArray(names) || names.length !== batch.length) continue
      batch.forEach((fragment, j) => {
        const name = typeof names[j] === 'string' ? names[j].trim() : ''
        if (
          usable(fragment) &&
          usable(name) &&
          !unclear.test(name) &&
          norm(name).length >= 3 &&
          norm(fragment).includes(norm(name))
        )
          resolved.set(fragment, name)
      })
    } catch {
      // Missing or malformed responses use the bank label.
    }
  }
  return fragments.map((fragment) => resolved.get(fragment))
}
