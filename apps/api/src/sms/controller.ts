import { Body, Controller, Get, Headers, Post, ServiceUnavailableException } from '@nestjs/common'
import { z } from 'zod'
import { current } from '../accounts'
import { jobs } from './events'
import { syncSmsForUser } from './smsSyncService'
import { resolveAlert, reviews } from './review'
import { classifyTransaction } from './classificationServices'

const input = z.object({
  messages: z
    .array(
      z.object({
        smsId: z.string().min(1).max(100),
        smsBody: z.string().min(1).max(16000),
        sender: z.string().min(1).max(100),
        timeStamp: z.int().positive().max(8640000000000000),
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
    const { id } = await current(auth)
    const alert = z
      .object({ id: z.uuid(), choice: z.union([z.uuid(), z.literal('new')]) })
      .parse(body)
    const saved = await resolveAlert(id, alert.id, alert.choice)
    if (typeof saved !== 'string' && saved.description)
      await classifyTransaction(id, saved.id, saved.description)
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
    const { id } = await current(auth)
    const { messages } = input.parse(body)
    const existing = jobs.get(id)
    if (existing?.running) return existing
    if (this.running >= 3)
      throw new ServiceUnavailableException('SMS sync busy. Try again shortly.')
    this.running++
    const status = { running: true, success: 0, skipped: 0, failed: 0 }
    jobs.set(id, status)
    void syncSmsForUser(id, messages)
      .then(({ success, skipped, failed }) => {
        Object.assign(status, { success, skipped, failed })
      })
      .catch(() => {
        status.failed = messages.length - status.success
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
