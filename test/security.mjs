import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Use the local test database and Fastify's in-process transport. No public listener.
const require = createRequire(import.meta.url)
const password = readFileSync(new URL('../apps/api/.local/key', import.meta.url), 'utf8')
process.env.DATABASE_URL = `postgres://ledger:${password}@127.0.0.1:55440/postgres`
process.env.IMPORT_KEY = randomBytes(32).toString('hex')
process.env.NODE_ENV = 'production'
delete process.env.TRUST_PROXY
delete process.env.SARVAM_API_KEY
delete process.env.SMTP_URL
delete process.env.MAIL_FROM
const { createApp } = require('../apps/api/dist/main.js')
const { Accounts } = require('../apps/api/dist/accounts.js')
const api = await createApp()
const accounts = new Accounts()
const users = []
try {
  await api.init()
  const server = api.getHttpAdapter().getInstance()
  const send = (url, authorization, payload, remoteAddress = '192.0.2.1') =>
    server.inject({
      url,
      method: payload === undefined ? 'GET' : 'POST',
      remoteAddress,
      headers: { origin: 'https://other.example', ...(authorization && { authorization }) },
      payload,
    })
  const ready = await send('/healthz')
  assert.equal(ready.statusCode, 200)
  assert.equal(ready.headers['access-control-allow-origin'], undefined)
  assert.equal(ready.headers['x-frame-options'], 'DENY')
  assert.equal(ready.headers['x-dns-prefetch-control'], 'off')
  assert.equal(ready.headers['cache-control'], 'no-store')
  assert.equal((await send('/imports', null, {})).statusCode, 401)
  const credentials = { email: `${randomUUID()}@example.org`, password: randomUUID(), name: 'Test' }
  for (const email of [credentials.email, `${randomUUID()}@example.org`]) {
    const { token } = await accounts.create({ ...credentials, email })
    users.push(`Bearer ${token}`)
  }
  const [me, other] = users
  const secondSession = `Bearer ${(await accounts.login(credentials)).token}`
  const large = { padding: 'a'.repeat(70_000) }
  assert.equal((await send('/ask', me, large)).statusCode, 413)
  assert.equal((await send('/sms/sync', me, large)).statusCode, 400)
  assert.equal((await send('/sms/sync', me, {})).statusCode, 400)
  const limited = await send('/sms/sync', secondSession, {}, '192.0.2.2')
  assert.equal(limited.statusCode, 429)
  assert.ok(Number(limited.headers['retry-after']) > 0)
  assert.equal((await send('/sms/sync', other, {})).statusCode, 400)
  assert.equal((await send('/sms/status', me)).statusCode, 200)
  for (let i = 0; i < 5; i++)
    assert.equal((await send('/imports', me, { data: '' })).statusCode, 400)
  assert.equal((await send('/vision', me, {})).statusCode, 429)
  assert.equal((await send('/imports', other, { data: '' })).statusCode, 400)
  for (let i = 0; i < 10; i++)
    assert.equal((await send('/account/forgot', null, {})).statusCode, 400)
  assert.equal((await send('/account/login', null, {})).statusCode, 429)
  assert.equal((await send('/ledger', me)).statusCode, 200)
  const ip = '192.0.2.3'
  for (let i = 0; i < 100; i++)
    assert.equal((await send('/unknown', null, undefined, ip)).statusCode, 404)
  assert.equal((await send('/healthz', null, undefined, ip)).statusCode, 429)
  console.log('PASS API headers, upload limits, IP and cross-session member quotas, private routes')
} finally {
  for (const auth of users) await accounts.erase(auth)
  await api.close()
}
