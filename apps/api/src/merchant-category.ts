// Classification only. Never return a replacement label or use this index
// to link payments. Each prefix starts at the shortest useful bank spelling.
type Category = 'Food' | 'Transport' | 'Shopping' | 'Health' | 'Bills' | 'Entertainment'
type Merchant = [name: string, category: Category, prefix?: string, merchantOnly?: boolean]
const merchants: Merchant[] = [
  ['Aswins Food Court', 'Food', 'Aswins F'],
  ['Ashwins Food Court', 'Food', 'Ashwins F'],
  ['Aswin Food Court', 'Food', 'Aswin F'],
  ['Ashwin Food Court', 'Food', 'Ashwin F'],
  ['Rishabh Food Court', 'Food', 'Rishabh F'],
  ['Rishabh Foot Court', 'Food', 'Rishabh Fo'],
  ['Vikram Main Canteen', 'Food', 'Vikram M', true],
  ['Chai Track SSN', 'Food', 'Chai Tra', true],
  ['Wow Momo', 'Food', 'Wow Mom'],
  ['District Dining', 'Food', 'District D'],
  ['McDonalds', 'Food', 'McDonald'],
  ['Burger King', 'Food', 'Burger K'],
  ['Swiggy', 'Food'],
  ['Zomato', 'Food'],
  ['Swiggy Instamart', 'Food', 'Swiggy In'],
  ['Metropolitan Transport', 'Transport', 'Metropolitan Tran'],
  ['Tamilnadu State Transport', 'Transport', 'Tamilnadu State T'],
  ['Uber', 'Transport'],
  ['Ola', 'Transport'],
  ['Amazon Pay on Delivery', 'Shopping', 'Amazon Pay on Del'],
  ['Flipkart', 'Shopping'],
  ['Apollo Pharmacy', 'Health', 'Apollo Ph'],
]

const key = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s._'’&!-]+/g, '')
const exact = new Map<string, Category>()
const prefixes = new Map<string, Category | null>()
const merchantPrefixes = new Map<string, Category | null>()
for (const [name, category, prefix, merchantOnly] of merchants) {
  const full = key(name)
  exact.set(full, category)
  if (!prefix) continue
  const index = merchantOnly ? merchantPrefixes : prefixes
  for (let i = key(prefix).length; i < full.length; i++) {
    const part = full.slice(0, i)
    index.set(part, index.has(part) && index.get(part) !== category ? null : category)
  }
}

export function dictionaryCategory(label: string, narration = ''): Category | undefined {
  const lookup = key(label)
  const direct = exact.get(lookup)
  if (direct) return direct
  // Some compact spellings are also plausible personal names. Require a
  // merchant payment or QR handle before applying those shorter prefixes.
  const merchant = /\bUPI\/(?:P2M\/|DR\/\d+\/[^/]+\/[A-Z]{4}\/q\d{8,}\/)/i.test(narration)
  const regular = prefixes.get(lookup)
  const restricted = merchant ? merchantPrefixes.get(lookup) : undefined
  if (regular === null || restricted === null || (regular && restricted && regular !== restricted))
    return
  return regular ?? restricted
}

export function merchantCategory(label: string, narration = ''): Category | undefined {
  const known = dictionaryCategory(label, narration)
  if (known) return known
  if (/\b(?:food|restaurant|bakery|coffee shop|cafe|canteen|swiggy|zomato)\b/i.test(label))
    return 'Food'
  if (/\b(?:bus|uber|ola|metro|rail)\b/i.test(label)) return 'Transport'
  if (/\b(?:pharma|pharmacy|hospital)\b/i.test(label)) return 'Health'
  if (/\b(?:amazon|flipkart)\b/i.test(label)) return 'Shopping'
  if (/\b(?:electricity|broadband)\b/i.test(label)) return 'Bills'
}
