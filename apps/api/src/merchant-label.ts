import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from './imports'
import { entries } from './schema'

// A truncated business label must include part of the business descriptor.
// A person's name alone is never enough to infer a merchant.
const business =
  /\s+(?:food court|restaurant|supermarket|pharmacy|hospital|medical store|petrol pump|electronics|bakery|coffee shop|departmental store|stationery|sweets|hotel|cafe)$/i
const compact = (s: string) => s.toUpperCase().replace(/[\s.'’_-]+/g, '')

// Build only for this member and this source. No global aliases, fuzzy
// spellings or invented suffixes. Conflicting completions stay unresolved.
export function completeMerchant(labels: (string | null | undefined)[]) {
  const candidates = new Map<string, Map<string, string>>()
  for (const label of labels) {
    if (!label) continue
    const suffix = business.exec(label)
    if (!suffix) continue
    const stem = compact(label.slice(0, suffix.index))
    const full = compact(label)
    if (stem.length < 5 || !/^[\p{L}\p{M}]+$/u.test(full)) continue
    for (let i = stem.length + 1; i < full.length; i++) {
      const prefix = full.slice(0, i)
      const options = candidates.get(prefix) ?? new Map<string, string>()
      if (!options.has(full)) options.set(full, label)
      candidates.set(prefix, options)
    }
  }
  return (short: string) => {
    if (business.test(short)) return short
    const options = candidates.get(compact(short))
    return options?.size === 1 ? [...options.values()][0] : short
  }
}

export function foodMerchant(label: string) {
  return /\b(?:food court|restaurant|bakery|coffee shop|cafe)\b/i.test(label)
}

// A later statement or sync can supply a full label for earlier payments.
// Keep the original narration, identity, user corrections and purpose notes.
export async function enrichMerchants(
  tx: Tx,
  memberId: string,
  source: 'Statement' | 'SMS',
  labels: string[],
) {
  const full = labels.filter((label) => business.test(label))
  if (!full.length) return
  const scope = and(eq(entries.memberId, memberId), eq(entries.source, source))
  const prior = await tx.selectDistinct({ payee: entries.payee }).from(entries).where(scope)
  const complete = completeMerchant([...full, ...prior.map((r) => r.payee)])
  for (const { payee } of prior) {
    if (!payee) continue
    const name = complete(payee)
    if (name === payee || !full.includes(name)) continue
    const food = foodMerchant(name)
    await tx
      .update(entries)
      .set({
        payee: name,
        ...(food
          ? {
              category: source === 'SMS' ? 'FOOD' : 'Food',
              classification: { categorySource: 'RULE', needsReview: false },
            }
          : {}),
      })
      .where(
        and(
          scope,
          eq(entries.payee, payee),
          isNull(entries.note),
          sql`${entries.paise} < 0 and coalesce(${entries.classification}->>'categorySource','') <> 'MANUAL'`,
          sql`lower(${entries.category}) in ('other','unidentified','food')`,
          sql`strpos(lower(${entries.merchant}),lower(${payee})) > 0`,
        ),
      )
  }
}
