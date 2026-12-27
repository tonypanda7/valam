import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../accounts'
import { fail, lock, type Tx } from '../imports'
import { entries, pendingAlerts } from '../schema'
import { comparePayment } from '../reconcile'
import { bankNameFor } from './banks'
import { completeMerchant, foodMerchant } from '../merchant-label'

type Payment = typeof pendingAlerts.$inferSelect.payment
const statements = (memberId: string) =>
  and(eq(entries.memberId, memberId), eq(entries.source, 'Statement'), isNull(entries.smsId))

export async function reviews(memberId: string) {
  const pending = await db.select().from(pendingAlerts).where(eq(pendingAlerts.memberId, memberId))
  if (!pending.length) return []
  const rows = await db.select().from(entries).where(statements(memberId))
  return pending.map(({ id, payment }) => ({
    id,
    ...payment,
    merchant: payment.payee ?? payment.merchant,
    candidates: rows.filter((r) =>
      comparePayment(r, { ...payment, recordedAt: new Date(payment.recordedAt) }),
    ),
  }))
}

export async function resolveAlert(memberId: string, id: string, choice: string) {
  return db.transaction(async (tx) => {
    await lock(tx, memberId)
    const [alert] = await tx
      .delete(pendingAlerts)
      .where(and(eq(pendingAlerts.id, id), eq(pendingAlerts.memberId, memberId)))
      .returning()
    if (!alert) fail('This alert was already resolved.')
    return saveAlert(tx, memberId, alert.smsId, alert.payment, choice)
  })
}

// Both import directions hold the same member lock. A statement match keeps
// its evidence and manual category but survives removal of the statement.
export async function saveAlert(
  tx: Tx,
  memberId: string,
  smsId: string,
  payment: Payment,
  choice?: string,
) {
  const row = { ...payment, recordedAt: new Date(payment.recordedAt) }
  const candidates = await tx
    .select()
    .from(entries)
    .where(and(statements(memberId), eq(entries.paise, row.paise)))
  const possible = candidates.filter((e) => comparePayment(row, e))
  const strong = possible.filter((e) => comparePayment(row, e) === 'exact')
  const match = choice
    ? possible.find((e) => e.id === choice)
    : strong.length === 1
      ? strong[0]
      : undefined
  if (choice && choice !== 'new' && !match) fail('Statement changed. Refresh the matches.')
  if (match) {
    const full =
      match.payee && match.classification?.categorySource !== 'MANUAL'
        ? completeMerchant([row.payee])(match.payee)
        : match.payee
    await tx
      .update(entries)
      .set({
        source: 'SMS',
        sourceKey: row.sourceKey,
        smsId,
        smsType: row.smsType,
        ...(full && full !== match.payee
          ? {
              payee: full,
              ...(!match.note && match.paise < 0 && foodMerchant(full) ? { category: 'Food' } : {}),
            }
          : {}),
        ...(match.timeSource === 'bank' && row.timeSource !== 'bank'
          ? {}
          : { recordedAt: row.recordedAt, timeSource: row.timeSource }),
        receivedAt: row.receivedAt,
      })
      .where(eq(entries.id, match.id))
    return 'matched' as const
  }
  if (possible.length && !choice) {
    await tx.insert(pendingAlerts).values({ memberId, smsId, payment }).onConflictDoNothing()
    return 'pending' as const
  }
  const [saved] = await tx
    .insert(entries)
    .values({
      ...row,
      memberId,
      smsId,
      source: 'SMS',
      category: 'UNIDENTIFIED',
      classification: { categorySource: 'AI', needsReview: true },
    })
    .onConflictDoNothing()
    .returning({ id: entries.id, description: entries.merchant })
  if (!saved) throw Object.assign(Error('Already imported'), { code: 'P2002' })
  return {
    ...saved,
    description: row.payee && bankNameFor(row.payee) ? '' : (row.payee ?? saved.description),
  }
}
