import { BadRequestException } from '@nestjs/common'
import { and, eq, sql } from 'drizzle-orm'
import type { Tx } from './imports'
import { banks, entries, pendingAlerts } from './schema'
import { bankNameFor } from './sms/banks'

// Caller holds the member lock. Only expand a partial mask when it can
// identify one account at the same bank, independent of SMS arrival order.
export async function resolveBank(tx: Tx, memberId: string, input: string, digits: string) {
  const name = bankNameFor(input)
  if (!name) throw new BadRequestException('Choose a bank from the list.')
  const accounts = await tx.select().from(banks).where(eq(banks.memberId, memberId))
  const sameBank = accounts.filter((b) => b.name === name)
  const matches = sameBank.filter((b) => b.suffix.endsWith(digits))
  const full = matches.filter((b) => b.suffix.length === 4)
  if (full.length > 1) return null
  let target = full[0] ?? matches.sort((a, b) => b.suffix.length - a.suffix.length)[0]
  const exact = accounts.find((b) => b.suffix === digits)
  if (!target && exact) {
    if (!['Bank', 'Unknown Bank'].includes(exact.name))
      throw new BadRequestException('These digits are already assigned to another bank.')
    ;[target] = await tx.update(banks).set({ name }).where(eq(banks.id, exact.id)).returning()
  }
  const canonical = target?.suffix ?? digits
  const shorter = sameBank.filter(
    (b) =>
      b.suffix.length < canonical.length &&
      canonical.endsWith(b.suffix) &&
      !sameBank.some(
        (other) =>
          other.suffix.length === 4 &&
          other.suffix !== canonical &&
          other.suffix.endsWith(b.suffix),
      ),
  )
  if (!target && shorter.length) {
    const partial = shorter[0]
    ;[target] = await tx
      .update(banks)
      .set({ suffix: canonical })
      .where(eq(banks.id, partial.id))
      .returning()
  }
  if (!target) {
    ;[target] = await tx.insert(banks).values({ memberId, name, suffix: canonical }).returning()
  }
  for (const old of shorter) {
    await tx
      .update(entries)
      .set({ account: canonical })
      .where(and(eq(entries.memberId, memberId), eq(entries.account, old.suffix)))
    await tx
      .update(pendingAlerts)
      .set({
        payment: sql`jsonb_set(${pendingAlerts.payment}, '{account}', to_jsonb(${canonical}::text))`,
      })
      .where(
        and(
          eq(pendingAlerts.memberId, memberId),
          sql`${pendingAlerts.payment}->>'account' = ${old.suffix}`,
        ),
      )
    if (old.id !== target.id) {
      if (old.balance != null && (!target.asOf || (old.asOf && old.asOf > target.asOf))) {
        ;[target] = await tx
          .update(banks)
          .set({ balance: old.balance, asOf: old.asOf })
          .where(eq(banks.id, target.id))
          .returning()
      }
      await tx.delete(banks).where(eq(banks.id, old.id))
    }
  }
  return target
}
