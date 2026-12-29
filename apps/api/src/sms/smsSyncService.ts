import prisma from './storage'
import { concurrentSarvamCall } from './sarvamService'
import { bankFromSender } from './banks'
import { payeeNames } from '../payee'
import { prismBatch } from '../prism'
import { sarvam } from '../finance'
import { io } from './events'
import { classifyTransaction } from './classificationServices'
import { bankReference } from '../reconcile'
import { isBankAlert as isSMS } from './filter'
import { postingTime } from './extract'
import type { RawSms, SmsPayment } from './upload'
export { isSMS }
export { isBankSender } from './filter'
export type { RawSms }

export interface SmsSyncResult {
  success: number
  skipped: number
  failed: number
  pending: number
  errors: string[]
}

export const syncSmsForUser = async (
  userId: string,
  messages: (RawSms | SmsPayment)[],
  allowAI = false,
) => {
  const result: SmsSyncResult = { success: 0, skipped: 0, pending: 0, failed: 0, errors: [] }

  if (messages.length === 0) return result
  const bankSms = messages.filter((m) =>
    'smsBody' in m ? isSMS(m.sender, m.smsBody) : bankFromSender(m.sender),
  )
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
  const classifications: Promise<void>[] = []
  const classify = prismBatch(allowAI, sarvam)

  try {
    const processed = await concurrentSarvamCall(
      newSms.map((m) =>
        'smsBody' in m
          ? { id: m.smsId, body: m.smsBody, sender: m.sender }
          : {
              id: m.smsId,
              transaction: {
                type: m.type,
                amount: m.amount,
                accountNumber: m.accountNumber,
                balance: m.balance,
                description: m.description ?? (m.type === 'INCOME' ? 'Credit' : 'Debit'),
                dateTime: null,
                bankName: null,
              },
            },
      ),
      async (parsed) => {
        const names = await payeeNames([...parsed.values()].map((r) => r?.description ?? ''), allowAI)
        let index = 0
        for (const [smsId, transaction] of parsed) {
          const payee = names[index++]
          if (!transaction) {
            result.skipped++
            continue
          }
          try {
            const sms = newSms.find((m) => m.smsId === smsId)!
            const deviceDate = new Date(sms.timeStamp)
            const { recordedAt: finalDate, timeSource } = postingTime(
              'smsBody' in sms ? sms.smsBody : sms,
              deviceDate,
            )
            const bankName = bankFromSender(sms.sender)!
            const accountNumber = transaction.accountNumber?.replace(/\D/g, '').slice(-4) || '0000'
            const savedTransaction = await prisma.transaction.create({
              data: {
                userId,
                bankName,
                accountNumber,
                balance: transaction.balance,
                smsId,
                reference: 'smsBody' in sms ? bankReference(sms.smsBody) : sms.reference,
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
            if (payee && transaction.type === 'EXPENSE') {
              classifications.push(
                classifyTransaction(
                  userId,
                  savedTransaction.id,
                  savedTransaction.description,
                  'smsBody' in sms ? sms.smsBody : sms.merchantPayment ? 'UPI/P2M/' : '',
                  classify,
                ).catch(() => console.warn('[SmsSync] Classification failed')),
              )
              if (classifications.length >= 4) await Promise.all(classifications.splice(0))
            }

            io.to(userId).emit('new_transaction', { transaction: savedTransaction })
            result.success++
          } catch (err: any) {
            if (err.code === 'P2002') {
              // Payment key or SMS ID was already imported.
              result.skipped++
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
    console.error('[SmsSync] Sarvam call failed')
  }
  await Promise.all(classifications)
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
