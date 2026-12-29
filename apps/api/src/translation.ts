import { BadRequestException } from '@nestjs/common'
import { sarvam } from './finance'
import { type Language, languages, locale, needsTranslation } from './shared/languages'
import { scriptOf } from './scripts'

// English, Hindi and Tamil have local parsers. The two native starter questions
// also work without sending any text to Sarvam, even when AI is disabled.
export function questionRoute(text: string, preference: string, ai: boolean) {
  const source = scriptOf(text, preference)
  const target = source === 'en-IN' ? locale(preference) : source
  const [, spending, income] = languages[target]
  const same = (s: string) => s.normalize('NFKC') === text
  const starter = same(spending)
    ? 'My spending this month'
    : same(income)
      ? 'My income this month'
      : ''
  const translate = needsTranslation(source) && !starter
  if (translate && !ai)
    throw new BadRequestException('Enable AI translation in Profile or use a starter question.')
  return { question: starter || text, source, target, translate }
}

// Substitute opaque numeric IDs before translation. Never accept a missing,
// reordered, repeated or invented figure. Reject unsafe input translations;
// a failed reply translation can always fall back to the local answer.
async function translate(text: string, from: Language, to: Language, names: string[]) {
  const values: string[] = []
  const masked = text.replace(
    /\uE000(\d+)\uE001|[−-]?₹?\p{N}+(?:[.,/-]\p{N}+)*%?/gu,
    (value, index) =>
      String(71000 + values.push(index === undefined ? value : names[Number(index)])),
  )
  if (masked.length > 2000) throw Error('Translation too long')
  if (!/[\p{L}]/u.test(masked)) return text
  const response = await sarvam(
    'translate',
    {
      model: 'sarvam-translate:v1',
      input: masked,
      source_language_code: from,
      target_language_code: to,
      numerals_format: 'international',
    },
    5000,
  )
  const result = response?.translated_text
  if (
    typeof result !== 'string' ||
    !result.trim() ||
    result.length > 2500 ||
    /[\uE000\uE001\p{Sc}%<>@`{}\[\]\\]|https?:|www\.|[−+-]\s*\p{N}/iu.test(result) ||
    (to !== 'en-IN' && scriptOf(result, to) !== to)
  )
    throw Error('Invalid translation')
  let next = 0
  const restored = result.trim().replace(/\p{N}+/gu, (id) => {
    if (id !== String(71001 + next) || next >= values.length)
      throw Error('Invalid translated number')
    return values[next++]
  })
  if (next !== values.length) throw Error('Lost translated number')
  return restored
}

export function translateQuestion(text: string, from: Language) {
  // The Indic decimal blocks below all start at hexadecimal ...66 or ...E6.
  const digits = text.replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (d) =>
    String((d.charCodeAt(0) & 15) - 6),
  )
  return translate(digits, from, 'en-IN', [])
}

// Register ledger-sourced strings at interpolation, not by trying to infer
// names or account identifiers from the final prose.
export function answerRenderer(target: Language, ai: boolean) {
  const names: string[] = []
  const protect = (value: string) => `\uE000${names.push(value) - 1}\uE001`
  const restore = (text: string) => text.replace(/\uE000(\d+)\uE001/g, (_, i) => names[Number(i)])
  return {
    protect,
    async render(text: string) {
      if (!needsTranslation(target)) return restore(text)
      if (ai) {
        const translated = await translate(text, 'en-IN', target, names).catch(() => '')
        if (translated && !translated.includes('\uE000')) return translated
      }
      const [, , , spending, income] = languages[target]
      return restore(
        text.replace(/^(Spending|Income)(?=:| ·)/gm, (label) =>
          label === 'Spending' ? spending : income,
        ),
      )
    },
  }
}
