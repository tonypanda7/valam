import type { Entry } from '../data'

export type SpendingPoint = { label: string; date: string; amount: number }

// Shift from the first day so March 31 → February never rolls back into March.
export function shiftMonth(key: string, by: number) {
  const date = new Date(`${key}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

const monthName = (key: string, month: 'short' | 'long') =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month,
    year: 'numeric',
    timeZone: 'UTC',
  })

// Ledger days already use IST. Build every visual from the same buckets in paise.
export function spendingReport(rows: Entry[], today: string, dailyMonth?: string) {
  const current = today.slice(0, 7)
  const first = dailyMonth ?? shiftMonth(current, -4)
  const previous = shiftMonth(first, -1)
  // Day zero of the following month is the last day of the selected month.
  const [year, monthNumber] = first.split('-').map(Number)
  const days =
    first === current
      ? Number(today.slice(8))
      : new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const buckets = new Map<string, SpendingPoint>()
  const range = dailyMonth
    ? monthName(first, 'long')
    : `${monthName(first, 'short')} – ${monthName(current, 'short')}`
  const count = dailyMonth ? days : 5
  for (let i = 0; i < count; i++) {
    if (dailyMonth) {
      const key = `${first}-${String(i + 1).padStart(2, '0')}`
      buckets.set(key, { label: String(i + 1), date: `${i + 1} ${range}`, amount: 0 })
    } else {
      const key = shiftMonth(first, i)
      const date = monthName(key, 'short')
      buckets.set(key, { label: date.slice(0, 3), date, amount: 0 })
    }
  }
  const totals = new Map<string, number>()
  let income = 0,
    expense = 0,
    previousExpense = 0
  for (const row of rows) {
    if (row.day > today) continue
    const month = row.day.slice(0, 7)
    if (dailyMonth && month === previous) previousExpense += row.net
    const point = buckets.get(dailyMonth ? row.day : month)
    if (!point) continue
    point.amount += row.net
    income += row.income
    expense += row.net
    if (row.net > 0) {
      const category = row.category.charAt(0).toUpperCase() + row.category.slice(1).toLowerCase()
      totals.set(category, (totals.get(category) ?? 0) + row.net)
    }
  }
  return {
    range,
    income,
    expense,
    points: [...buckets.values()],
    categories: [...totals].sort((a, b) => b[1] - a[1]),
    change: previousExpense ? Math.round((expense / previousExpense - 1) * 100) : null,
  }
}
