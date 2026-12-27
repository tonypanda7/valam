import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from './imports'
import { entries } from './schema'
import { bankFromIfsc, bankNameFor, bankNames } from './sms/banks'

type Evidence = { payee: string | null; merchant: string }
type Label = string | Evidence | null | undefined
const compact = (s: string) =>
  s
    .normalize('NFC')
    .toUpperCase()
    .replace(/[\s.'’_-]+/g, '')
const institutions = [...bankNames].sort((a, b) => b.length - a.length)

// Read only the counterparty's routing fields, never the owner's account.
function route(text: string) {
  const parts = text.split('/').map((s) => s.trim().toLowerCase())
  if (parts[0] !== 'upi') return {}
  const bank = parts
    .slice(4, 6)
    .map((field) => {
      if (/^[a-z]{4}$/.test(field)) return bankFromIfsc(field)
      return institutions.find((name) => field.startsWith(name.toLowerCase()))
    })
    .find(Boolean)
  const handle = parts.slice(4, 6).find((s) => /^[\w.-]+@[\w.-]+$/.test(s))
  const fragment =
    /^(dr|cr)$/.test(parts[1]) && /^[a-z][\w.-]{9,}$/.test(parts[5]) ? parts[5] : undefined
  return { bank, handle, fragment, business: parts[1] === 'p2m' }
}

// Use the most complete printed name for an already-linked transaction.
// This runs after reconciliation and never decides whether two payments match.
export function longerName(current: string, other?: string | null) {
  if (!other || bankNameFor(other)) return current
  const a = compact(current),
    b = compact(other)
  return bankNameFor(current) || (b.length > a.length && b.startsWith(a)) ? other : current
}

// Local to one member and source. A longer name must continue the printed
// prefix, not just share a first name. Conflicting continuations stay unresolved.
export function completeMerchant(labels: Label[]) {
  type Candidate = ReturnType<typeof route> & { name: string; key: string; first: number }
  const groups = new Map<string, Candidate[]>()
  for (const item of labels) {
    const name = typeof item === 'string' ? item : item?.payee
    if (!name || name.length > 120 || bankNameFor(name)) continue
    const key = compact(name)
    if (key.length < 6 || !/^[\p{L}\p{M}&\d]+$/u.test(key)) continue
    const group = key.slice(0, 5)
    const list = groups.get(group) ?? []
    const routing = item && typeof item !== 'string' ? route(item.merchant) : {}
    if (!list.some((c) => c.key === key && c.bank === routing.bank && c.handle === routing.handle))
      list.push({ name, key, first: compact(name.split(/\s+/)[0]).length, ...routing })
    groups.set(group, list)
  }
  function resolve(short: string, narration: string) {
    const prefix = compact(short)
    const { bank, handle } = route(narration)
    const candidates = (groups.get(prefix.slice(0, 5)) ?? []).filter((c) => {
      if (c.key.length <= prefix.length || !c.key.startsWith(prefix)) return false
      if (handle && c.handle) return handle === c.handle
      if (bank && c.bank && bank !== c.bank) return false
      // Require evidence of the next word, not a bare first name.
      const overlap = prefix.length - c.first
      if (overlap < 1) return false
      if (overlap === 1) return c.first >= 5 && !/^\S+\s+\S(?:\s|$)/.test(c.name)
      return prefix.length >= 7 && (short.includes(' ') || (bank && bank === c.bank))
    })
    const longest = candidates.sort((a, b) => b.key.length - a.key.length)[0]
    if (!longest || !candidates.every((c) => longest.key.startsWith(c.key))) return short
    if (
      prefix.length - longest.first === 1 &&
      !(handle && handle === longest.handle) &&
      !(bank && bank === longest.bank && longest.business) &&
      !/^\S+\s+(?:food court|restaurant|supermarket|pharmacy|hospital|hotel|cafe|bakery|coffee shop|medical store|petrol pump|electronics|departmental store|stationery|sweets)$/i.test(
        longest.name,
      )
    )
      return short
    return longest.name
  }
  // Some banks print the same shortened handle with different routing codes.
  // Require the exact same printed name as well as the handle fragment.
  const corroborated = new Map<string, Set<string>>()
  for (const item of labels) {
    if (!item || typeof item === 'string' || !item.payee) continue
    const { fragment } = route(item.merchant)
    if (!fragment) continue
    const name = resolve(item.payee, item.merchant)
    if (name === item.payee) continue
    const key = `${fragment}:${compact(item.payee)}`
    const options = corroborated.get(key) ?? new Set<string>()
    options.add(name)
    corroborated.set(key, options)
  }
  return (short: string, narration = '') => {
    const { fragment } = route(narration)
    const options = fragment && corroborated.get(`${fragment}:${compact(short)}`)
    return options && options.size === 1 ? [...options][0] : resolve(short, narration)
  }
}

export function foodMerchant(label: string) {
  return /\b(?:food court|restaurant|bakery|coffee shop|cafe)\b/i.test(label)
}

// Later evidence can fill in credits, debits and payments with purpose notes.
// Only change a category when the earlier transaction was uncategorized.
export async function enrichMerchants(
  tx: Tx,
  memberId: string,
  source: 'Statement' | 'SMS',
  labels: Label[],
) {
  const scope = and(eq(entries.memberId, memberId), eq(entries.source, source))
  const prior = await tx
    .select({
      id: entries.id,
      merchant: entries.merchant,
      payee: entries.payee,
      note: entries.note,
      category: entries.category,
      paise: entries.paise,
      classification: entries.classification,
    })
    .from(entries)
    .where(scope)
  const complete = completeMerchant([...labels, ...prior])
  const changes = new Map<string, { name: string; food: boolean; ids: string[] }>()
  for (const row of prior) {
    if (
      !row.payee ||
      row.classification?.categorySource === 'MANUAL' ||
      !compact(row.merchant).includes(compact(row.payee))
    )
      continue
    const name = complete(row.payee, row.merchant)
    if (name === row.payee) continue
    const food =
      row.paise < 0 &&
      !row.note &&
      /^(other|unidentified)$/i.test(row.category) &&
      foodMerchant(name)
    const key = `${food}:${name}`
    const change = changes.get(key) ?? { name, food, ids: [] }
    change.ids.push(row.id)
    changes.set(key, change)
  }
  for (const { name, food, ids } of changes.values()) {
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
      .where(and(scope, inArray(entries.id, ids)))
  }
}
