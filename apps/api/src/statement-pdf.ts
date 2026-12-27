import { BadRequestException } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { dirname, sep } from 'node:path'
import { z } from 'zod'
import { bankNames, bankFromIfsc, bankNameFor } from './sms/banks'

type Cell = { x: number; end: number; text: string }
type Column =
  | 'date'
  | 'time'
  | 'value'
  | 'merchant'
  | 'reference'
  | 'debit'
  | 'credit'
  | 'balance'
  | 'amount'
  | 'direction'
type Layout = { key: Column; x: number; end: number }[]
type RecordLine = Partial<Record<Column, string>>
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const datePattern =
  /^(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[ ./-](?:\d{1,2}|[a-z]{3,9})[ ./-](?:\d{4}|\d{2}))\b/i
const error = (message: string): never => {
  throw new BadRequestException(message)
}
export function parseDate(text: string) {
  const match = text.trim().match(datePattern)
  if (!match) return
  let [d, m, y] = match[1].split(/[ ./-]/)
  if (d.length === 4) [d, y] = [y, d]
  if (y.length === 2) y = (+y > 70 ? '19' : '20') + y
  if (/[a-z]/i.test(m)) m = String(months.indexOf(m.slice(0, 3).toLowerCase()) + 1)
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  if (!z.iso.date().safeParse(iso).success)
    error('Invalid transaction date in PDF. Check the statement date format.')
  return iso
}
function column(label: string): Column | undefined {
  const s = label.toLowerCase().replace(/[^a-z]/g, '')
  if (/value(date|dt)/.test(s)) return 'value'
  if (/^(txn|transaction)?time$/.test(s)) return 'time'
  if (/date|^(txn|tran|post)dt$/.test(s)) return 'date'
  if (/balance|^bal$|closingbal|runningbal/.test(s)) return 'balance'
  if (/withdrawal.*deposit/.test(s)) return 'amount'
  if (/drcr|crdr|debitcredit|creditdebit|^type$/.test(s)) return 'direction'
  if (/withdraw|debit|^dr(amt|amount)?$/.test(s)) return 'debit'
  if (/deposit|credit|^cr(amt|amount)?$/.test(s)) return 'credit'
  if (/description|narration|particular|details|remarks|transactioninfo/.test(s)) return 'merchant'
  if (/ref|cheque|chq|instrument|utr|txnno|txnid/.test(s)) return 'reference'
  if (/amount|^amt$/.test(s)) return 'amount'
}
function header(cells: Cell[]): Layout | undefined {
  const found: Layout = []
  for (const c of cells) {
    const key = column(c.text)
    if (key && !found.some((h) => h.key === key)) found.push({ ...c, key })
  }
  const has = (k: Column) => found.some((h) => h.key === k)
  if (has('date') && has('merchant') && ((has('credit') && has('debit')) || has('amount')))
    return found
}
function money(text: string | undefined) {
  const clean = (text ?? '').replace(/₹|rs\.?|inr|,|\s/gi, '')
  if (!clean || /^[-–—]+$/.test(clean)) return ''
  const m = clean.match(/^(\(?-?\d+(?:\.\d{1,2})?\)?)(?:\(?([cd]r)\.?\)?)?$/i)
  if (!m)
    error('A PDF amount could not be read. Use a text statement or review the file with Vision.')
  const value = m![1].replace(/[()]/g, '')
  return (m![2]?.toLowerCase() === 'dr' || clean.startsWith('(')) && !value.startsWith('-')
    ? '-' + value
    : value
}
function readCells(cells: Cell[], layout: Layout) {
  const row: RecordLine = {}
  for (const c of cells) {
    if (c.end < layout[0].x - 12) continue
    const mid = (c.x + c.end) / 2
    const nearest = layout.reduce((best, h) =>
      Math.abs((h.x + h.end) / 2 - mid) < Math.abs((best.x + best.end) / 2 - mid) ? h : best,
    )
    let k = nearest.key
    // Long narrations may reach into an empty reference or withdrawal column.
    const merchant = layout.find((h) => h.key === 'merchant')!
    if (Math.abs(c.x - merchant.x) < 10 && !parseDate(c.text)) k = 'merchant'
    row[k] = [row[k], c.text].filter(Boolean).join(' ')
  }
  return row
}
export function finish(records: RecordLine[]) {
  const occurrences = new Map<string, number>()
  const rows = records.map((r, i) => {
    const printed = r.date?.trim().replace(/(\d)T(?=\d\d:)/, '$1 ') ?? ''
    const day = parseDate(printed)
    const stamp = r.time || printed.replace(datePattern, '').trim()
    let date = day
    if (stamp.includes(':') || r.time) {
      const match = stamp.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?$/i)
      if (!match || +match[1] > 23 || (match[4] && (+match[1] < 1 || +match[1] > 12)))
        return error('Invalid payment time in statement.')
      const hour = match[4] ? (+match[1] % 12) + (/pm/i.test(match[4]) ? 12 : 0) : +match[1]
      if (day) date = `${day}T${String(hour).padStart(2, '0')}:${match[2]}:${match[3] ?? '00'}`
    }
    const description = r.merchant?.replace(/\s+/g, ' ').trim() || 'Bank payment'
    let dr = money(r.debit),
      cr = money(r.credit)
    if (r.amount) {
      const amount = money(r.amount)
      const indicator = `${r.direction ?? ''} ${r.amount}`
      if (/dr|debit/i.test(indicator) || amount.startsWith('-')) dr = amount.replace(/^-/, '')
      else if (/cr|credit/i.test(indicator)) cr = amount
      else error(`Missing debit or credit direction at PDF transaction ${i + 1}.`)
    }
    if (!date || !!Number(dr) === !!Number(cr))
      error(
        `Could not identify debit and credit at PDF transaction ${i + 1}. Try a bank CSV or Vision.`,
      )
    const balance = money(r.balance)
    const rawRef = r.reference?.replace(/\s/g, '')
    const ref =
      rawRef && !/^[-–—0]+$/.test(rawRef)
        ? rawRef
        : description.match(
            /(?:UPI(?:\/(?:P2[AMP]|DR|CR))?|UTR|RRN|IMPS|REF)[\s:/-]*(\d{10,18})\b/i,
          )?.[1]
    const key =
      ref ||
      'PDF-' +
        createHash('sha256')
          .update(JSON.stringify([date, dr, cr, balance]))
          .digest('hex')
          .slice(0, 24)
    const n = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, n)
    const fields = [date!, description, n === 1 ? key : key + '-' + n, dr, cr]
    if (balance) fields.push(balance)
    return fields
  })
  if (rows.some((r) => r.length !== rows[0].length))
    error('Some running balances are missing in the PDF. Check the original statement.')
  const reconciles = (list: string[][]) =>
    list.every(
      (r, i) =>
        !i ||
        r.length < 6 ||
        Math.round(Number(list[i - 1][5]) * 100) +
          Math.round(Number(r[4]) * 100) -
          Math.round(Number(r[3]) * 100) ===
          Math.round(Number(r[5]) * 100),
    )
  if (
    rows[0]?.[0].slice(0, 10) > rows.at(-1)?.[0].slice(0, 10)! ||
    (!reconciles(rows) && reconciles([...rows].reverse()))
  )
    rows.reverse()
  if (!reconciles(rows))
    error('The extracted amounts do not match the running balances. Check the original statement.')
  return rows
}

// Some PDFs draw most column labels as outlines. Use the actual narration
// cell between the two date columns and the financial columns instead.
export function wrappedDescription(lines: Cell[][], index: number, cell: Cell) {
  const previous = lines[index - 1]?.map((c) => c.text).join(' ') ?? ''
  const prefix = previous.match(/^(?:(?:DEP|WDL)\s+TFR\s+)?((?:UPI|IMPS|NEFT|RTGS)[/*].*)$/i)?.[1]
  let text =
    prefix && !/^(UPI|IMPS|NEFT|RTGS)[/*]/i.test(cell.text) ? `${prefix} ${cell.text}` : cell.text
  for (let i = index + 1; i < lines.length; i++) {
    const [next] = lines[i]
    if (
      lines[i].length !== 1 ||
      Math.abs(next.x - cell.x) > 3 ||
      /^(?:\d+\s+AT\b|(?:DEP|WDL)\s+TFR\b|page\b|closing balance)/i.test(next.text)
    )
      break
    // A line break can split a word, an initial, or a reference. Preserve
    // separate words and initials; don't expand bank-truncated names.
    const join =
      /[/*-]$/.test(text) ||
      /^[/*]/.test(next.text) ||
      (/[a-z]$/.test(text) && /^[a-z]+\/[A-Z]{4}\//.test(next.text) && !/^and\//.test(next.text)) ||
      (/\b[A-Z]{7}$/.test(text) && /^[A-Z]\/[A-Z]{4}\//.test(next.text)) ||
      (/\d$/.test(text) && /^\d/.test(next.text))
    text += (join ? '' : ' ') + next.text
  }
  return text
}

// Some tables center the date and figures vertically in a multi-line row.
// A labelled reference closes the block; the date is not its first line.
export function referenceBlocks() {
  const terminator = /^(?:chq|cheque|ref(?:erence)?|utr)(?:\s*no\.?)?\s*[:#]\s*(\S+)$/i
  const rows: RecordLine[] = []
  let layout: Layout | undefined
  let opening: number | undefined, closing: number | undefined
  let row: RecordLine = {}
  let parts: string[] = []
  const paise = (s?: string) => Math.round(Number(money(s)) * 100)
  function page(lines: Cell[][]) {
    if (closing !== undefined) return true
    const start = lines.findIndex((cells) => !!header(cells))
    const columns = start < 0 ? undefined : header(lines[start])
    if (
      !layout &&
      (!columns ||
        columns.some((c) => c.key === 'reference') ||
        !['date', 'merchant', 'credit', 'debit', 'balance'].every((k) =>
          columns.some((c) => c.key === k),
        ) ||
        !lines.some((cells) => cells.some((c) => terminator.test(c.text))))
    )
      return false
    if (columns) layout = columns
    const col = (k: Column) => layout!.find((c) => c.key === k)!
    const moneyCols = layout!
      .filter((c) => ['debit', 'credit', 'balance'].includes(c.key))
      .sort((a, b) => a.x - b.x)
    const left = col('date').end + 4
    const right = (col('merchant').end + moneyCols[0].x) / 2
    for (const cells of lines.slice(start + 1)) {
      const text = cells.map((c) => c.text).join(' ')
      if (/^page\s+\d/i.test(text)) continue
      if (/^(?:opening|closing) balance\b/i.test(text)) {
        const amount = paise(cells.at(-1)!.text)
        if (/^opening/i.test(text)) opening = amount
        else {
          closing = amount
          break
        }
        continue
      }
      let ref: string | undefined
      for (const c of cells) {
        if (c.x < left && datePattern.test(c.text)) {
          if (row.date) error('Missing reference between two statement payments.')
          row.date = c.text
        } else if (c.x < right) {
          const match = c.text.match(terminator)
          if (match) ref = match[1]
          else parts.push(c.text)
        } else if (/\d/.test(c.text)) {
          const slot = moneyCols.reduce((a, b) =>
            Math.abs(c.end - a.end) < Math.abs(c.end - b.end) ? a : b,
          )
          if (row[slot.key]) error('Ambiguous statement amount.')
          row[slot.key] = c.text
        }
      }
      if (ref) {
        if (!row.date || !row.balance || !parts.length) error('Incomplete payment in statement.')
        const merchant = parts
          .join('')
          .replace(/(\d{2}\/\d{2}\/(?:\d{4}|\d{2}))(\d\d:\d\d:\d\d)/g, '$1 $2')
        const upi = merchant.match(/^UPI\/(DR|CR)\/(\d{12})\//i)
        if (upi && (upi[2] !== ref || (upi[1].toUpperCase() === 'DR') !== !!paise(row.debit)))
          error('Payment reference or direction disagrees with the statement columns.')
        rows.push({ ...row, merchant, reference: ref })
        row = {}
        parts = []
      }
    }
    return true
  }
  function verify() {
    if (!layout) return
    if (!rows.length || row.date || row.debit || row.credit || row.balance)
      error('Incomplete final statement payment.')
    const ordered = finish(rows)
    const first = ordered[0]
    if (opening !== undefined && opening + paise(first[4]) - paise(first[3]) !== paise(first[5]))
      error('The first payment does not reconcile with the opening balance.')
    if (closing !== undefined && closing !== paise(ordered.at(-1)![5]))
      error('The last payment does not reconcile with the closing balance.')
    return ordered
  }
  return { page, verify }
}

// "Tran Date / Chq No / Particulars / Debit / Credit / Balance / Init. Br"
// uses right-aligned numbers and bottom-aligned dates. The first line of a
// wrapped narration precedes its date, even across page boundaries.
function branchTable() {
  let columns: Layout | undefined
  let branchX = 0,
    opening: number | undefined,
    closing: number | undefined
  let narration: string[] = []
  let totals: number[] | undefined
  const rows: RecordLine[] = []
  const cents = (s: string) => Math.round(Number(money(s)) * 100)
  function read(cells: Cell[], layout?: Layout) {
    const branch = cells.find((c) => /^init\.?(?:\s*br\.?)?$/i.test(c.text))
    if (
      branch &&
      layout &&
      ['reference', 'merchant', 'debit', 'credit', 'balance'].every((k) =>
        layout.some((h) => h.key === k),
      )
    ) {
      columns = layout
      branchX = branch.x
      return true
    }
    if (!columns) return false
    if (closing !== undefined) return true
    const col = (k: Column) => columns!.find((c) => c.key === k)!
    const start = col('reference').end + 2
    const end = col('debit').x - (col('credit').x - col('debit').x) * 0.32
    const text = cells
      .filter((c) => c.x >= start && c.x < end)
      .map((c) => c.text)
      .join(' ')
    const amounts = cells.filter(
      (c) => c.x >= end && c.x < branchX - 4 && /^[\d,]+\.\d\d$/.test(c.text),
    )
    if (/^opening balance/i.test(text) && amounts.length === 1) {
      opening = cents(amounts[0].text)
      return true
    }
    if (/^closing balance/i.test(text) && amounts.length === 1) {
      closing = cents(amounts[0].text)
      return true
    }
    if (/^(?:transaction\s+)?totals?/i.test(text) && amounts.length === 2) {
      totals = amounts.map((c) => cents(c.text))
      return true
    }
    const date = cells.find((c) => c.x < col('reference').x && datePattern.test(c.text))
    if (!date) {
      if (text && !amounts.length && cells[0].x >= start) narration.push(text)
      return true
    }
    if (amounts.length !== 2)
      error(`Missing amount or balance at PDF transaction ${rows.length + 1}.`)
    const [amount, balance] = amounts
    const debit = amount.end < col('credit').x
    const reference = cells.find((c) => c.x >= col('reference').x - 4 && c.x < start)?.text
    rows.push({
      date: date.text,
      merchant: [...narration, text].join(' ').trim(),
      reference,
      debit: debit ? amount.text : '',
      credit: debit ? '' : amount.text,
      balance: balance.text,
    })
    narration = []
    return true
  }
  function verify() {
    if (!columns) return
    if (!rows.length) error('No transaction rows found in the branch statement.')
    const first = rows[0]
    if (
      opening !== undefined &&
      opening + cents(first.credit!) - cents(first.debit!) !== cents(first.balance!)
    )
      error('The first payment does not reconcile with the opening balance.')
    if (closing !== undefined && closing !== cents(rows.at(-1)!.balance!))
      error('The last payment does not reconcile with the closing balance.')
    if (
      totals &&
      (['debit', 'credit'] as const).some(
        (key, i) => rows.reduce((sum, r) => sum + cents(r[key]!), 0) !== totals![i],
      )
    )
      error('Statement debit or credit totals do not reconcile.')
    return rows
  }
  return { read, verify }
}
export type StatementIdentity = { account?: string; bank?: string }

// Only inspect the statement heading. Beneficiary accounts and IFSCs in the
// transaction table never identify the statement owner.
export function statementIdentity(heading: string): StatementIdentity {
  const suffixes = new Set<string>()
  for (const hit of heading.matchAll(
    /\b(?:account|acct|a\s*\/\s*c|acc)\b[\s.:#-]*(?:(?:no|number|num)\b[\s.:#-]*)?([X*•\d-]{4,28}(?:[ \t]+\d{4})?)\b/gi,
  )) {
    const digits = hit[1].replace(/[\s-]/g, '')
    if (/^[X*•]*\d{4,20}$/i.test(digits)) suffixes.add(digits.slice(-4))
  }
  if (suffixes.size > 1) error('Multiple accounts found. Choose a single-account statement.')
  const issuers = new Set<string>()
  const names = [...bankNames].sort((a, b) => b.length - a.length)
  for (const line of heading.split('\n')) {
    const bank =
      bankNameFor(line.replace(/^bank(?: name)?\s*[:=-]?\s+/i, '')) ??
      names.find((name) => line.toLowerCase().includes(name.toLowerCase()))
    if (bank) issuers.add(bank)
    for (const hit of line.matchAll(/\b([A-Z]{4})0[A-Z0-9]{6}\b/gi)) {
      const issuer = bankFromIfsc(hit[1])
      if (issuer) issuers.add(issuer)
    }
  }
  if (issuers.size > 1) error('Multiple banks found. Choose a single-bank statement.')
  return { account: [...suffixes][0], bank: [...issuers][0] }
}

export async function pdf(data: string, password?: string, identity?: StatementIdentity) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({
    data: new Uint8Array(Buffer.from(data, 'base64')),
    password: password || undefined,
    useSystemFonts: false,
    standardFontDataUrl:
      dirname(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')) + sep,
  })
  try {
    const doc = await task.promise
    if (doc.numPages > 100) error('Choose a statement of up to 100 pages.')
    const records: RecordLine[] = []
    const branch = branchTable()
    const blocks = referenceBlocks()
    let summary: string[] | undefined
    let layout: Layout | undefined,
      hasText = false,
      active: RecordLine | undefined
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const lines = new Map<number, Cell[]>()
      for (const item of content.items)
        if ('str' in item && item.str.trim()) {
          hasText = true
          const x = item.transform[4],
            y = Math.round(item.transform[5])
          const key = [y, y - 1, y + 1, y - 2, y + 2].find((k) => lines.has(k)) ?? y
          if (!lines.has(key)) lines.set(key, [])
          lines.get(key)!.push({ x, end: x + item.width, text: item.str.trim() })
        }
      if (!lines.size) error(`Page ${p} has no selectable text. Use Vision for scanned statements.`)
      active = undefined
      const ordered = [...lines]
        .sort(([a], [b]) => b - a)
        .map(([, cells]) => cells.sort((a, b) => a.x - b.x))
      if (identity && p === 1) {
        const start = ordered.findIndex((cells) => header(cells) || datePattern.test(cells[0].text))
        const heading = ordered
          .slice(0, start < 0 ? 30 : start)
          .map((line) => line.map((c) => c.text).join(' '))
          .join('\n')
        Object.assign(identity, statementIdentity(heading))
      }
      if (blocks.page(ordered)) {
        page.cleanup()
        continue
      }
      for (const [index, cells] of ordered.entries()) {
        const text = cells.map((c) => c.text).join(' ')
        if (
          /^Brought Forward.*Dr Count.*Cr Count.*Total Debits.*Total Credits.*Closing Balance/i.test(
            text,
          )
        ) {
          summary = ordered[index + 1]?.map((c) => c.text)
          break
        }
        const columns = header(cells)
        if (branch.read(cells, columns)) continue
        if (columns) {
          layout = columns
          active = undefined
          continue
        }
        if (
          /^(?:opening balance|closing balance|total(?:s| withdrawals)?\b|statement summary|page \d|end of statement|brought forward|carried forward)/i.test(
            text,
          )
        ) {
          active = undefined
          continue
        }
        if (layout && cells.length > 1) {
          const r = readCells(cells, layout)
          if (parseDate(r.date ?? '')) {
            if (
              /^(opening balance|closing balance|brought forward|balance b\/f)/i.test(
                r.merchant ?? '',
              )
            )
              continue
            active = r
            records.push(r)
            continue
          }
          // Some Kotak narrations wrap before the Dr/Cr amount. Complete
          // only a dated row that has not received any financial cells yet.
          if (
            active &&
            !active.amount &&
            !active.debit &&
            !active.credit &&
            !active.balance &&
            !r.date &&
            r.amount &&
            r.balance &&
            /\b(?:dr|cr)\b/i.test(r.amount)
          ) {
            active.merchant = [active.merchant, r.merchant].filter(Boolean).join(' ')
            active.reference = (active.reference ?? '') + (r.reference ?? '')
            active.amount = r.amount
            active.balance = r.balance
            continue
          }
          if (active && r.merchant && !r.date && !r.balance && !r.debit && !r.credit && !r.amount) {
            active.merchant = [active.merchant, r.merchant].filter(Boolean).join(' ')
            if (r.reference) active.reference = (active.reference ?? '') + r.reference
            continue
          }
          if (r.balance && (r.debit || r.credit || r.amount) && /\d/.test(r.balance))
            error(`Could not read a transaction date on PDF page ${p}.`)
        }
        if (!datePattern.test(text)) {
          if (
            active &&
            layout &&
            cells.length === 1 &&
            Math.abs(cells[0].x - layout.find((h) => h.key === 'merchant')!.x) < 10
          )
            active.merchant = `${active.merchant ?? ''} ${text}`
          continue
        }
        const m = text.match(/^(\S+) (.+) (\S+) ([\d,.-]+) ([\d,.-]+) ([\d,.-]+)$/)
        if (!m) error(`Unrecognized table layout on PDF page ${p}. Try the bank CSV or Vision.`)
        const [, date, raw, reference, debit, credit, balance] = m!
        const merchant =
          cells.length === 7 && datePattern.test(cells[1].text)
            ? wrappedDescription(ordered, index, cells[2])
            : raw
        records.push({ date, merchant, reference, debit, credit, balance })
      }
      page.cleanup()
    }
    const completed = blocks.verify()
    if (completed) return completed
    const extracted = branch.verify() ?? records
    if (!hasText || !extracted.length)
      error('No bank transaction table found. Try the bank CSV or use Vision for a scan.')
    const rows = finish(extracted)
    if (summary) {
      const cents = (s: string) => Math.round(Number(money(s)) * 100)
      const [opening, drCount, crCount, debit, credit, closing] = summary
      const sum = (i: number) => rows.reduce((total, r) => total + cents(r[i]), 0)
      if (
        summary.length !== 6 ||
        rows.filter((r) => Number(r[3])).length !== Number(drCount) ||
        rows.filter((r) => Number(r[4])).length !== Number(crCount) ||
        sum(3) !== cents(debit) ||
        sum(4) !== cents(credit) ||
        cents(opening) + sum(4) - sum(3) !== cents(closing) ||
        cents(rows.at(-1)![5]) !== cents(closing)
      )
        error('Statement counts, totals or closing balance do not reconcile.')
    }
    return rows
  } catch (e) {
    if (e instanceof BadRequestException) throw e
    if (e instanceof Error && e.name === 'PasswordException')
      error(
        password
          ? 'Incorrect PDF password. Try again.'
          : 'This file is encrypted. Enter the PDF password.',
      )
    return error('Could not open the PDF. Check that the file is complete and is a PDF.')
  } finally {
    await task.destroy()
  }
}
