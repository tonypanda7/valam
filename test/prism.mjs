import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Load source in memory with only the dependencies supplied below. No API, DB or key.
const src = new URL('../apps/api/src/', import.meta.url)
const ts = createRequire(src)('typescript')
function load(file, deps = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file + '.ts', src), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, (name) => {
    assert.ok(Object.hasOwn(deps, name), `Unexpected dependency ${name}`)
    return deps[name]
  })
  return exports
}

const filter = load('sms/filter', { './banks': {} })
const { labelStatement, prismBatch } = load('prism', { './sms/filter': filter })
const calls = []
async function sarvam(path, body, timeout) {
  calls.push({ path, body, timeout })
  const choice = body.state.purpose ? 'Health' : 'Entertainment'
  return { answers: { category: { type: 'choice', choice, confidence: 0.93 } } }
}
const classify = prismBatch(true, sarvam)
const disabled = prismBatch(false, sarvam)
assert.equal(await disabled('Spotify'), undefined)
for (const value of [
  'Ravi Kumar',
  'Priya',
  '123456789',
  'spotify@upi',
  'Netflix / 123456',
  'Airtel password',
  'Netflix O.T.P.',
  'Your account debited at Spotify',
]) {
  assert.equal(await classify(value), undefined)
  assert.equal(await classify('Spotify', value), undefined)
}
assert.equal(calls.length, 0)

const expense = { payee: 'SPOTIFY INDI', paise: -500, category: 'Other' }
const rows = [
  { ...expense },
  { ...expense, payee: 'Spotify' },
  { ...expense, payee: 'Priya Gupta', note: 'Dental consultation for Priya' },
  { ...expense, paise: 500, payee: 'Airtel' },
  { ...expense, payee: 'Netflix', note: 'gym', category: 'Health' },
  { ...expense, payee: 'Jio' },
]
const originals = structuredClone(rows)
assert.equal(await labelStatement(rows, classify, (r) => r.payee === 'Jio'), 3)
assert.deepEqual(
  rows,
  originals.map((row, i) => ({
    ...row,
    category: ['Entertainment', 'Entertainment', 'Health'][i] ?? row.category,
    ...(i < 3 && {
      classification: { categorySource: 'AI', categoryConfidence: 0.93, needsReview: false },
    }),
  })),
)
assert.deepEqual(
  calls.map(({ body }) => body.state),
  [{ merchant: 'spotify' }, { purpose: 'dental consultation' }],
)
for (const { path, body, timeout } of calls) {
  assert.equal(path, 'v2/systemone')
  assert.ok(timeout > 0 && timeout <= 2500)
  assert.deepEqual(Object.keys(body).sort(), ['model', 'questions', 'state'])
  assert.equal(body.model, 'sarvam-prism')
  assert.equal(body.questions.category.type, 'choice')
  assert.ok(body.questions.category.instructions)
  assert.deepEqual(Object.keys(body.questions.category.criteria).sort(), [
    'Bills',
    'Entertainment',
    'Food',
    'Health',
    'Other',
    'Shopping',
    'Transport',
  ])
}

for (const [choice, confidence] of [
  ['Food', 0.899],
  ['Food', '1'],
  ['Food', Infinity],
  ['Food', NaN],
  ['Food', 1.1],
  ['Other', 1],
  ['Income', 1],
  ['constructor', 1],
  [undefined, 1],
  ['Food', undefined],
]) {
  const decide = prismBatch(true, async () => ({ answers: { category: { choice, confidence } } }))
  assert.equal(await decide('Tiffin'), undefined)
}
let failed = 0
const offline = prismBatch(true, async () => {
  failed++
  throw Error('timeout')
})
assert.equal(await offline('Netflix'), undefined)
assert.equal(await offline('Spotify'), undefined)
assert.equal(failed, 1)
let total = 0
const limited = prismBatch(true, async () => {
  total++
  return {}
})
for (const label of 'spotify netflix pvr inox jio tiffin airtel tea dairy clinic'.split(' '))
  assert.equal(await limited(label), undefined)
assert.equal(total, 8)

// Exercise SMS rule/history priority and the actual persisted confidence.
const writes = []
const storage = {
  transaction: { update: async ({ data }) => writes.push(data) },
  userCategoryHistory: {
    findFirst: async ({ where }) =>
      where.identifier === 'NETFLIX' ? { id: '1', category: 'Books', source: 'MANUAL' } : null,
    update: async () => {},
    upsert: async () => assert.fail('Predictions must not become permanent mappings'),
  },
}
const classification = load('sms/classificationServices', {
  './storage': { default: storage },
  '../counterparty': {},
  '../merchant-category': load('merchant-category'),
})
for (const name of ['Netflix', 'Demo Cafe', 'Ravi Kumar', 'Spotify@upi', 'SPOTIFY INDI'])
  await classification.classifyTransaction(
    'user',
    'tx',
    name,
    'UPI/P2M/123456789012/private',
    classify,
  )
assert.equal(calls.length, 2)
assert.deepEqual(
  writes.map((r) => r.category),
  ['Books', 'FOOD', 'ENTERTAINMENT'],
)
assert.deepEqual(writes.at(-1), {
  category: 'ENTERTAINMENT',
  categorySource: 'AI',
  categoryConfidence: 0.93,
  needsReview: false,
  reviewReason: null,
})
const { payeeNames } = load('payee', {
  './sms/banks': { bankNameFor: () => undefined },
  './sms/filter': filter,
  './finance': { sarvam },
})
assert.deepEqual(await payeeNames(['Ravi Kumar NOIDA', 'SPOTIFY INDI']), [
  'Ravi Kumar NOIDA',
  'SPOTIFY INDI',
])
assert.equal(calls.length, 2)

const saved = []
storage.importedSms = { findMany: async () => [] }
storage.transaction.create = async ({ data }) => {
  saved.push(data.payee)
  return { id: data.smsId, description: data.payee }
}
const { syncSmsForUser } = load('sms/smsSyncService', {
  './storage': { default: storage },
  './sarvamService': {
    concurrentSarvamCall: async (payments, save) => {
      const parsed = new Map(payments.map((p) => [p.id, p.transaction]))
      await save(parsed)
      return parsed
    },
  },
  './banks': { bankFromSender: () => 'Demo Bank' },
  '../payee': { payeeNames },
  '../finance': { sarvam },
  '../prism': { prismBatch },
  './events': { io: { to: () => ({ emit() {} }) } },
  './classificationServices': classification,
  '../reconcile': {},
  './filter': filter,
  './extract': { postingTime: () => ({ recordedAt: new Date(), timeSource: 'device' }) },
})
const payment = {
  smsId: '1',
  sender: 'DEMO',
  type: 'EXPENSE',
  timeStamp: Date.now(),
  description: 'PVR Cinemas',
  amount: 5700,
  accountNumber: '1234',
  reference: '123456789012',
  merchantPayment: true,
}
await syncSmsForUser('user', [payment], false)
await syncSmsForUser('user', [{ ...payment, type: 'INCOME' }], true)
assert.equal(calls.length, 2)
await syncSmsForUser('user', [payment], true)
assert.deepEqual(saved, ['PVR Cinemas', 'PVR Cinemas', 'PVR Cinemas'])
assert.equal(calls.length, 3)
assert.deepEqual(calls.at(-1).body.state, { merchant: 'pvr cinemas' })
console.log('Prism offline categorization passed')
