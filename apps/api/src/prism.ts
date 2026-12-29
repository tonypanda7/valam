import type { sarvam as Sarvam } from './finance'
import { containsSecret } from './sms/filter'

const criteria = {
  Food: 'Meals, snacks, drinks or groceries',
  Transport: 'Travel, fares, fuel, parking or tolls',
  Shopping: 'Retail goods, clothing or electronics',
  Health: 'Healthcare, medicines or fitness',
  Bills: 'Utilities, telecom, rent or household bills',
  Entertainment: 'Streaming, movies, games or events',
  Other: 'Insufficient evidence, conflicting purposes or none of these categories',
}
type Decision = { category: Exclude<keyof typeof criteria, 'Other'>; confidence: number }

// Send only vocabulary from here, never arbitrary words from a name or remark.
// A P2M flag alone is insufficient: many QR codes identify individuals.
const clues = new Set(
  `spotify netflix hotstar jiocinema bookmyshow pvr inox airtel jio bescom tangedco
   rapido irctc redbus indigo fastag iocl bpcl myntra meesho nykaa croma decathlon
   blinkit zepto bigbasket dmart instamart starbucks dominos kfc pizzahut
   dhaba mess kitchen canteen tiffin meals snacks sweets dairy juice tea chai dosa
   biryani biriyani pizza burger coffee supermarket mart kirana provisions groceries
   petrol diesel fuels pump toll parking cabs taxi auto rickshaw travels airlines
   railways express tickets fare pass ride trip ticket flight commute
   clinic diagnostics labs medical medicals chemist dental physio consultation
   scan medicines tablets treatment fitness membership
   textiles garments apparel fashions footwear electronics mobile mobiles stores
   retail stationery books laptop headphones uniform repairs
   telecom broadband wifi internet fiber fibre recharge prepaid postpaid dth
   water gas cylinder lpg bill power subscription streaming multiplex cinemas
   theatre gaming cricket match show popcorn`.split(/\s+/),
)

function evidence(text: string) {
  if (text.length > 100 || !/^[\p{L}\p{M} &'’.-]+$/u.test(text) || containsSecret(text)) return
  if (
    /\b(?:secret|token|key|upi|bank|account|card|debited|credited|balance|ref|utr|paid|spent|refund|transfer)\b/i.test(
      text,
    )
  )
    return
  const words = text
    .toLowerCase()
    .split(/[ &'’.-]+/)
    .filter((word) => clues.has(word))
  if (words.length && words.length <= 4) return words.join(' ')
}

export function prismBatch(enabled: boolean, sarvam: typeof Sarvam) {
  // Per import only. Share in-flight decisions too, including abstentions.
  const cache = new Map<string, Promise<Decision | undefined>>()
  let unavailable = false
  async function decide(state: object): Promise<Decision | undefined> {
    try {
      const result = await sarvam(
        'v2/systemone',
        {
          model: 'sarvam-prism',
          state,
          questions: {
            category: {
              type: 'choice',
              instructions:
                'Which expense category best fits these Indian payment clues? Choose Other if uncertain.',
              criteria,
            },
          },
        },
        1800,
      )
      const answer = result?.answers?.category
      if (!answer || (answer.type !== undefined && answer.type !== 'choice')) return
      const { choice, confidence } = answer
      if (
        typeof choice === 'string' &&
        Object.hasOwn(criteria, choice) &&
        choice !== 'Other' &&
        typeof confidence === 'number' &&
        confidence >= 0.9 &&
        confidence <= 1
      )
        return { category: choice as Decision['category'], confidence }
    } catch {
      unavailable = true
    }
  }
  return (payee: string, note?: string) => {
    if (!enabled) return
    const purpose = note && evidence(note)
    const merchant = !note && evidence(payee)
    if (!purpose && !merchant) return
    const state = purpose ? { purpose } : { merchant }
    const key = JSON.stringify(state)
    if (!cache.has(key) && !unavailable && cache.size < 8) cache.set(key, decide(state))
    return cache.get(key)
  }
}

type Expense = {
  payee: string
  note?: string
  paise: number
  category: string
  classification?: {
    categorySource?: string
    categoryConfidence?: number
    needsReview?: boolean
  }
}

export async function labelStatement<T extends Expense>(
  rows: T[],
  classify: ReturnType<typeof prismBatch>,
  hasMapping: (row: T) => boolean,
) {
  let completed = 0
  const pending = []
  for (const row of rows) {
    if (row.paise >= 0 || row.category !== 'Other' || hasMapping(row)) continue
    const decision = classify(row.payee, row.note)
    if (!decision) continue
    pending.push(
      decision.then((answer) => {
        if (!answer) return
        row.category = answer.category
        row.classification = {
          categorySource: 'AI',
          categoryConfidence: answer.confidence,
          needsReview: false,
        }
        completed++
      }),
    )
  }
  await Promise.all(pending)
  return completed
}
