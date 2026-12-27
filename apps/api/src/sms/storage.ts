// Adapter for the Valam SMS service's persistence calls. No separate database.
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../accounts'
import { banks, entries, rules, pendingAlerts } from '../schema'
import { day, lock } from '../imports'
import { saveAlert } from './review'

export type Category = string
export type CategorySource = string
export type IdentifierType = 'UPI_MERCHANT' | 'UPI_PERSON' | 'REFERENCE' | 'MERCHANT_NAME'
type Key = { userId: string; identifier: string }
type Classification = NonNullable<typeof entries.$inferSelect.classification> & { category: string }
type SMS = {
  smsId: string
  reference: string | null
  userId: string
  bankAccountId?: string
  source: 'SMS'
  amount: number
  type: string
  description: string
  dateTime: Date
  timeSource: string
  receivedAt: string
  transactionHash: string
} & Classification
const suffix = (n: string) => n.slice(-4)
const account = (b: typeof banks.$inferSelect) => ({
  ...b,
  accountNumber: b.suffix,
})
const history = (k: Key) => and(eq(rules.memberId, k.userId), eq(rules.merchant, k.identifier))
function fields({ category, ...classification }: Classification) {
  return { category, classification }
}

export default {
  importedSms: {
    findMany({
      where,
    }: {
      where: { userId: string; smsId: { in: string[] } }
      select: { smsId: true }
    }) {
      return db
        .select({ smsId: entries.smsId })
        .from(entries)
        .where(and(eq(entries.memberId, where.userId), inArray(entries.smsId, where.smsId.in)))
        .unionAll(
          db
            .select({ smsId: pendingAlerts.smsId })
            .from(pendingAlerts)
            .where(
              and(
                eq(pendingAlerts.memberId, where.userId),
                inArray(pendingAlerts.smsId, where.smsId.in),
              ),
            ),
        )
    },
  },
  bankAccount: {
    async findFirst({
      where,
    }: {
      where: { userId: string; bankName: string; accountNumber?: string }
    }) {
      const digits = where.accountNumber && suffix(where.accountNumber)
      const rows = await db
        .select()
        .from(banks)
        .where(
          and(
            eq(banks.memberId, where.userId),
            eq(banks.name, where.bankName),
            digits ? sql`right(${banks.suffix}, ${digits.length}) = ${digits}` : undefined,
          ),
        )
      // A partial mask may identify an existing account, but is never
      // zero-padded and must not choose between two possible full numbers.
      const full = rows.filter(b => b.suffix.length === 4)
      const row = full.length === 1 ? full[0] : rows.find(b => b.suffix === digits)
      return row ? account(row) : null
    },
    async create({
      data,
    }: {
      data: {
        userId: string
        bankName: string
        accountNumber: string
        accountType: string
        balance: number
      }
    }) {
      const [row] = await db
        .insert(banks)
        .values({
          memberId: data.userId,
          name: data.bankName,
          suffix: suffix(data.accountNumber),
          balance: data.balance,
          asOf: day(),
        })
        .onConflictDoUpdate({
          target: [banks.memberId, banks.suffix],
          set: { name: data.bankName },
          setWhere: sql`${banks.name} in ('Bank', 'Unknown Bank') or ${banks.name} = ${data.bankName}`,
        })
        .returning()
      if (!row) throw Error('Account suffix belongs to another bank')
      return account(row)
    },
    async update({
      where,
      data,
    }: {
      where: { id: string }
      data: { balance?: number; lastSyncedAt: Date; accountNumber?: string }
    }) {
      // A timestamp-only sync has no corresponding bank fields in Valam.
      if (data.balance == null && !data.accountNumber) {
        const [row] = await db.select().from(banks).where(eq(banks.id, where.id))
        return account(row)
      }
      const [row] = await db
        .update(banks)
        .set({
          balance: data.balance,
          asOf: data.balance != null ? day(data.lastSyncedAt) : undefined,
          suffix: data.accountNumber ? suffix(data.accountNumber) : undefined,
        })
        .where(eq(banks.id, where.id))
        .returning()
      return account(row)
    },
  },
  transaction: {
    async create({ data: d }: { data: SMS }) {
      const [bank] = d.bankAccountId ? await db
        .select()
        .from(banks)
        .where(and(eq(banks.id, d.bankAccountId), eq(banks.memberId, d.userId)))
        : []
      if (d.bankAccountId && !bank) throw Error('Account unavailable')
      return db.transaction(async (tx) => {
        await lock(tx, d.userId)
        return saveAlert(tx, d.userId, d.smsId, {
          account: bank?.suffix ?? '0000',
          sourceKey: 'sms:' + d.transactionHash + (d.reference ? ':' + d.reference : ''),
          reference: d.reference,
          smsType: d.type,
          merchant: d.description,
          paise: d.type === 'INCOME' ? d.amount : -d.amount,
          recordedAt: d.dateTime.toISOString(),
          timeSource: d.timeSource,
          receivedAt: d.receivedAt,
        })
      })
    },
    async findFirst({ where }: { where: { id: string } }) {
      const [row] = await db
        .select({ description: entries.merchant })
        .from(entries)
        .where(eq(entries.id, where.id))
      return row
    },
    async update({ where, data }: { where: { id: string }; data: Classification }) {
      await db
        .update(entries)
        .set(fields(data))
        .where(
          and(
            eq(entries.id, where.id),
            data.categorySource === 'MANUAL'
              ? undefined
              : sql`coalesce(${entries.classification}->>'categorySource','') <> 'MANUAL'`,
          ),
        )
    },
    async updateMany({
      where,
      data,
    }: {
      where: {
        userId: string
        id: { not: string }
        description: { contains: string; mode: string }
      }
      data: Classification
    }) {
      const rows = await db
        .update(entries)
        .set(fields(data))
        .where(
          and(
            eq(entries.memberId, where.userId),
            ne(entries.id, where.id.not),
            sql`strpos(lower(${entries.merchant}),lower(${where.description.contains})) > 0`,
          ),
        )
        .returning({ id: entries.id })
      return { count: rows.length }
    },
  },
  userCategoryHistory: {
    async findFirst({ where }: { where: Key }) {
      const [row] = await db.select().from(rules).where(history(where))
      return row ? { id: where, category: row.category, source: row.origin } : null
    },
    async update({ where }: { where: { id: Key }; data: { useCount: { increment: number } } }) {
      await db
        .update(rules)
        .set({ useCount: sql`${rules.useCount}+1` })
        .where(history(where.id))
    },
    async upsert({
      create: c,
    }: {
      where: { userId_identifier: Key }
      create: Key & {
        category: string
        source: string
        identifierType: IdentifierType
        useCount: number
      }
      update: unknown
    }) {
      await db
        .insert(rules)
        .values({
          memberId: c.userId,
          merchant: c.identifier,
          category: c.category,
          origin: c.source,
        })
        .onConflictDoUpdate({
          target: [rules.memberId, rules.merchant],
          set: { category: c.category, origin: c.source, useCount: sql`${rules.useCount}+1` },
          setWhere: c.source === 'AI' ? ne(rules.origin, 'MANUAL') : undefined,
        })
    },
  },
}
