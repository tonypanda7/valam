// Adapter for the Valam SMS service's persistence calls. No separate database.
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '../accounts'
import { banks, entries, rules, pendingAlerts } from '../schema'
import { day, lock } from '../imports'
import { saveAlert } from './review'
import { resolveBank } from '../bank-accounts'
import { paymentKey } from '../reconcile'

export type Category = string
export type CategorySource = string
export type IdentifierType = 'UPI_MERCHANT' | 'UPI_PERSON' | 'REFERENCE' | 'MERCHANT_NAME'
type Key = { userId: string; identifier: string }
type Classification = NonNullable<typeof entries.$inferSelect.classification> & { category: string }
type SMS = {
  smsId: string
  reference: string | null
  userId: string
  bankName: string
  accountNumber: string
  balance: number | null
  source: 'SMS'
  amount: number
  type: string
  description: string
  payee: string
  dateTime: Date
  timeSource: string
  receivedAt: string
} & Classification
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
  transaction: {
    async create({ data: d }: { data: SMS }) {
      return db.transaction(async (tx) => {
        await lock(tx, d.userId)
        const bank =
          d.accountNumber === '0000'
            ? null
            : await resolveBank(tx, d.userId, d.bankName, d.accountNumber)
        if (bank && d.balance != null && (!bank.asOf || bank.asOf <= day(d.dateTime))) {
          await tx
            .update(banks)
            .set({ balance: d.balance, asOf: day(d.dateTime) })
            .where(eq(banks.id, bank.id))
        }
        const account = bank?.suffix ?? '0000'
        const paise = d.type === 'INCOME' ? d.amount : -d.amount
        // Missing bank time is not an identity. Only replay of the same
        // inbox item is safe to suppress in that case.
        const key = paymentKey({
          bank: bank?.name,
          account,
          paise,
          recordedAt: d.dateTime,
          timeSource: d.timeSource,
        })
        const sourceKey = key ? `sms:bank:${key}` : `sms:id:${d.smsId}`
        if (key) {
          // Also cover legacy SMS keys and account suffixes promoted after import.
          const [existing] = await tx
            .select({ id: entries.id })
            .from(entries)
            .where(
              and(
                eq(entries.memberId, d.userId),
                eq(entries.source, 'SMS'),
                eq(entries.account, account),
                eq(entries.timeSource, 'bank'),
                eq(entries.recordedAt, d.dateTime),
                eq(entries.paise, paise),
              ),
            )
            .limit(1)
          if (existing) return 'matched' as const
        }
        return saveAlert(
          tx,
          d.userId,
          d.smsId,
          {
            account,
            sourceKey,
            reference: d.reference,
            smsType: d.type,
            merchant: d.description,
            payee: d.payee,
            paise,
            recordedAt: d.dateTime.toISOString(),
            timeSource: d.timeSource,
            receivedAt: d.receivedAt,
          },
          undefined,
          d.bankName,
        )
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
          setWhere: c.source === 'MANUAL' ? undefined : ne(rules.origin, 'MANUAL'),
        })
    },
  },
}
