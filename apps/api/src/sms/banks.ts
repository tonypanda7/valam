// Shared by Android, the import form and the API. Exact sender aliases only:
// a transactional DLT suffix by itself does not identify a bank.
const directory: Record<string, string[]> = {
  'Axis Bank': ['AXISBK', 'AXIS'],
  'Canara Bank': ['CANBNK', 'CANARA'],
  'Indian Bank': ['INDBNK'],
  'HDFC Bank': ['HDFCBK', 'HDFC'],
  'ICICI Bank': ['ICICIB', 'ICICI'],
  'State Bank of India': ['SBIN', 'SBI', 'SBIBNK', 'SBIINB', 'SBIUPI'],
  'Kotak Mahindra Bank': ['KOTAK', 'KOTAKB'],
  'Bank of Baroda': ['BOBTXN', 'BOB'],
  'Bank of India': ['BOIIND', 'BOI'],
  'Bank of Maharashtra': ['MAHABK'],
  'Central Bank of India': ['CBIINB', 'CENTBK'],
  'Indian Overseas Bank': ['IOBCHN', 'IOB'],
  'Punjab National Bank': ['PNBSMS', 'PNB'],
  'Punjab & Sind Bank': ['PSBANK'],
  'UCO Bank': ['UCOBNK'],
  'Union Bank of India': ['UNIONB', 'UBIN'],
  'IDBI Bank': ['IDBIBK', 'IDBI'],
  'IDFC FIRST Bank': ['IDFCFB', 'IDFCBK'],
  'IndusInd Bank': ['INDBAL', 'INDUSB'],
  'Federal Bank': ['FEDBNK'],
  'South Indian Bank': ['SIBSMS'],
  'Karnataka Bank': ['KARBNK'],
  'Karur Vysya Bank': ['KVBANK', 'KVBSMS'],
  'City Union Bank': ['CUBANK'],
  'Tamilnad Mercantile Bank': ['TMBANK'],
  'YES Bank': ['YESBNK'],
  'RBL Bank': ['RBLBNK'],
  'Bandhan Bank': ['BANDHN'],
  'AU Small Finance Bank': ['AUBANK'],
  'Equitas Small Finance Bank': ['EQUITB'],
  'Ujjivan Small Finance Bank': ['UJJIVN'],
  'Paytm Payments Bank': ['PAYTMB', 'PYTMBK'],
  'Airtel Payments Bank': ['AIRBNK'],
  'India Post Payments Bank': ['IPBMSG', 'IPPB'],
}

export const bankNames = Object.keys(directory).sort()
const aliases = new Map<string, string>()
for (const [name, codes] of Object.entries(directory)) {
  aliases.set(name.toUpperCase(), name)
  for (const code of codes) aliases.set(code, name)
}

export function bankNameFor(value: string) {
  return aliases.get(value.trim().replace(/\s+/g, ' ').toUpperCase())
}

export function bankFromSender(sender: string) {
  const id = sender
    .trim()
    .toUpperCase()
    .replace(/^[A-Z]{2}-/, '')
    .replace(/-[ST]$/, '')
  return bankNameFor(id)
}
