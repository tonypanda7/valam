import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const finance = require('../apps/api/dist/finance.js')
const {
  languages,
  languageCodes,
  needsTranslation,
} = require('../apps/api/dist/shared/languages.js')
const {
  questionRoute,
  answerRenderer,
  translateQuestion,
} = require('../apps/api/dist/translation.js')
const { scriptOf } = require('../apps/api/dist/scripts.js')
const { advice } = require('../apps/api/dist/advice.js')
const summary = {
  rows: [
    { day: '2026-01-03', net: 130050, income: 200000, merchant: 'PRIVATE SHOP', category: 'Food' },
  ],
  accounts: [{ name: 'PRIVATE ACCOUNT', suffix: '4567', balance: 50000, asOf: '2026-01-05' }],
  plans: [
    { kind: 'Bill', due: '2026-01-20', name: 'PRIVATE RENT', amount: 90000 },
    { kind: 'Goal', name: 'PRIVATE GOAL', amount: 50000, saved: 0 },
  ],
}
const plan = (q, lang, renderer) =>
  advice(q, [], summary, null, '2026-01-05', lang, renderer.protect).answer
let sent = []
finance.sarvam = async (path, body) => {
  assert.equal(path, 'translate')
  assert.equal(body.model, 'sarvam-translate:v1')
  sent.push(body.input)
  return {
    translated_text: body.input.replace('Spending', languages[body.target_language_code][3]),
  }
}
assert.equal(languageCodes.filter((code) => code !== 'en-IN').length, 15)
for (const code of languageCodes) {
  const [, spend, income, spendLabel, incomeLabel] = languages[code]
  for (const [sample, label, total] of [
    [spend, spendLabel, '₹1,300.5'],
    [income, incomeLabel, '₹2,000'],
  ]) {
    const question = sample.normalize('NFKC')
    assert.equal(scriptOf(question, code), code)
    const route = questionRoute(question, code, false)
    assert(!route.translate)
    const renderer = answerRenderer(route.target, false)
    const reply = await renderer.render(plan(route.question, code, renderer))
    assert(reply.includes(label) && reply.includes(total), `${code}: ${reply}`)
    assert.equal(scriptOf(reply, code), code)
    if (code !== 'en-IN') assert.doesNotMatch(reply, /Food|Spending|Income/)
  }
  assert.equal(sent.length, 0)
}
for (const code of languageCodes.filter(needsTranslation)) {
  const renderer = answerRenderer(code, true)
  const text = await renderer.render(plan('Largest spending', code, renderer))
  assert(
    text.includes(languages[code][3]) && text.includes('PRIVATE SHOP') && text.includes('₹1,300.5'),
  )
  assert(!text.includes('71001'))
}
for (const q of ['My goals', 'My bills', 'My balance', 'My spending at PRIVATE SHOP']) {
  const renderer = answerRenderer('kn-IN', true)
  assert((await renderer.render(plan(q, 'kn-IN', renderer))).includes('PRIVATE'))
}
assert.doesNotMatch(sent.join(' '), /PRIVATE|2026|1,300|4567|₹/)
assert.throws(() => questionRoute('ನನ್ನ ಖರ್ಚು ಎಷ್ಟು?', 'kn-IN', false), /Enable AI/)
for (const bad of [
  'ಖರ್ಚು 71002 71001',
  'ಖರ್ಚು 71001',
  'ಖರ್ಚು 71001 71001',
  'ಖರ್ಚು 71001 71002 99',
  'ಖರ್ಚು 71001 ₹1200',
]) {
  finance.sarvam = async () => ({ translated_text: bad })
  assert.equal(
    await answerRenderer('kn-IN', true).render('Spending: ₹2,000 · ₹30'),
    'ಖರ್ಚು: ₹2,000 · ₹30',
  )
  await assert.rejects(translateQuestion('ಪ್ರತಿ ತಿಂಗಳು ₹500 ಅನ್ನು 6 ತಿಂಗಳು ಉಳಿಸಿದರೆ?', 'kn-IN'))
}
finance.sarvam = async (_, body) => {
  assert.doesNotMatch(body.input, /৫০০|500|₹/)
  return { translated_text: 'Save 71001 monthly for 71002 months' }
}
assert.equal(await translateQuestion('₹৫০০ সঞ্চয় ৬ মাস', 'bn-IN'), 'Save ₹500 monthly for 6 months')
assert.equal(
  await translateQuestion('₹۵۰۰ ہر ماہ ۶ ماہ', 'ur-IN'),
  'Save ₹500 monthly for 6 months',
)
console.log(
  'PASS 15 Indian languages + English, private fields, native digits and translation integrity',
)
