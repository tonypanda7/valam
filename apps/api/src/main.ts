import 'reflect-metadata'
import {
  Module,
  Catch,
  ArgumentsHost,
  Controller,
  Get,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common'
import { STATUS_CODES } from 'node:http'
import { ZodError } from 'zod'
import { Imports } from './imports'
import { Finance } from './finance'
import { BaseExceptionFilter, NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentCapacity, secure } from './security'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Accounts, db } from './accounts'
import { Ledger } from './ledger'
import { Sms } from './sms/controller'
import { Ask } from './ask'

@Catch(ZodError)
class Validation {
  catch(_: ZodError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(400)
      .send({ message: 'Check the required fields, dates and amounts.' })
  }
}

// Unexpected database errors can include SQL parameters and private ledger data.
@Catch()
class ProductionErrors extends BaseExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    if (error instanceof HttpException) return super.catch(error, host)
    const code = (error as { statusCode?: number } | null)?.statusCode
    const status = code && Number.isInteger(code) && code >= 400 && code < 500 ? code : 500
    if (status === 500) {
      const request = host.switchToHttp().getRequest()
      console.error('Request failed', request.method, request.routeOptions?.url, request.id)
    }
    super.catch(new HttpException(STATUS_CODES[status] ?? 'Request failed', status), host)
  }
}

@Controller()
class Health {
  @Get('healthz')
  async ready() {
    try {
      await db.$client.query('select 1')
      return { ok: true }
    } catch {
      throw new ServiceUnavailableException()
    }
  }
}

@Module({ controllers: [Accounts, Ledger, Imports, Finance, Sms, Ask, Health] })
class Valam {
  async onApplicationShutdown() {
    await db.$client.end()
  }
}

export async function createApp() {
  if (!process.env.DATABASE_URL)
    throw Error('Set DATABASE_URL or run npm run dev from the repository root.')
  const production = process.env.NODE_ENV === 'production'
  if (production && !/^[0-9a-f]{64}$/i.test(process.env.IMPORT_KEY ?? ''))
    throw Error('Set IMPORT_KEY to a persistent 32-byte key encoded as 64 hex characters.')
  if (production && !!process.env.SMTP_URL !== !!process.env.MAIL_FROM)
    throw Error('Configure both SMTP_URL and MAIL_FROM for email recovery.')
  await migrate(db, { migrationsFolder: `${__dirname}/../migrations` })
  const api = await NestFactory.create<NestFastifyApplication>(
    Valam,
    new FastifyAdapter({
      bodyLimit: 64 * 1024,
      requestTimeout: 60_000,
      handlerTimeout: 115_000,
      connectionTimeout: 120_000,
      keepAliveTimeout: 10_000,
      // Only the private Compose service sits one hop behind Caddy.
      trustProxy: process.env.TRUST_PROXY === '1' ? (_, hop) => hop === 0 : false,
    }),
    {
      logger: ['error', 'warn'],
    },
  )
  // The production browser uses the same origin through /api.
  if (!production) api.enableCors({ origin: ['http://localhost:8082', 'http://127.0.0.1:8082'] })
  api.enableShutdownHooks()
  if (production) {
    api.useGlobalFilters(new ProductionErrors(api.getHttpAdapter()))
    api.useGlobalInterceptors(new DocumentCapacity())
  }
  api.useGlobalFilters(new Validation())
  await secure(api.getHttpAdapter().getInstance(), production)
  return api
}

async function listen() {
  const port = Number(process.env.PORT || 3200)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT.')
  const api = await createApp()
  await api.listen(port, process.env.HOST || '127.0.0.1')
  console.log(`Valam API ready on port ${port}`)
}
if (require.main === module) void listen()
