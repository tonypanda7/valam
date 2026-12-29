import { locale, type Language } from './shared/languages'

const scripts = {
  'ta-IN': /\p{Script=Tamil}/u,
  'hi-IN': /\p{Script=Devanagari}/u,
  'te-IN': /\p{Script=Telugu}/u,
  'kn-IN': /\p{Script=Kannada}/u,
  'ml-IN': /\p{Script=Malayalam}/u,
  'bn-IN': /\p{Script=Bengali}/u,
  'gu-IN': /\p{Script=Gujarati}/u,
  'pa-IN': /\p{Script=Gurmukhi}/u,
  'od-IN': /\p{Script=Oriya}/u,
}
export function scriptOf(text: string, preference: string): Language {
  for (const [code, script] of Object.entries(scripts)) {
    if (script.test(text))
      return code === 'hi-IN' && preference === 'mr-IN' ? 'mr-IN' : locale(code)
  }
  return 'en-IN'
}
