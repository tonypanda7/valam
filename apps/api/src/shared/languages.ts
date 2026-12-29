// Dependency-free: shared by the API and Expo. Speech/translation use od-IN;
// only Dictate uses or-IN. Marathi shares its script with Hindi.
export const languages = {
  'en-IN': [
    'English',
    'How much did I spend this month?',
    'What is my income this month?',
    'Spending',
    'Income',
  ],
  'ta-IN': ['தமிழ்', 'இந்த மாதம் எவ்வளவு செலவு செய்தேன்?', 'இந்த மாத வருமானம் எவ்வளவு?', 'செலவு', 'வருமானம்'],
  'hi-IN': ['हिन्दी', 'इस महीने मैंने कितना खर्च किया?', 'इस महीने मेरी आय कितनी है?', 'खर्च', 'आय'],
  'te-IN': ['తెలుగు', 'ఈ నెల నేను ఎంత ఖర్చు చేశాను?', 'ఈ నెల నా ఆదాయం ఎంత?', 'ఖర్చు', 'ఆదాయం'],
  'kn-IN': ['ಕನ್ನಡ', 'ಈ ತಿಂಗಳು ನಾನು ಎಷ್ಟು ಖರ್ಚು ಮಾಡಿದೆ?', 'ಈ ತಿಂಗಳ ನನ್ನ ಆದಾಯ ಎಷ್ಟು?', 'ಖರ್ಚು', 'ಆದಾಯ'],
  'ml-IN': ['മലയാളം', 'ഈ മാസം ഞാൻ എത്ര ചെലവഴിച്ചു?', 'ഈ മാസത്തെ എന്റെ വരുമാനം എത്രയാണ്?', 'ചെലവ്', 'വരുമാനം'],
  'mr-IN': [
    'मराठी',
    'या महिन्यात मी किती खर्च केला?',
    'या महिन्यात माझे उत्पन्न किती आहे?',
    'खर्च',
    'उत्पन्न',
  ],
  'bn-IN': ['বাংলা', 'এই মাসে আমি কত খরচ করেছি?', 'এই মাসে আমার আয় কত?', 'খরচ', 'আয়'],
  'gu-IN': ['ગુજરાતી', 'આ મહિને મેં કેટલો ખર્ચ કર્યો?', 'આ મહિને મારી આવક કેટલી છે?', 'ખર્ચ', 'આવક'],
  'pa-IN': ['ਪੰਜਾਬੀ', 'ਇਸ ਮਹੀਨੇ ਮੈਂ ਕਿੰਨਾ ਖਰਚ ਕੀਤਾ?', 'ਇਸ ਮਹੀਨੇ ਮੇਰੀ ਆਮਦਨ ਕਿੰਨੀ ਹੈ?', 'ਖਰਚ', 'ਆਮਦਨ'],
  'od-IN': ['ଓଡ଼ିଆ', 'ଏହି ମାସରେ ମୁଁ କେତେ ଖର୍ଚ୍ଚ କରିଛି?', 'ଏହି ମାସରେ ମୋର ଆୟ କେତେ?', 'ଖର୍ଚ୍ଚ', 'ଆୟ'],
} as const
export type Language = keyof typeof languages
export const languageCodes = Object.keys(languages) as [Language, ...Language[]]
export function locale(value: string): Language {
  return Object.prototype.hasOwnProperty.call(languages, value) ? (value as Language) : 'en-IN'
}
export const needsTranslation = (code: Language) => !['en-IN', 'ta-IN', 'hi-IN'].includes(code)
