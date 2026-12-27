import prisma from './storage'
import { concurrentSarvamCall } from './sarvamService'
import { createTransactionHash } from './transactionHashService'
import { io } from './events'
import { classifyTransaction } from './classificationServices'
import { bankReference } from '../reconcile'
import { isBankAlert as isSMS } from './filter'
import { postingTime } from './extract'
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

// Common DLT sender-ID codes -> full bank name. Sender IDs look like "AD-HDFCBK" or "VM-ICICIB":
// a 2-letter carrier prefix, a dash, then a bank code (sometimes with a trailing "-S"/"-T").
const SENDER_BANK_MAP: Record<string, string> = {
  AXISBK: 'Axis Bank',
  AXIS: 'Axis Bank',
  CANBNK: 'Canara Bank',
  CANARA: 'Canara Bank',
  Canara: 'Canara Bank',
  'CANARA BANK': 'Canara Bank',
  INDBNK: 'Indian Bank',
  HDFCBK: 'HDFC Bank',
  HDFC: 'HDFC Bank',
  ICICIB: 'ICICI Bank',
  ICICI: 'ICICI Bank',
  SBIN: 'State Bank of India',
  SBI: 'State Bank of India',
  SBIBNK: 'State Bank of India',
  SBIINB: 'State Bank of India',
  KOTAK: 'Kotak Mahindra Bank',
  KOTAKB: 'Kotak Mahindra Bank',
  PAYTM: 'Paytm Payments Bank',
}

// ── Normalization helpers ──────────────────────────────────────────────────
// Canonical bank name map — all known variations → single canonical form
const CANONICAL_BANK_NAMES: Record<string, string> = {
  'canara bank': 'Canara Bank',
  'axis bank': 'Axis Bank',
  'indian bank': 'Indian Bank',
  'hdfc bank': 'HDFC Bank',
  hdfc: 'HDFC Bank',
  'icici bank': 'ICICI Bank',
  icici: 'ICICI Bank',
  sbi: 'State Bank of India',
  'state bank of india': 'State Bank of India',
}
/** Normalize bankName to a canonical form. Case-insensitive, trimmed. */
const normalizeBankName = (raw: string): string => {
  const lower = raw.trim().toLowerCase()
  return CANONICAL_BANK_NAMES[lower] ?? raw.trim()
}
export const extractBankFromSender = (sender: string): string => {
  const core = sender
    .replace(/^[A-Z]{2}-/i, '')
    .replace(/-[A-Z]$/i, '')
    .toUpperCase()
  return SENDER_BANK_MAP[core] ?? 'Unknown Bank'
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
  const classifications: Promise<void>[] = []

  try {
    const processed = await concurrentSarvamCall(
      newSms.map((m) => ({ id: m.smsId, body: m.smsBody, sender: m.sender })),
      async (parsed) => {
        for (const [smsId, transaction] of parsed) {
          if (!transaction) {
            result.skipped++
            console.log(`[SmsSync] SMS ${smsId} not identified as a transaction`)
            continue
          }
          try {
            const sms = newSms.find((m) => m.smsId === smsId)!
            const deviceDate = new Date(sms.timeStamp)
            const { recordedAt: finalDate, timeSource } = postingTime(sms.smsBody, deviceDate)
            const rawBankName = extractBankFromSender(sms.sender)

            let bankAcc = null
            const bankName = normalizeBankName(rawBankName)
            const accountNumber = transaction.accountNumber?.replace(/\D/g, '').slice(-4) || '0000'
            if (accountNumber !== '0000') {
              bankAcc = await prisma.bankAccount.findFirst({
                where: { userId, bankName, accountNumber },
              })
            }
            if (bankAcc) {
              // Yes then use that
              bankAcc = await prisma.bankAccount.update({
                where: { id: bankAcc.id },
                data: {
                  ...(transaction.balance != null && { balance: transaction.balance }),
                  lastSyncedAt: new Date(),
                },
              })
            } else if (accountNumber !== '0000') {
              // Same bank does not imply same account. Unknown suffixes need review.
              bankAcc = await prisma.bankAccount.create({
                data: {
                  userId,
                  accountNumber,
                  bankName,
                  accountType: 'SAVINGS',
                  balance: transaction.balance ?? 0,
                },
              })
            }
            const savedTransaction = await prisma.transaction.create({
              data: {
                userId,
                bankAccountId: bankAcc?.id,
                smsId,
                reference: bankReference(sms.smsBody),
                type: transaction.type,
                amount: transaction.amount,
                description: transaction.description,
                dateTime: finalDate,
                receivedAt: deviceDate.toISOString(),
                timeSource,
                category: 'UNIDENTIFIED',
                categorySource: 'AI',
                needsReview: true,
                source: 'SMS',
                transactionHash: createTransactionHash(
                  userId,
                  bankAcc?.suffix ?? accountNumber,
                  transaction.amount,
                  transaction.type,
                  finalDate,
                  transaction.description,
                ),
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

            // Classify async — don't block the loop
            classifications.push(
              classifyTransaction(userId, savedTransaction.id, savedTransaction.description).catch(
                () => console.warn('[SmsSync] Classification failed'),
              ),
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
