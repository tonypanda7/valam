import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import {
  HttpException,
  ServiceUnavailableException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { finalize } from 'rxjs'
import { current, requestSession } from './accounts'

const publicPosts = new Set([
  '/account/create',
  '/account/login',
  '/account/forgot',
  '/account/reset',
])
const uploads = new Set(['/imports', '/vision', '/sms/sync', '/voice/transcribe'])
const operations = {
  documents: { ip: 12, member: 5 },
  sms: { ip: 6, member: 2 },
  questions: { ip: 30, member: 10 },
  voice: { ip: 40, member: 15 },
}
const groups = new Map<string, keyof typeof operations>([
  ['/imports', 'documents'],
  ['/vision', 'documents'],
  ['/sms/sync', 'sms'],
  ['/ask', 'questions'],
  ['/finance/query', 'questions'],
  ['/voice/transcribe', 'voice'],
  ['/voice/speak', 'voice'],
])

// Bound simultaneous PDF parsing and document extraction across all accounts.
export class DocumentCapacity implements NestInterceptor {
  private active = new Set<string>()

  async intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<FastifyRequest>()
    if (groups.get(request.routeOptions.url ?? '') !== 'documents') return next.handle()
    const { id } = await current(request.headers.authorization ?? '')
    if (this.active.has(id) || this.active.size >= 2)
      throw new ServiceUnavailableException('Document processing busy. Try again shortly.')
    this.active.add(id)
    return next.handle().pipe(finalize(() => this.active.delete(id)))
  }
}

export async function secure(server: FastifyInstance, production: boolean) {
  await server.register(helmet, {
    frameguard: { action: 'deny' },
    strictTransportSecurity: production ? { maxAge: 31536000, includeSubDomains: false } : false,
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
    },
  })
  server.addHook('onRoute', (route) => {
    if (uploads.has(route.url)) route.bodyLimit = 8_000_000
  })

  // Compose runs a single API instance. Apply independent counters in order,
  // starting with the IP before authentication or JSON parsing, including 404s.
  await server.register(rateLimit, { global: false, timeWindow: 60_000, cache: 10_000 })
  const ip = server.createRateLimit({ max: 100 })
  const auth = server.createRateLimit({ max: 10 })
  const memberId = () => {
    const id = requestSession.getStore()?.user?.id
    if (!id) throw new ServiceUnavailableException()
    return id
  }
  const member = server.createRateLimit({ max: 80, keyGenerator: memberId })
  const limits = new Map(
    Object.entries(operations).map(([group, quota]) => [
      group,
      {
        ip: server.createRateLimit({ max: quota.ip }),
        member: server.createRateLimit({ max: quota.member, keyGenerator: memberId }),
      },
    ]),
  )

  server.addHook('onRequest', (_, __, done) => requestSession.run({}, done))
  server.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    async function check(limit: typeof ip) {
      const result = await limit(req)
      if (result.isAllowed) return
      reply.header('X-RateLimit-Limit', result.max)
      reply.header('X-RateLimit-Remaining', result.remaining)
      reply.header('X-RateLimit-Reset', result.ttlInSeconds)
      if (result.isExceeded) {
        reply.header('Retry-After', result.ttlInSeconds)
        throw new HttpException('Too many requests. Try again shortly.', 429)
      }
    }
    await check(ip)
    const path = req.routeOptions.url
    if (!production || !path || path === '/healthz') return
    if (req.method === 'POST' && publicPosts.has(path)) return check(auth)
    const group = req.method === 'POST' ? groups.get(path) : undefined
    const action = group && limits.get(group)
    if (action) await check(action.ip)
    await current(req.headers.authorization ?? '')
    await check(member)
    if (action) await check(action.member)
  })
}
