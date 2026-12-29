import type { financialSummary } from './ledger'

type Summary = Awaited<ReturnType<typeof financialSummary>>
const money = (n: number) => `${n < 0 ? '−' : ''}₹${(Math.abs(n) / 100).toLocaleString('en-IN')}`
const categories = {
  Food: /\b(food|eating|restaurants?|dining|coffee|groceries|meals?)\b|உணவ|खान[ाे]|भोजन/i,
  Transport: /\b(transport|travel|cabs?|fuel|commute)\b|பயண|यात्रा/i,
  Shopping: /\b(shopping|clothes)\b|ஷாப்பிங்|खरीदारी/i,
  Bills: /\b(bills?|utilities|rent|electricity)\b|பில்|बिल/i,
  Health: /\b(health|gym|fitness|medicine)\b|மருத்துவ|स्वास्थ्य/i,
  Entertainment: /\b(entertainment|movies?|netflix)\b|பொழுதுபோக்கு|मनोरंजन/i,
}
type Category = keyof typeof categories
const names = Object.keys(categories) as Category[]
const labels = {
  Food: ['Food', 'உணவு', 'भोजन'],
  Transport: ['Transport', 'பயணம்', 'यात्रा'],
  Shopping: ['Shopping', 'ஷாப்பிங்', 'खरीदारी'],
  Bills: ['Bills', 'பில்கள்', 'बिल'],
  Health: ['Health', 'மருத்துவம்', 'स्वास्थ्य'],
  Entertainment: ['Entertainment', 'பொழுதுபோக்கு', 'मनोरंजन'],
  Other: ['Other', 'மற்றவை', 'अन्य'],
}
function categoryOf(name: string) {
  if (/^utilities$/i.test(name)) return 'Bills'
  return names.find((c) => c.toLowerCase() === name.toLowerCase()) ?? 'Other'
}
const topics = {
  emergency: /emergency fund|emergency savings|அவசர நிதி|आपातकालीन/i,
  afford: /\b(afford|buy|purchase|purchasing)\b|வாங்க|खरीद(?!ारी)/i,
  cut: /\b(cut|reduce|trim|spend less|cutting|reducing)\b.*\b(food|spending|spend|expenses?|costs?|shopping|transport|bills?|dining|budget|entertainment)\b|\bspend\b.{0,20}\bless\b|குறைக்க|कम कर/i,
  goals: /\bgoals?\b|இலக்க|लक्ष्य/i,
  save: /\b(sav(?:e|ing|ings)|set aside|put aside|semaippu|bachat)\b|சேமி|சேமிப்ப|बचा|बचत/i,
  budget: /\bbudget(?:ing)?\b|பட்ஜெட|बजट/i,
  balance: /\b(bank balance|balance|balances)\b|இருப்பு|बैलेंस/i,
  income: /\b(income|received|credits?|earned|salary)\b|வரவு|வருமான|आय|कमाई|वेतन/i,
  spend:
    /\b(spend|spent|spending|expenses?|payments?|paid|transactions?|debits?|expenditure|selavu|kharch|money go)\b|செலவ|खर्च/i,
  bills: /\b(bills?|dues?|emi|due soon)\b|பில்|बिल/i,
  advice:
    /\b(financial|finances|invest(?:ing|ments?)?|sip|mutual funds?|debt|loans?|interest|insurance|tax(?:es)?|credit score|money management|retirement|fixed deposits?|money advice)\b|முதலீ|கடன்|निवेश|कर्ज|ऋण/i,
}
type Topic = keyof typeof topics
const period = {
  last: /last month|previous month|கடந்த மாத|पिछले महीने/i,
  week: /this week|last 7 days|past week|இந்த வார|इस हफ्ते|इस सप्ताह/i,
  today: /\btoday\b|இன்று|आज/i,
  yesterday: /\byesterday\b|நேற்று|कल/i,
  all: /\b(all time|ever)\b|எல்லா|अब तक/i,
  current: /this month|இந்த மாத|इस महीने/i,
}
const duration = /(\d+)\s*(months?\b|years?\b|மாத(?!ம் தோறும்)|வருட|ஆண்டு|महीन|साल|वर्ष)/i
const percentage = /(\d+(?:\.\d{1,2})?)\s*(?:%|percent|சதவீத|प्रतिशत)/i
const amount =
  /(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(lakhs?|lacs?|thousand|k\b|லட்சம்|हजार|लाख)?/i
function toPaise(text?: string) {
  const value = text?.match(amount)
  if (!value) return
  const unit = value[2]
  const multiplier = !unit ? 1 : /^l|லட்சம்|लाख/i.test(unit) ? 100000 : 1000
  return Math.round(Number(value[1].replaceAll(',', '')) * multiplier * 100)
}
const normalize = (q: string) =>
  q
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[௦-௯]/g, (c) => String(c.charCodeAt(0) - 3046))
    .replace(/\b(?:for|over|in) (?:a|one) year\b/gi, 'for 12 months')
function slots(q: string) {
  const text = normalize(q)
  const span = text.match(duration)
  const months = span
    ? Number(span[1]) * (/year|வருட|ஆண்டு|साल|वर्ष/i.test(span[2]) ? 12 : 1)
    : undefined
  const percent = text.match(percentage)
  const values = text
    .replace(duration, '')
    .replace(percentage, '')
    .replace(/7 days/i, '')
    .match(new RegExp(amount, 'gi'))
  const paise = toPaise(values?.[0])
  const topic = (Object.keys(topics) as Topic[]).find((t) => topics[t].test(text))
  const category = names.find((c) => categories[c].test(text))
  const range = (Object.keys(period) as (keyof typeof period)[]).find((k) => period[k].test(text))
  const reach =
    topic === 'save' && values?.length === 2 && /\b(?:to reach|to hit|until I have)\b/i.test(text)
      ? toPaise(values[1])
      : undefined
  return {
    topic,
    threshold: /\b(above|over|more than|at least)\b/i.exec(text)?.[1].toLowerCase(),
    category,
    range,
    months,
    paise,
    reach,
    percent: percent ? Number(percent[1]) : undefined,
    multiple: !reach && (values?.length ?? 0) > 1,
    largest: /largest|biggest|highest|பெரிய|सबसे बड़ा/i.test(q),
    target:
      /\b(?:in|over|within)\s+\d+\s*(?:month|year)/i.test(q) &&
      !/per month|each month|a month|monthly|every month/i.test(q),
  }
}
type Scenario = ReturnType<typeof slots>

// Only inherit typed slots. A fresh intent clears the previous scenario.
export function conversation(question: string, history: string[]) {
  let last: Scenario | undefined
  for (const q of [...history, question]) {
    const next = slots(q)
    if (
      (last?.topic === 'spend' || last?.topic === 'cut') &&
      /\b(cut|reduce|trim) (that|it|this)\b/i.test(q)
    ) {
      next.topic = 'cut'
      next.category ??= last.category
    }
    const fragment = normalize(q)
      .replace(duration, ' ')
      .replace(percentage, ' ')
      .replace(amount, ' ')
      .replace(
        /\b(and|or|what|how|if|about|instead|for|in|then|only|try|make it|that|per month|monthly|more|why|explain|please|a month|last month|this month|today|yesterday|this week|years?|months?)\b/gi,
        '',
      )
      .replace(/கடந்த மாதம்|இந்த மாதம்|என்றால்|ங்களுக்கு|ங்கள்|और|के लिए|नों|ने|पिछले महीने|इस महीने|अगर/g, '')
      .replace(/[\s?.!,]+/g, '')
    const continuation = /^(?:what about|how about|and|instead|only|just)\b|\binstead\b/i.test(q)
    const follow =
      last &&
      ((!next.topic && (!fragment || (!!next.category && continuation))) ||
        (next.topic === last.topic && continuation && !!next.topic))
    if (follow && last) {
      next.topic ??= next.category && last.topic !== 'cut' ? 'spend' : last.topic
      next.range ??= last.range
      next.category ??= last.category
      next.threshold ??= last.threshold
      next.months ??= last.months
      if (next.paise === undefined && next.percent === undefined) {
        next.paise = last.paise
        next.percent = last.percent
      }
      next.target ||= last.target
      next.reach ??= last.reach
      next.largest ||= last.largest
    }
    if (!next.topic && next.category && next.range) next.topic = 'spend'
    last = next
  }
  return last!
}

export function advice(
  question: string,
  history: string[],
  data: Summary,
  limit: number | null,
  today: string,
  language: string,
  protect: (value: string) => string = (value) => value,
) {
  const s = conversation(question, history)
  const { topic, paise, percent, months = 12 } = s
  const lang = /[\u0b80-\u0bff]/.test(question)
    ? 1
    : /[\u0900-\u097f]/.test(question)
      ? 2
      : language === 'ta-IN'
        ? 1
        : language === 'hi-IN'
          ? 2
          : 0
  const t = (en: string, ta: string, hi: string) => [en, ta, hi][lang]
  const start = today.slice(0, 8) + '01'
  const shift = (date: string, n: number) =>
    new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10)
  const end = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0))
    .toISOString()
    .slice(0, 10)
  const bills = data.plans.filter((p) => p.kind === 'Bill' && !p.completed && p.due && p.due <= end)
  const reserve = bills.reduce((n, p) => n + p.amount, 0)
  const current = data.rows.filter((r) => r.day >= start && r.day <= today)
  const income = current.reduce((n, r) => n + r.income, 0)
  const spent = current.reduce((n, r) => n + r.net, 0)
  const free = income - spent - reserve
  const room = limit === null ? null : limit - spent - reserve
  const totals = new Map<keyof typeof labels, number>()
  for (const r of current)
    if (r.net > 0) {
      const c = categoryOf(r.category)
      totals.set(c, (totals.get(c) ?? 0) + r.net)
    }
  const ranked = [...totals].sort((a, b) => b[1] - a[1])
  // Only finite, locally defined signals are allowed into the model context.
  const signals = {
    topic,
    language: t('English', 'Tamil', 'Hindi'),
    previous: history.length
      ? conversation(history.at(-1)!, history.slice(0, -1)).topic
      : undefined,
    incomeRecorded: income > 0,
    surplus: free > 0,
    overBudget: room !== null && room < 0,
    billsDue: reserve > 0,
    leadingCategory: ranked[0]?.[0],
  }
  const result = (answer: string, coach = false) => ({ answer, signals, coach })
  const breakdown = t(
    `Income ${money(income)} · Spent ${money(spent)} · Unpaid bills through month-end ${money(reserve)}.`,
    `வருமானம் ${money(income)} · செலவு ${money(spent)} · மாத இறுதி வரை செலுத்த வேண்டிய பில்கள் ${money(reserve)}.`,
    `आय ${money(income)} · खर्च ${money(spent)} · महीने के अंत तक बकाया बिल ${money(reserve)}।`,
  )
  const missing = t(
    'No income is recorded this month, so I can’t confirm available cash.',
    'இந்த மாத வருமானம் பதிவாகவில்லை. கையிருப்பை உறுதிப்படுத்த முடியாது.',
    'इस महीने आय दर्ज नहीं है, इसलिए उपलब्ध नकदी की पुष्टि नहीं कर सकता।',
  )
  if (
    s.multiple ||
    months < 1 ||
    months > 600 ||
    (paise !== undefined && (!paise || paise > 1e12)) ||
    (percent !== undefined && (percent <= 0 || percent > 100)) ||
    (s.reach !== undefined && (!s.reach || s.reach > 1e12)) ||
    (paise && percent)
  )
    return result(
      t(
        'Please give one amount and a period of 1–600 months, or a percentage up to 100%.',
        'ஒரு தொகையும் 1–600 மாதங்களும் அல்லது 100% வரை ஒரு சதவீதமும் குறிப்பிடவும்.',
        'एक राशि और 1–600 महीने या 100% तक का प्रतिशत दें।',
      ),
    )
  if (topic === 'spend' || topic === 'income') {
    const to =
      s.range === 'last' ? shift(start, -1) : s.range === 'yesterday' ? shift(today, -1) : today
    const from =
      s.range === 'all'
        ? '1900-01-01'
        : s.range === 'week'
          ? shift(today, -6)
          : s.range === 'today' || s.range === 'yesterday'
            ? to
            : to.slice(0, 8) + '01'
    const search = ` ${question.toLowerCase().replace(/[?!.]+$/, '')} `
    const merchant = data.rows.reduce<string | undefined>((found, r) => {
      const name = r.merchant.toLowerCase()
      return name.length > (found?.length ?? 2) &&
        search.includes(` ${name} `) &&
        !names.some((c) => c.toLowerCase() === name)
        ? r.merchant
        : found
    }, undefined)
    const requestedMerchant =
      !merchant &&
      !s.category &&
      /\b(?:spent|spend|paid|spending)\s+(?:at|to|on)\s+[a-z]/i.test(question)
    if (requestedMerchant)
      return result(
        t(
          'I couldn’t match that name. Try the merchant as printed on the payment.',
          'பெயர் பொருந்தவில்லை. பதிவில் உள்ள பெயரைப் பயன்படுத்தவும்.',
          'नाम नहीं मिला। भुगतान में दर्ज नाम इस्तेमाल करें।',
        ),
      )
    const rows = data.rows.filter(
      (r) =>
        r.day >= from &&
        r.day <= to &&
        (merchant
          ? r.merchant.toLowerCase() === merchant.toLowerCase()
          : !s.category || categoryOf(r.category) === s.category),
    )
    const value = (r: Summary['rows'][number]) => (topic === 'spend' ? r.net : r.income)
    const minimum = s.threshold && paise ? paise - (s.threshold === 'at least' ? 1 : 0) : 0
    const amounts = rows.filter((r) => value(r) > minimum)
    const largest = amounts.reduce<(typeof amounts)[number] | undefined>(
      (a, b) => (a && value(a) >= value(b) ? a : b),
      undefined,
    )
    const total = s.largest && largest ? value(largest) : amounts.reduce((n, r) => n + value(r), 0)
    const periodLabel = s.range === 'all' ? t('All time', 'இதுவரை', 'अब तक') : `${from} – ${to}`
    const title = topic === 'spend' ? t('Spending', 'செலவு', 'खर्च') : t('Income', 'வருமானம்', 'आय')
    const groups = new Map<keyof typeof labels, number>()
    if (!s.largest && !merchant && !s.category && topic === 'spend')
      for (const r of amounts) {
        const key = categoryOf(r.category)
        groups.set(key, (groups.get(key) ?? 0) + value(r))
      }
    const detail = [...groups]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c, n]) => `${labels[c][lang]} ${money(n)}`)
      .join(' · ')
    const filter = merchant ? protect(merchant) : (s.category ? labels[s.category][lang] : '')
    return result(
      `${periodLabel}\n${s.largest ? t('Largest', 'அதிகபட்சம்', 'सबसे बड़ा') + ' ' : ''}${title}${filter ? ' · ' + filter : ''}: ${money(total)}${s.largest && largest ? ` · ${protect(largest.merchant)} (${largest.day})` : ''}${detail ? '\n' + detail : ''}`,
    )
  }
  if (topic === 'balance') {
    const balances = data.accounts.filter((a) => a.balance !== null)
    return result(
      balances
        .map((a) => `${protect(a.name)} ••${protect(a.suffix)}: ${money(a.balance!)} (${a.asOf ?? '—'})`)
        .join('\n') ||
        t('No bank balance recorded.', 'வங்கி இருப்பு பதிவாகவில்லை.', 'बैंक बैलेंस दर्ज नहीं है।'),
    )
  }
  if (topic === 'bills')
    return result(
      bills.length
        ? [
            t(
              `Due through ${end}: ${money(reserve)}`,
              `${end} வரை: ${money(reserve)}`,
              `${end} तक देय: ${money(reserve)}`,
            ),
            ...bills.slice(0, 5).map((p) => `${protect(p.name)}: ${money(p.amount)} · ${p.due}`),
          ].join('\n')
        : t(
            'No unpaid bills due through month-end.',
            'இந்த மாதம் செலுத்த வேண்டிய பில்கள் இல்லை.',
            'महीने के अंत तक कोई बिल बकाया नहीं है।',
          ),
    )
  if (topic === 'goals') {
    const goals = data.plans.filter((p) => p.kind === 'Goal' && !p.completed)
    const selected = goals.filter((p) => question.toLowerCase().includes(p.name.toLowerCase()))
    return result(
      (selected.length ? selected : goals)
        .slice(0, 5)
        .map((g) => {
          const gap = Math.max(0, g.amount - g.saved)
          const count =
            g.due && g.due >= today
              ? 1 +
                (+g.due.slice(0, 4) - +today.slice(0, 4)) * 12 +
                (+g.due.slice(5, 7) - +today.slice(5, 7))
              : undefined
          return `${protect(g.name)}: ${money(g.saved)} / ${money(g.amount)} · ${t('remaining', 'மீதம்', 'बाकी')} ${money(gap)}${g.due ? ' · ' + g.due : ''}${count ? `\n${t('From this month', 'இந்த மாதம் முதல்', 'इस महीने से')}: ${money(Math.ceil(gap / count))}/${t('month', 'மாதம்', 'माह')}` : ''}`
        })
        .join('\n') ||
        t('No active savings goals.', 'சேமிப்பு இலக்குகள் இல்லை.', 'कोई सक्रिय बचत लक्ष्य नहीं है।'),
    )
  }
  if (topic === 'save' && (paise || percent)) {
    if (/\b(daily|weekly|yearly|annually|(?:each|every|a|per) (?:day|week|year))\b/i.test(question))
      return result(
        t(
          'What amount would you like to save per month?',
          'மாதம் எவ்வளவு சேமிக்க விரும்புகிறீர்கள்?',
          'हर महीने कितनी बचत करना चाहते हैं?',
        ),
      )
    if (percent && !income) return result(missing)
    const contribution = percent
      ? Math.round((income * percent) / 100)
      : s.target
        ? Math.ceil(paise! / months)
        : paise!
    if (s.reach && contribution) {
      const count = Math.ceil(s.reach / contribution)
      return result(
        t(
          `At ${money(contribution)} per month, you’ll reach ${money(s.reach)} in ${count} months without interest.`,
          `மாதம் ${money(contribution)} சேமித்தால் ${count} மாதங்களில் ${money(s.reach)} கிடைக்கும் (வட்டி இல்லாமல்).`,
          `हर महीने ${money(contribution)} की बचत से ${count} महीनों में ${money(s.reach)} का लक्ष्य पूरा होगा, बिना ब्याज के।`,
        ),
      )
    }
    const total = s.target && paise ? paise : contribution * months
    return result(
      t(
        `${money(contribution)} a month for ${months} months ${s.target ? 'would reach your target of' : 'adds up to'} ${money(total)}, without interest.`,
        `மாதம் ${money(contribution)} வீதம் ${months} மாதங்களில் ${money(total)} சேமிக்கலாம். வட்டி சேர்க்கப்படவில்லை.`,
        `हर महीने ${money(contribution)} से ${months} महीनों में ${money(total)} की बचत होगी, बिना ब्याज के।`,
      ) +
        ' ' +
        (!income
          ? missing
          : t(
              `After this month’s spending, bills and contribution: ${money(free - contribution)}.`,
              `செலவு, பில்கள் மற்றும் சேமிப்புக்குப் பின்: ${money(free - contribution)}.`,
              `इस महीने खर्च, बिल और बचत के बाद: ${money(free - contribution)}।`,
            )),
    )
  }
  if (topic === 'afford') {
    if (!paise)
      return result(
        t('How much would the purchase cost?', 'பொருளின் விலை என்ன?', 'खरीद की कीमत कितनी है?'),
      )
    const after = income ? Math.min(free, room ?? free) : room
    if (after === null) return result(`${missing} ${breakdown}`)
    const delta = after - paise
    const source = income
      ? room === null
        ? t('recorded cash flow', 'பணப்புழக்கம்', 'दर्ज नकदी प्रवाह')
        : t('cash flow and budget', 'பணப்புழக்கம் மற்றும் பட்ஜெட்', 'नकदी प्रवाह और बजट')
      : t('budget only', 'பட்ஜெட் மட்டும்', 'केवल बजट')
    return result(
      `${money(paise)} · ${source}: ${delta < 0 ? t('short by', 'பற்றாக்குறை', 'कमी') : t('remaining', 'மீதம்', 'बाकी')} ${money(Math.abs(delta))}.\n${breakdown}${income ? '' : ' ' + missing}`,
    )
  }
  if (topic === 'cut') {
    const base = s.category ? (totals.get(s.category) ?? 0) : spent
    const cut = paise ?? Math.round((base * (percent ?? 10)) / 100)
    const name = s.category ? labels[s.category][lang] : t('Spending', 'செலவு', 'खर्च')
    if (cut > base || !base)
      return result(
        `${name}: ${money(base)}. ` +
          t(
            'Choose a smaller cut or another category.',
            'வேறு பிரிவைத் தேர்ந்தெடுக்கவும்.',
            'कम कटौती या दूसरी श्रेणी चुनें।',
          ),
      )
    return result(
      `${name}: ${money(base)} → ${money(base - cut)}${paise ? '' : ` (−${percent ?? 10}%)`}.\n` +
        t(
          `That saves ${money(cut)} this month, or ${money(cut * months)} over ${months} months if repeated.`,
          `மாதம் ${money(cut)} சேமித்தால் ${months} மாதங்களில் ${money(cut * months)}.`,
          `हर महीने ${money(cut)} की बचत से ${months} महीनों में ${money(cut * months)} बचेंगे।`,
        ),
      !paise && !percent,
    )
  }
  if (topic === 'emergency')
    return result(
      t(
        'Start with one month of essential costs in an accessible savings account.',
        'ஒரு மாத அத்தியாவசிய செலவுகளை தனி சேமிப்புக் கணக்கில் வையுங்கள்.',
        'एक महीने के जरूरी खर्च अलग बचत खाते में रखें।',
      ) +
        ' ' +
        breakdown,
      true,
    )
  if (topic === 'budget') {
    const remaining = paise !== undefined ? paise - spent - reserve : room
    const days = +end.slice(-2) - +today.slice(-2) + 1
    return result(
      `${breakdown}\n` +
        (remaining === null
          ? t('No monthly limit set.', 'மாத வரம்பு இல்லை.', 'मासिक सीमा तय नहीं है।')
          : t(
              `Budget left: ${money(remaining)}. Daily cap including today: ${money(Math.max(0, Math.floor(remaining / days)))}.`,
              `மீதமுள்ள பட்ஜெட்: ${money(remaining)}. இன்றிலிருந்து தினசரி வரம்பு: ${money(Math.max(0, Math.floor(remaining / days)))}.`,
              `शेष बजट: ${money(remaining)}। आज से दैनिक सीमा: ${money(Math.max(0, Math.floor(remaining / days)))}।`,
            )),
      /plan|help|advice/i.test(question),
    )
  }
  if (topic === 'save') {
    // Average only closed calendar months with recorded income. The current
    // partial month is shown separately, not extrapolated as a typical month.
    const completed = new Map<string, { income: number; net: number }>()
    const since = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 4, 1))
      .toISOString()
      .slice(0, 10)
    for (const r of data.rows)
      if (r.day >= since && r.day < start) {
        const key = r.day.slice(0, 7)
        const month = completed.get(key) ?? { income: 0, net: 0 }
        month.income += r.income
        month.net += r.income - r.net
        completed.set(key, month)
      }
    const samples = [...completed.values()].filter((m) => m.income > 0)
    if (samples.length) {
      const average = money(Math.floor(samples.reduce((n, m) => n + m.net, 0) / samples.length))
      return result(
        t(
          `Average monthly income less spending: ${average} across ${samples.length} recent full months with income recorded.`,
          `வருமானம் பதிவான ${samples.length} முழு மாதங்களில் சராசரி மாத மீதம்: ${average}.`,
          `आय दर्ज हुए पिछले ${samples.length} पूरे महीनों में औसत मासिक शेष: ${average}।`,
        ) + `\n${breakdown}`,
        true,
      )
    }
  }
  const next = ranked.find(([c]) => ['Food', 'Shopping', 'Entertainment'].includes(c))
  const tip = next
    ? `\n${labels[next[0]][lang]}: −10% → ${money(Math.round(next[1] / 10))} ${t('potential savings', 'சேமிக்கலாம்', 'संभावित बचत')}.`
    : ''
  return result(
    `${breakdown}\n${income ? t(`Left so far this month: ${money(free)}.`, `இந்த மாத மீதம்: ${money(free)}.`, `इस महीने अब तक शेष: ${money(free)}।`) : missing}${tip}`,
    true,
  )
}
