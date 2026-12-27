import prisma from './storage'
import { concurrentSarvamCall } from './sarvamService'
import { bankFromSender } from './banks'
import { payeeNames } from '../payee'
import { io } from './events'
import { classifyTransaction } from './classificationServices'
import { bankReference } from '../reconcile'
import { isBankAlert as isSMS } from './filter'
import { fields, postingTime } from './extract'
import { completeMerchant, enrichMerchants } from '../merchant-label'
import { and, eq } from 'drizzle-orm'
import { db } from '../accounts'
import { entries } from '../schema'
export { isSMS }
export { isBankSender } from './filter'
export interface RawSms {
  smsBody: string
  smsId: string
  sender: string
  timeStamp: number
}

export interface SmsSyncResult {
  success: number
  skipped: number
  failed: number
  pending: number
  errors: string[]
}

export const syncSmsForUser = async (userId: string, messages: RawSms[]) => {
  const result: SmsSyncResult = { success: 0, skipped: 0, pending: 0, failed: 0, errors: [] }

  if (messages.length === 0) return result
  console.log(`[SmsSync] ${messages.length} raw SMS received for user ${userId}`)

  const bankSms = messages.filter((m) => isSMS(m.sender, m.smsBody))
  const filteredSms = messages.length - bankSms.length
  result.skipped += filteredSms

  console.log(`[SmsSync] ${bankSms.length} bank SMS after filter (${filteredSms} noise filtered)`)

  if (bankSms.length === 0) return result

  const smsIds = bankSms.map((m) => m.smsId)

  const existingSms = await prisma.importedSms.findMany({
    where: { userId, smsId: { in: smsIds } },
    select: { smsId: true },
  })
  const dupSms = new Set(existingSms.map((m) => m.smsId))
  const newSms = bankSms.filter((m) => !dupSms.has(m.smsId))
  const dupSmsCount = bankSms.length - newSms.length
  result.skipped += dupSmsCount
  console.log(`[SmsSync] ${newSms.length} new SMS to parse (${dupSmsCount} already imported)`)

  if (newSms.length === 0) return result
  const previous = await db
    .select({ merchant: entries.merchant })
    .from(entries)
    .where(and(eq(entries.memberId, userId), eq(entries.source, 'SMS')))
  // Include the entire inbox selection so batching and arrival order do not
  // limit the name available to the classifier.
  const complete = completeMerchant([
    ...previous.map((r) => r.merchant),
    ...bankSms.map((m) => fields(m.smsBody).description),
  ])
  const classifications: Promise<void>[] = []

  try {
    const processed = await concurrentSarvamCall(
      newSms.map((m) => ({ id: m.smsId, body: m.smsBody, sender: m.sender })),
      async (parsed) => {
        const names = await payeeNames([...parsed.values()].map((r) => r?.description ?? ''))
        let index = 0
        for (const [smsId, transaction] of parsed) {
          const name = names[index++]
          const payee = name && complete(name)
          if (!transaction) {
            result.skipped++
            console.log(`[SmsSync] SMS ${smsId} not identified as a transaction`)
            continue
          }
          try {
            const sms = newSms.find((m) => m.smsId === smsId)!
            const deviceDate = new Date(sms.timeStamp)
            const { recordedAt: finalDate, timeSource } = postingTime(sms.smsBody, deviceDate)
            const bankName = bankFromSender(sms.sender)!
            const accountNumber = transaction.accountNumber?.replace(/\D/g, '').slice(-4) || '0000'
            const savedTransaction = await prisma.transaction.create({
              data: {
                userId,
                bankName,
                accountNumber,
                balance: transaction.balance,
                smsId,
                reference: bankReference(sms.smsBody),
                type: transaction.type,
                amount: transaction.amount,
                description: transaction.description,
                payee: payee ?? bankName,
                dateTime: finalDate,
                receivedAt: deviceDate.toISOString(),
                timeSource,
                category: 'UNIDENTIFIED',
                categorySource: 'AI',
                needsReview: true,
                source: 'SMS',
              },
            })
            if (savedTransaction === 'pending') {
              result.pending++
              continue
            }
            if (savedTransaction === 'matched') {
              result.skipped++
              continue
            }

            // A bank fallback is not a merchant to classify or remember.
            if (payee)
              classifications.push(
                classifyTransaction(
                  userId,
                  savedTransaction.id,
                  savedTransaction.description,
                ).catch(() => console.warn('[SmsSync] Classification failed')),
              )

            io.to(userId).emit('new_transaction', { transaction: savedTransaction })
            result.success++
          } catch (err: any) {
            if (err.code === 'P2002') {
              // transactionHash or smsId unique constraint — safe to skip
              result.skipped++
              console.log(`[SmsSync] Duplicate skipped (smsId: ${smsId})`)
              continue
            }
            result.failed++
            result.errors.push(`Failed (smsId: ${smsId})`)
            console.error('[SmsSync] Save failed')
          }
        }
      },
    )
    result.failed += newSms.filter((m) => !processed.has(m.smsId)).length
  } catch (err: any) {
    result.failed = messages.length - result.skipped - result.success - result.pending
    result.errors.push(`Sarvam batch failed: ${err.message}`)
    console.error(`[SmsSync] Sarvam call failed: ${err.message}`)
  }
  await Promise.all(classifications)
  if (result.success)
    await db.transaction((tx) =>
      enrichMerchants(
        tx,
        userId,
        'SMS',
        newSms.map((m) => fields(m.smsBody).description ?? ''),
      ),
    )
  io.to(userId).emit('sync_complete', {
    synced: result.success,
    skipped: result.skipped,
    failed: result.failed,
  })

  console.log(
    `[SmsSync] Done — success: ${result.success}, skipped: ${result.skipped}, failed: ${result.failed}`,
  )
  return result
}
