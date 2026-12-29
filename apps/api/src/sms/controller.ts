import { Body, Controller, Get, Headers, Post, ServiceUnavailableException } from '@nestjs/common'
import { z } from 'zod'
import { current } from '../accounts'
import { sarvam } from '../finance'
import { prismBatch } from '../prism'
import { jobs } from './events'
import { syncSmsForUser } from './smsSyncService'
import { resolveAlert, reviews } from './review'
import { classifyTransaction } from './classificationServices'
import { bankSenderCodes } from './banks'
import { clockToken, dateToken } from './fields'
import { isPaymentName } from './upload'

// Reject old raw-message payloads and extra fields before queuing any work.
const input = z.strictObject({
  payments: z
    .array(
      z.strictObject({
        smsId: z.string().regex(/^(?:\d{1,20}|[a-f0-9]{64})$/),
        sender: z.enum(bankSenderCodes),
        timeStamp: z.int().positive().max(8640000000000000),
        type: z.enum(['EXPENSE', 'INCOME']),
        amount: z.int().positive().max(5_000_000_000),
        accountNumber: z
          .string()
          .regex(/^\d{2,4}$/)
          .nullable(),
        balance: z.int().nonnegative().nullable(),
        description: z.string().refine(isPaymentName).nullable(),
        reference: z
          .string()
          .regex(/^[A-Z0-9]{12,22}$/)
          .regex(/\d{6}/)
          .nullable(),
        merchantPayment: z.boolean(),
        bankDate: z
          .string()
          .max(20)
          .refine((s) => s.match(dateToken)?.[0] === s)
          .nullable(),
        bankClock: z
          .string()
          .max(16)
          .refine((s) => s.match(clockToken)?.[0].trim() === s)
          .nullable(),
      }),
    )
    .min(1)
    .max(2000),
})

@Controller('sms')
export class Sms {
  private running = 0
  @Post('resolve')
  async resolve(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { id, settings } = await current(auth)
    const alert = z
      .object({ id: z.uuid(), choice: z.union([z.uuid(), z.literal('new')]) })
      .parse(body)
    const saved = await resolveAlert(id, alert.id, alert.choice)
    if (typeof saved !== 'string' && saved.smsType === 'EXPENSE' && saved.description)
      await classifyTransaction(id, saved.id, saved.description, '', prismBatch(settings.ai, sarvam))
    return { ok: true }
  }
  @Get('status')
  async status(@Headers('authorization') auth: string) {
    const { id } = await current(auth)
    return {
      ...(jobs.get(id) ?? { running: false, success: 0, skipped: 0, failed: 0 }),
      reviews: await reviews(id),
    }
  }
  @Post('sync')
  async sync(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { id, settings } = await current(auth)
    const { payments } = input.parse(body)
    const existing = jobs.get(id)
    if (existing?.running) return existing
    if (this.running >= 3)
      throw new ServiceUnavailableException('SMS sync busy. Try again shortly.')
    this.running++
    const status = { running: true, success: 0, skipped: 0, failed: 0 }
    jobs.set(id, status)
    void syncSmsForUser(id, payments, settings.ai)
      .then(({ success, skipped, failed }) => {
        Object.assign(status, { success, skipped, failed })
      })
      .catch(() => {
        status.failed = payments.length - status.success
      })
      .finally(() => {
        this.running--
        status.running = false
        setTimeout(() => {
          if (jobs.get(id) === status) jobs.delete(id)
        }, 3600000).unref()
      })
    return status
  }
}
