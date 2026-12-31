// Shared by Android, the import form and the API. Exact sender aliases only:
// a transactional DLT suffix by itself does not identify a bank.
const directory = {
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
export const bankSenderCodes = Object.values(directory).flat()
// IFSC prefixes are separate from the approved SMS sender aliases.
export function bankFromIfsc(code: string) {
  return ifscBanks[code.toUpperCase().slice(0, 4)]
}
const ifscBanks: Record<string, keyof typeof directory> = {
  UTIB: 'Axis Bank',
  CNRB: 'Canara Bank',
  IDIB: 'Indian Bank',
  HDFC: 'HDFC Bank',
  ICIC: 'ICICI Bank',
  SBIN: 'State Bank of India',
  KKBK: 'Kotak Mahindra Bank',
  BARB: 'Bank of Baroda',
  BKID: 'Bank of India',
  MAHB: 'Bank of Maharashtra',
  CBIN: 'Central Bank of India',
  IDFB: 'IDFC FIRST Bank',
  IOBA: 'Indian Overseas Bank',
  PUNB: 'Punjab National Bank',
  PSIB: 'Punjab & Sind Bank',
  UCBA: 'UCO Bank',
  UBIN: 'Union Bank of India',
  IBKL: 'IDBI Bank',
  INDB: 'IndusInd Bank',
  FDRL: 'Federal Bank',
  SIBL: 'South Indian Bank',
  KARB: 'Karnataka Bank',
  KVBL: 'Karur Vysya Bank',
  CIUB: 'City Union Bank',
  TMBL: 'Tamilnad Mercantile Bank',
  YESB: 'YES Bank',
  RATN: 'RBL Bank',
  BDBL: 'Bandhan Bank',
  AUBL: 'AU Small Finance Bank',
  ESFB: 'Equitas Small Finance Bank',
  UJVN: 'Ujjivan Small Finance Bank',
  PYTM: 'Paytm Payments Bank',
  AIRP: 'Airtel Payments Bank',
  IPOS: 'India Post Payments Bank',
}
const aliases = new Map<string, string>()
for (const [name, codes] of Object.entries(directory)) {
  aliases.set(name.toUpperCase(), name)
  for (const code of codes) aliases.set(code, name)
}

export function bankNameFor(value: string) {
  return aliases.get(value.trim().replace(/\s+/g, ' ').toUpperCase())
}

export function senderCode(sender: string) {
  const header = sender.trim()
  // TMB: variable two-character carrier and one-character suffix. Keep the
  // whole header anchored and the bank identifier exact, as in BankAlertsModule.
  if (/^[^\s-]{2}-TMBANK-[^\s-]$/iu.test(header)) return 'TMBANK'
  const id = header
    .toUpperCase()
    .replace(/^[A-Z]{2}-/, '')
    .replace(/-[ST]$/, '')
  // Display names are accepted in statement headings, never as SMS identities.
  return bankSenderCodes.includes(id) ? id : undefined
}

export function bankFromSender(sender: string) {
  const code = senderCode(sender)
  return code && aliases.get(code)
}
