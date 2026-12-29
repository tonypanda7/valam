import { counterparty } from './counterparty'
import { BadRequestException, Body, Controller, Headers, Post } from '@nestjs/common'
import { and, eq, sql, desc, inArray } from 'drizzle-orm'
import { createCipheriv, randomBytes, createDecipheriv } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parse } from 'csv-parse/sync'
import { z } from 'zod'
import { current, db } from './accounts'
import { entries, batches, evidence, rules, banks, members } from './schema'
import { pdf, finish, statementIdentity, type StatementIdentity } from './statement-pdf'
import { bankNameFor } from './sms/banks'
import { comparePayment, paymentKey } from './reconcile'
import { resolveBank } from './bank-accounts'
import { noteCategory, statementDetails } from './statement-details'
import { dictionaryCategory, merchantCategory } from './merchant-category'
import { extractIdentifier } from './sms/classificationServices'
import { prismBatch, labelStatement } from './prism'
import { sarvam } from './finance'

export function day(d = new Date()) {
  return new Date(+d + 19800000).toISOString().slice(0, 10)
}
export function fail(message: string): never {
  throw new BadRequestException(message)
}
function key() {
  let secret = process.env.IMPORT_KEY
  if (!secret && process.env.NODE_ENV !== 'production') {
    if (!existsSync('.local/import-key'))
      writeFileSync('.local/import-key', randomBytes(32).toString('hex'), {
        mode: 0o600,
        flag: 'wx',
      })
    secret = readFileSync('.local/import-key', 'utf8')
  }
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) fail('Configure IMPORT_KEY on the server.')
  return Buffer.from(secret, 'hex')
}
function seal(data: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(), iv)
  return Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  )
}
type Records = (Awaited<ReturnType<typeof normalize>>[number] & {
  classification?: NonNullable<typeof entries.$inferSelect.classification>
})[]
function categoryHistory(row: Records[number], categories: (typeof rules.$inferSelect)[]) {
  const identifier = extractIdentifier(row.payee)
  const names = new Set([
    row.merchant.toLowerCase(),
    row.payee.toLowerCase(),
    counterparty(row.narration ?? row.merchant).toLowerCase(),
    counterparty(row.merchant).toLowerCase(),
  ])
  const matches = categories.filter(
    (c) =>
      (row.paise < 0 && identifier && c.merchant === identifier) ||
      names.has(c.merchant.toLowerCase()),
  )
  return matches.find((c) => c.origin === 'MANUAL') ?? matches.find((c) => c.origin !== 'RULE')
}
function unseal<T = Records>(data: string): T {
  const payload = Buffer.from(data, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', key(), payload.subarray(0, 12))
  cipher.setAuthTag(payload.subarray(-16))
  return JSON.parse(
    Buffer.concat([cipher.update(payload.subarray(12, -16)), cipher.final()]).toString(),
  )
}
const request = z
  .object({
    kind: z.enum(['CSV', 'PDF']),
    account: z
      .string()
      .regex(/^\d{4}$/)
      .default(''),
    data: z.string().min(1).max(7000000).default(''),
    password: z.string().max(100).optional(),
    preview: z.string().max(2000000).optional(),
    local: z.boolean().optional(),
    confirm: z.boolean().default(false),
    automatic: z.boolean().default(false),
    choices: z.record(z.string(), z.union([z.uuid(), z.literal('new')])).default({}),
  })
  .refine((v) => v.data || v.preview)
function csvStatement(data: string, identity: StatementIdentity) {
  let lines: string[][]
  try {
    lines = parse(data, { trim: true, bom: true, skip_empty_lines: true, relax_column_count: true })
  } catch {
    fail('Malformed CSV.')
  }
  const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
  const start = lines.findIndex(
    (line) =>
      line.some((c) => /^(transaction|post|txn|tran)?date(andtime|time)?$/.test(key(c))) &&
      line.some((c) =>
        /^(description|narration|particulars|transactionremarks|(?:transaction)?details)$/.test(
          key(c),
        ),
      ),
  )
  if (start < 0) fail('Check CSV headers.')
  const columns = lines[start].map(key)
  const rows = lines.slice(start + 1)
  if (rows.some((row) => row.length !== columns.length)) fail('Malformed CSV row.')
  // Only statement metadata and explicit account columns can identify the
  // owner. Descriptions often contain a different bank or beneficiary.
  const heading = lines.slice(0, start).map((line) => line.join(' '))
  for (const [i, col] of columns.entries()) {
    const label = /^(account|acct|ac|acc)(no|number|num)?$/.test(col)
      ? 'Account'
      : /^(bank|bankname)$/.test(col)
        ? 'Bank'
        : /^(ifsc|ifsccode)$/.test(col)
          ? 'IFSC'
          : ''
    if (label)
      for (const value of new Set(rows.map((row) => row[i]).filter(Boolean)))
        heading.push(`${label}: ${value}`)
  }
  Object.assign(identity, statementIdentity(heading.join('\n')))
  const index = (pattern: RegExp) => columns.findIndex((col) => pattern.test(col))
  const date = index(/^(transaction|post|txn|tran)?date(andtime|time)?$/)
  const time = index(/^(txn|transaction)?time$/)
  const description = index(
    /^(description|narration|particulars|transactionremarks|(?:transaction)?details)$/,
  )
  const ref = index(
    /^(reference|referenceno|ref|refno|utr|transactionid|chequenumber|chequenoreferenceno|chqrefno|chqno)$/,
  )
  const debit = index(/^(debits?|withdrawals?)(amt|amount)?(inr)?$/)
  const credit = index(/^(credits?|deposits?)(amt|amount)?(inr)?$/)
  const balance = index(/^(running|closing)?balance(inr)?$/)
  const amount = index(/^(withdrawaldrdepositcr|amount|amountinr)$/)
  const direction = index(/^(drcr|type|debitcredit)$/)
  if (amount < 0 && (debit < 0 || credit < 0)) fail('Check CSV headers.')
  return finish(
    rows.map((row) => ({
      date: [row[date], row[time]].filter(Boolean).join(' '),
      merchant: row[description],
      reference: row[ref],
      debit: row[debit],
      credit: row[credit],
      balance: row[balance],
      amount: row[amount],
      direction: row[direction],
    })),
  )
}
function cents(value: string) {
  const clean = value.replace(/,/g, '')
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(clean)) fail('Invalid statement amount.')
  return Math.round(Number(clean) * 100)
}
function date(value: string) {
  return z.iso.date().parse(value.replace(/^(\d\d)[/-](\d\d)[/-](\d{4})$/, '$3-$2-$1'))
}
export async function normalize(
  { kind, account, data, password }: z.infer<typeof request>,
  extracted?: string[][],
) {
  const rows = extracted ?? (kind === 'PDF' ? await pdf(data, password) : csvStatement(data, {}))
  if (!rows.length || rows.length > 500) fail('Import 1–500 records at a time.')
  let previous: number | undefined,
    last = ''
  const seen = new Set<string>()
  return rows.map(([d, name, ref, dr, cr, b]) => {
    const [printedDate, clock] = d.split('T')
    const when = date(printedDate),
      reference = z.string().trim().min(1).max(120).parse(ref).toUpperCase()
    const merchant = z.string().trim().min(1).max(2000).parse(name)
    const { note, time, party } = statementDetails(merchant, when)
    const recordedAt = new Date(`${when}T${clock ?? time ?? '12:00:00'}+05:30`)
    const sourceKey =
      account + ':' + reference + (clock || time ? ':' + recordedAt.toISOString() : '')
    const debit = cents(dr || '0'),
      credit = cents(cr || '0'),
      paise = credit - debit
    const balance = b === undefined ? undefined : cents(b)
    if (
      seen.has(sourceKey) ||
      debit < 0 ||
      credit < 0 ||
      Math.abs(paise) > 999999999 ||
      !!debit === !!credit ||
      when < last ||
      (previous !== undefined && previous + paise !== balance)
    )
      fail('Check duplicate references, chronological order, amounts and running balances.')
    previous = balance
    last = when
    seen.add(sourceKey)
    const category =
      noteCategory(note) ?? (paise > 0 ? 'Income' : (merchantCategory(party, merchant) ?? 'Other'))
    return {
      sourceKey,
      account,
      reference,
      merchant,
      payee: party,
      note,
      narration: undefined as string | undefined,
      paise,
      category,
      balance,
      timeSource: clock || time ? 'bank' : 'date',
      recordedAt,
      source: 'Statement',
    }
  })
}
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export async function lock(tx: Tx, id: string) {
  await tx.select({ id: members.id }).from(members).where(eq(members.id, id)).for('update')
}
@Controller('imports')
export class Imports {
  @Post('account')
  async bank(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { id: memberId } = await current(auth)
    const { suffix, name } = z
      .object({ suffix: z.string().regex(/^\d{4}$/), name: z.string().trim().min(1).max(60) })
      .parse(body)
    await db.transaction(async (tx) => {
      await lock(tx, memberId)
      await resolveBank(tx, memberId, name, suffix)
    })
    return { ok: true }
  }
  @Post('remove')
  async remove(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { id: memberId } = await current(auth)
    const { id } = z.object({ id: z.uuid() }).parse(body)
    return db.transaction(async (tx) => {
      await lock(tx, memberId)
      const [batch] = await tx
        .delete(batches)
        .where(and(eq(batches.id, id), eq(batches.memberId, memberId)))
        .returning()
      if (!batch) fail('Import unavailable.')
      const account = batch.account
      const bankRows = await tx
        .select()
        .from(entries)
        .where(and(eq(entries.memberId, memberId), eq(entries.account, account)))
      const remaining = await tx
        .select()
        .from(batches)
        .where(and(eq(batches.memberId, memberId), eq(batches.account, account)))
        .orderBy(desc(batches.last), desc(batches.createdAt))
      const sources = await tx.select().from(evidence).where(eq(evidence.memberId, memberId))
      const keep = new Map(sources.map((s) => [s.entryId, s]))
      const orphaned = bankRows
        .filter((e) => e.source === 'Statement' && !keep.has(e.id))
        .map((e) => e.id)
      if (orphaned.length)
        await tx
          .delete(entries)
          .where(and(eq(entries.memberId, memberId), inArray(entries.id, orphaned)))
      for (const row of bankRows) {
        const source = keep.get(row.id)
        if (
          row.smsId ||
          !source ||
          sources.some(
            (s) =>
              s.entryId === row.id &&
              s.fingerprint === row.sourceKey &&
              row.source === (s.kind === 'SMS' ? 'SMS' : 'Statement'),
          )
        )
          continue
        const original = unseal(remaining.find((b) => b.id === source.batchId)!.encrypted).find(
          (r) => r.sourceKey === source.fingerprint,
        )!
        await tx
          .update(entries)
          .set({
            reference: original.reference,
            sourceKey: original.sourceKey,
            source: original.source,
            recordedAt: new Date(original.recordedAt),
            merchant: original.merchant,
          })
          .where(eq(entries.id, row.id))
      }
      let balance: number | null = null,
        asOf: string | null = null
      for (const b of remaining) {
        const ending = unseal(b.encrypted).at(-1)?.balance
        if (ending !== undefined) {
          balance = ending
          asOf = b.last
          break
        }
      }
      await tx
        .update(banks)
        .set({ balance, asOf })
        .where(and(eq(banks.memberId, memberId), eq(banks.suffix, account)))
      return { removed: orphaned.length }
    })
  }
  @Post()
  async upload(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { id: memberId, settings } = await current(auth),
      input = request.parse(body)
    const { kind, choices, automatic } = input
    const confirm = input.confirm || automatic
    const identity: StatementIdentity = {}
    let records: Records
    let engine: string | undefined
    let scanned = false
    let preview: string | undefined
    if (input.preview) {
      if (!confirm) fail('Invalid preview.')
      try {
        const saved = unseal<{
          kind: string
          memberId: string
          account: string
          bank?: string
          expires: number
          records: Records
        }>(input.preview)
        if (
          saved.memberId !== memberId ||
          (input.account && saved.account !== input.account) ||
          saved.kind !== kind ||
          saved.expires < Date.now()
        )
          fail('Expired preview.')
        input.account = saved.account
        identity.bank = saved.bank
        records = saved.records.map((r) => ({ ...r, recordedAt: new Date(r.recordedAt) }))
      } catch {
        fail('Invalid or expired preview. Choose the PDF again.')
      }
    } else if (kind === 'PDF') {
      const allowAI = settings.documents && !input.local
      if (confirm && allowAI && !automatic) fail('Review the Sarvam preview before confirming.')
      const { readStatement } = await import('./statement-ai.js')
      const result = allowAI
        ? await readStatement(input.data, input.password, identity)
        : { rows: await pdf(input.data, input.password, identity), usedAI: false }
      if (identity.account && input.account && input.account !== identity.account)
        fail('The PDF account differs from the selected account.')
      input.account = identity.account ?? input.account
      if (!input.account)
        fail('No account number found. Choose a statement with the account heading.')
      records = await normalize(input, result.rows)
      engine = 'Local PDF extraction'
      scanned = result.usedAI
    } else {
      const rows = csvStatement(input.data, identity)
      if (identity.account && input.account && input.account !== identity.account)
        fail('The CSV account differs from the selected account.')
      input.account = identity.account ?? input.account
      if (!input.account) fail('No account number found in the statement.')
      records = await normalize(input, rows)
    }
    if (automatic && (!identity.account || !identity.bank))
      fail('Could not identify the bank and account. Use a statement that includes both.')
    const account = input.account
    if (!input.preview) {
      const [bank] = await db
        .select()
        .from(banks)
        .where(and(eq(banks.memberId, memberId), eq(banks.suffix, account)))
      const allowAI = settings.documents && !input.local
      // Use only the counterparty printed on this row, even when abbreviated.
      const unresolved = records.filter((r) => r.paise < 0 && r.category === 'Other')
      for (const row of records)
        if (!row.payee) row.payee = identity.bank ?? bank?.name ?? `Bank ••${account}`
      if (scanned) engine = 'Sarvam Document AI fallback'
      const suggest = settings.ai && !input.local
      if (suggest && unresolved.length) {
        // Resolve outside the transaction; recheck mappings under the member lock below.
        const categories = await db.select().from(rules).where(eq(rules.memberId, memberId))
        const labelled = await labelStatement(unresolved, prismBatch(suggest, sarvam), (row) =>
          Boolean(categoryHistory(row, categories)),
        )
        if (labelled)
          engine = `${engine ?? 'CSV'} · Sarvam Prism categorized ${labelled}/${records.length}`
      }
      if (!confirm && (allowAI || suggest || kind === 'PDF'))
        preview = seal(
          JSON.stringify({
            memberId,
            account,
            bank: identity.bank,
            kind,
            expires: Date.now() + 3600000,
            records,
          }),
        )
    }
    return db.transaction(async (tx) => {
      await lock(tx, memberId)
      const resolved =
        confirm && identity.bank
          ? await resolveBank(tx, memberId, identity.bank, account)
          : (
              await tx
                .select()
                .from(banks)
                .where(and(eq(banks.memberId, memberId), eq(banks.suffix, account)))
            )[0]
      const bank = resolved ? bankNameFor(resolved.name) : undefined
      const compare = (row: Records[number], entry: typeof entries.$inferSelect) =>
        comparePayment({ ...row, bank: identity.bank }, { ...entry, bank })
      const old = await tx
        .select()
        .from(entries)
        .where(
          and(
            eq(entries.memberId, memberId),
            sql`(${entries.account}=${account} or (${entries.source}='SMS' and (${entries.account}='0000' or right(${account}, length(${entries.account}))=${entries.account})) or (${entries.account} is null and ${entries.source}='Statement' and ${entries.sourceKey} like ${account + ':%'}))`,
          ),
        )
      const sources = await tx.select().from(evidence).where(eq(evidence.memberId, memberId))
      const categories = await tx.select().from(rules).where(eq(rules.memberId, memberId))
      const byId = new Map(old.map((e) => [e.id, e]))
      const byKey = new Map(old.map((e) => [e.sourceKey, e]))
      const sameKind = new Set<string>()
      for (const s of sources) {
        const entry = byId.get(s.entryId)
        if (!entry) continue
        byKey.set(s.fingerprint, entry)
        if (s.kind !== 'SMS') sameKind.add(entry.id)
      }
      const used = new Set<string>()
      const alerts = old.filter((e) => e.source === 'SMS' && !sameKind.has(e.id))
      // Index once instead of scanning the entire SMS history per statement row.
      // A key occurring more than once on either side is ambiguous.
      const byTime = new Map<string, string | null>()
      for (const entry of old) {
        if (entry.source !== 'SMS' && entry.source !== 'Statement') continue
        const key = paymentKey({ ...entry, bank })
        if (key) byTime.set(key, byTime.has(key) ? null : entry.id)
      }
      const exactMatches = new Map<string, string>()
      const counts = new Map<string, number>()
      for (const row of records) {
        const key = paymentKey({ ...row, bank: identity.bank })
        const id = byKey.get(row.sourceKey)?.id ?? (key && byTime.get(key))
        if (!id) continue
        exactMatches.set(row.sourceKey, id)
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
      const reserved = new Set([...exactMatches.values()].filter((id) => counts.get(id) === 1))
      const remembered = new Map<string, string>()
      const rows = records.map((row) => {
        const identifier = extractIdentifier(row.payee)
        const mapped = row.paise < 0 ? dictionaryCategory(row.payee, row.merchant) : undefined
        const history = categoryHistory(row, categories)
        if (mapped && identifier && history?.origin !== 'MANUAL')
          remembered.set(identifier, mapped === 'Bills' ? 'UTILITIES' : mapped.toUpperCase())
        const localCategory =
          noteCategory(row.note) ??
          (history?.origin === 'MANUAL' ? history.category : undefined) ??
          (row.paise < 0 ? merchantCategory(row.payee, row.merchant) : undefined) ??
          (row.paise < 0 ? history?.category : undefined)
        if (localCategory) {
          row.category = localCategory
          delete row.classification
        }
        const exact = byKey.get(row.sourceKey)
        if (
          exact &&
          (exact.paise !== row.paise ||
            Math.abs(+exact.recordedAt - +row.recordedAt) > (exact.smsId ? 8 : 1) * 86400000)
        )
          fail('Reference conflict: ' + row.reference)
        const auto = exactMatches.get(row.sourceKey)
        const confirmed = exact ?? (auto && reserved.has(auto) ? byId.get(auto) : undefined)
        // Direct imports link proven matches only. A similar amount alone
        // must never silently merge two distinct payments.
        const candidates =
          confirmed || automatic
            ? []
            : alerts
                .filter((e) => !reserved.has(e.id) && compare(row, e))
                .sort(
                  (a, b) =>
                    Math.abs(+a.recordedAt - +row.recordedAt) -
                    Math.abs(+b.recordedAt - +row.recordedAt),
                )
        const choice = choices[row.reference]
        const match = confirmed ?? candidates.find((e) => e.id === choice)
        if (confirm && choice && choice !== 'new' && !match) fail('Matches changed. Preview again.')
        if (confirm && candidates.length && !match && choice !== 'new')
          fail('Review possible matches before confirming.')
        if (match && used.has(match.id)) fail('Cannot match two rows to one payment.')
        if (match) used.add(match.id)
        return { ...row, match: match?.id, candidates }
      })
      if (!confirm)
        return {
          account,
          bank: identity.bank,
          rows: rows.map((r) => ({
            ...r,
            merchant: r.payee ?? r.merchant,
            narration: r.merchant,
            candidates: r.candidates.map((c) => ({ ...c, merchant: c.payee ?? c.merchant })),
          })),
          engine,
          preview,
        }
      if (remembered.size)
        await tx
          .insert(rules)
          .values(
            [...remembered].map(([merchant, category]) => ({
              memberId,
              merchant,
              category,
              origin: 'RULE',
            })),
          )
          .onConflictDoUpdate({
            target: [rules.memberId, rules.merchant],
            set: { category: sql`excluded.category`, origin: 'RULE' },
            setWhere: sql`${rules.origin} <> 'MANUAL'`,
          })
      const last = day(records.at(-1)!.recordedAt),
        balance = records.at(-1)!.balance
      const added = rows.length - used.size
      const [batch] = await tx
        .insert(batches)
        .values({
          memberId,
          account,
          kind,
          encrypted: seal(JSON.stringify(records)),
          first: day(records[0].recordedAt),
          last,
          count: rows.length,
          matched: used.size,
          added,
          checked: balance !== undefined && rows.length > 1,
          confirmedAt: new Date(),
        })
        .returning({ id: batches.id })
      const fresh = rows
        .filter((r) => !r.match)
        .map(({ match, candidates, balance, narration, ...row }) => ({ ...row, memberId }))
      const inserted = fresh.length
        ? await tx
            .insert(entries)
            .values(fresh)
            .returning({ key: entries.sourceKey, id: entries.id })
        : []
      const created = new Map(inserted.map((r) => [r.key, r.id]))
      for (const row of rows) {
        const entryId = row.match
        if (entryId) {
          const prior = byId.get(entryId)!
          const patch: Partial<typeof entries.$inferInsert> = {}
          if ((prior.account?.length ?? 0) < 4 || prior.account === '0000')
            Object.assign(patch, { account, reference: row.reference })
          if (prior.source === 'SMS' && !sameKind.has(entryId)) {
            if (
              row.paise < 0 &&
              !prior.note &&
              prior.classification?.categorySource !== 'MANUAL' &&
              (merchantCategory(row.payee, row.merchant) ||
                (row.classification && (row.note || prior.classification?.needsReview)))
            ) {
              patch.category = row.category
              patch.classification = row.classification ?? { categorySource: 'STATEMENT', needsReview: false }
            }
            if (
              prior.classification?.categorySource !== 'MANUAL' &&
              statementDetails(row.merchant, day(row.recordedAt)).party
            )
              patch.payee = row.payee
            if (!prior.note && row.note) {
              patch.note = row.note
              if (noteCategory(row.note) && prior.classification?.categorySource !== 'MANUAL') {
                patch.category = row.category
                patch.classification = { categorySource: 'STATEMENT', needsReview: false }
              }
            }
            if (
              row.timeSource === 'bank' &&
              prior.timeSource !== 'bank' &&
              day(prior.recordedAt) === day(row.recordedAt)
            )
              Object.assign(patch, { recordedAt: row.recordedAt, timeSource: 'bank' })
          }
          if (Object.keys(patch).length)
            await tx.update(entries).set(patch).where(eq(entries.id, entryId))
        }
      }
      await tx.insert(evidence).values(
        rows.map((row) => ({
          memberId,
          batchId: batch.id,
          entryId: row.match ?? created.get(row.sourceKey)!,
          kind,
          fingerprint: row.sourceKey,
        })),
      )
      if (balance !== undefined)
        await tx
          .insert(banks)
          .values({ memberId, suffix: account, name: 'Bank', balance, asOf: last })
          .onConflictDoUpdate({
            target: [banks.memberId, banks.suffix],
            set: { balance, asOf: last },
            setWhere: sql`${banks.asOf} is null or ${banks.asOf} <= ${last}`,
          })
      else
        await tx
          .insert(banks)
          .values({ memberId, suffix: account, name: 'Bank' })
          .onConflictDoNothing()
      return { added, existing: used.size }
    })
  }
}
