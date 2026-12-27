import type { financialSummary } from './ledger'

// This file only calculates. It never talks to a model, so a user message
// cannot influence which figures are produced or how they are compared.
export type Summary = Awaited<ReturnType<typeof financialSummary>>
type Rows = Summary['rows']

export const money = (paise: number) =>
  `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const type = (row: Rows[number]) =>
  row.net > 0 ? 'expense' : row.income > 0 ? 'income' : 'excluded'
const flow = (rows: Rows) => rows.reduce((n, r) => n + (r.net > 0 ? r.net : 0), 0)

// A smaller amount is replaced when the user restates their scenario, while
// separate income, dates and a stated purchase are all kept.
export function followUp(question: string, previous: string[] = []) {
  let text = ''
  for (const q of [...previous.slice(-5), question]) {
    const next = q.trim()
    const scenario =
      /^(?:and|instead|what about|how about|what if|if|can i|should i|how much|try|make it|also)\b|\d|₹/i.test(
        next,
      )
    if (!text || !scenario) {
      text = next
      continue
    }
    if (next.includes('%')) text = text.replace(/\d+(?:\.\d+)?\s*(?:%|percent)/gi, '')
    const fixed = next.match(/(?:^|\s)(only|just)\s*(\d[\d,]*(?:\.\d{1,2})?)/i)
    if (fixed)
      text = text.replace(new RegExp(`(?<![\\d.,])${fixed[2].replaceAll(',', '')}(?![\\d.,])`), ' ')
    text = `${text} ${next}`
  }
  return text
}

function paise(text: string) {
  const match = text
    .replace(/\d+(?:\.\d+)?\s*(?:%|percent|days?|weeks?|months?|years?)\b/gi, '')
    .replace(/\b(?:a\/c|acct|account|upi|ref|utr)(?:\s*(?:no|ref|id))?\s*[\dx*]{6,}/gi, '')
    .match(
      /(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(lakhs?|lacs?|thousand|k)\b)?|(?<![\d.])(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(k)\b)?/i,
    )
  if (!match) return
  const unit = (match[2] ?? match[4])?.toLowerCase()
  const value =
    Number((match[1] ?? match[3]).replaceAll(',', '')) *
    (unit ? (unit.startsWith('l') ? 1e5 : 1e3) : 1)
  const value_paise = Math.round(value * 100)
  return Number.isSafeInteger(value_paise) && value_paise > 0 && value_paise <= 1e12
    ? value_paise
    : undefined
}

const categories: Record<string, RegExp> = {
  Food: /\b(food|eating|restaurants?|dining|coffee|swiggy|zomato|meals?)\b/i,
  Transport: /\b(transport|travel|cabs?|uber|ola|fuel|commute)\b/i,
  Shopping: /\b(shopping|clothes|amazon|flipkart)\b/i,
  Bills: /\b(bills?|utilities|rent|electricity)\b/i,
  Health: /\b(health|gym|fitness|medicine)\b/i,
  Entertainment: /\b(entertainment|movies?|netflix)\b/i,
}
const normal = (category: string) => (category.toLowerCase() === 'utilities' ? 'Bills' : category)

export function spendingByCategory(rows: Rows) {
  const totals: Record<string, number> = Object.create(null)
  for (const row of rows)
    if (row.net > 0) totals[normal(row.category)] = (totals[normal(row.category)] ?? 0) + row.net
  return Object.fromEntries(Object.entries(totals).sort((a, b) => b[1] - a[1]))
}

export type Search = {
  from: string
  to: string
  category?: string
  merchant?: string
  order?: 'largest'
  min?: number
  direction: 'expense' | 'income'
}

function monthEnd(today: string, offset = 0) {
  const date = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) + offset, 0))
  return date.toISOString().slice(0, 10)
}
const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

// Interpret the question as a transaction search. Only whitelisted fields can
// leave this function, so unrecognised text cannot become an arbitrary query.
export function searchSpec(question: string, rows: Rows, today: string): Search {
  const q = question.toLowerCase().replace(/[’]/g, "'")
  let from = today.slice(0, 8) + '01'
  let to = today
  if (/last month|previous month/.test(q)) {
    to = monthEnd(today, -1)
    from = to.slice(0, 8) + '01'
  } else if (/this week|last 7 days|past week/.test(q)) from = shiftDate(today, -6)
  else if (/today/.test(q)) from = today
  else if (/yesterday/.test(q)) from = to = shiftDate(today, -1)
  else if (/last year|previous year/.test(q))
    ((from = `${+today.slice(0, 4) - 1}-01-01`), (to = `${+today.slice(0, 4) - 1}-12-31`))
  else if (/all time|ever/.test(q)) from = '1900-01-01'
  const category = Object.keys(categories).find((c) => categories[c].test(q))
  const merchant = rows
    .filter((r) => r.merchant.length > 2 && q.includes(r.merchant.toLowerCase()))
    .sort((a, b) => b.merchant.length - a.merchant.length)[0]?.merchant
  const min = q.match(/\b(?:above|over|more than|greater than|at least)\s+(?:₹|rs\.?)?\s*([\d,]+)/)
  return {
    from,
    to,
    category,
    merchant,
    order: /\b(largest|biggest|highest|most expensive)\b/.test(q) ? 'largest' : undefined,
    min: min ? Number(min[1].replaceAll(',', '')) * 100 : undefined,
    direction: /\b(income|received|credits?|earned)\b/.test(q) ? 'income' : 'expense',
  }
}

export function searchRows(rows: Rows, spec: Search) {
  return rows
    .filter(
      (r) =>
        r.day >= spec.from &&
        r.day <= spec.to &&
        (spec.direction === 'expense' ? r.net > 0 : r.income > 0) &&
        (!spec.category || normal(r.category) === spec.category) &&
        (!spec.merchant || r.merchant.toLowerCase().includes(spec.merchant.toLowerCase())) &&
        (!spec.min || (spec.direction === 'expense' ? -r.paise : r.paise) >= spec.min),
    )
    .sort((a, b) => (spec.order === 'largest' ? Math.abs(b.paise) - Math.abs(a.paise) : 0))
}

// A fixed, validated shape. No arbitrary keys, account numbers, notes,
// references, raw narrations, names of saved bills or goal labels.
export function snapshot(data: Summary, limit: number | null, today: string) {
  const rows = data.rows.filter((r) => r.day.startsWith(today.slice(0, 7)) && r.day <= today)
  const bills = data.plans.filter(
    (p) => !p.completed && p.kind === 'Bill' && p.due && p.due <= monthEnd(today),
  )
  const goals = data.plans.filter((p) => !p.completed && p.kind === 'Goal')
  return {
    month: today.slice(0, 7),
    income: rows.reduce((n, r) => n + r.income, 0) / 100,
    spending: flow(rows) / 100,
    categories: Object.fromEntries(
      Object.entries(spendingByCategory(rows))
        .slice(0, 8)
        .map(([k, v]) => [k, v / 100]),
    ),
    monthlyBudget: limit === null ? null : limit / 100,
    unpaidBillsDueThisMonth: bills.reduce((n, p) => n + p.amount, 0) / 100,
    billsCount: bills.length,
    goalsCount: goals.length,
    goals: goals
      .slice(0, 8)
      .map((g) => ({ saved: g.saved / 100, target: g.amount / 100, due: g.due })),
    balancesCount: data.accounts.filter((b) => b.balance !== null).length,
  }
}

// Used by the client to title the answer. These strings are never model output.
export function evidence(spec: Search, rows: Rows) {
  const list = searchRows(rows, spec)
  const total = list.reduce((n, r) => n + (spec.direction === 'expense' ? r.net : r.income), 0)
  return {
    total,
    count: list.length,
    rows: list.slice(0, 20),
    sample: list.slice(0, 5).map((r) => ({
      amount: (spec.direction === 'expense' ? r.net : r.income) / 100,
      category: normal(r.category),
      date: r.day,
    })),
    spec,
  }
}
