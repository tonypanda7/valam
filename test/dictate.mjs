import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Exercise the source controller without a running API, database or Sarvam key.
const source = new URL('../apps/api/src/finance.ts', import.meta.url)
const require = createRequire(source)
const ts = require('typescript')
const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    experimentalDecorators: true,
  },
})
const settings = { voice: true, language: 'od-IN' }
function load(id) {
  if (id === './shared/languages') return require('../dist/shared/languages.js')
  if (id === './accounts') return { current: async () => ({ settings }) }
  if (id === './imports')
    return {
      fail(message) {
        throw Error(message)
      },
    }
  return id.startsWith('.') ? {} : require(id)
}
const calls = []
const dictate = 'https://api.sarvam.ai/v2/dictate'
const saaras = 'https://api.sarvam.ai/speech-to-text'
let reply = { text: 'Tea ₹50.', transcript: 'Tea fifty', degraded: null }
async function offlineFetch(url, { method, body }) {
  calls.push({ url, method, body })
  if (url === saaras) return Response.json({ transcript: 'raw speech' })
  return reply ? Response.json(reply) : new Response(null, { status: 503 })
}
const api = {}
new Function('require', 'exports', 'fetch', 'process', outputText)(load, api, offlineFetch, {
  env: { SARVAM_API_KEY: 'offline' },
})
const finance = new api.Finance()
const audio = Buffer.from('offline clip fixture').toString('base64')
const listen = (purpose, web = false) => finance.listen('test', { audio, web, purpose })

assert.deepEqual(await listen('cash'), reply)
const [first] = calls
assert.equal(first.url, dictate)
assert.equal(first.method, 'POST')
assert.deepEqual([...first.body.keys()].sort(), ['file', 'language_code', 'mode', 'style'])
assert.equal(first.body.get('language_code'), 'or-IN')
assert.equal(first.body.get('style'), '{"preset":"clean"}')
assert.equal(first.body.get('mode'), 'codemix')
assert.equal(first.body.get('file').type, 'audio/mp4')
assert.equal(await first.body.get('file').text(), 'offline clip fixture')

settings.language = 'hi-IN'
reply = { text: '', transcript: 'Tea fifty', degraded: 'llm_timeout' }
assert.deepEqual(await listen('cash', true), { ...reply, text: reply.transcript })
assert.equal(calls.at(-1).body.get('language_code'), 'hi-IN')
assert.equal(calls.at(-1).body.get('file').type, 'audio/webm')

reply = { text: '', transcript: '', degraded: null }
await assert.rejects(listen('cash'), /No speech/)
reply = null
assert.deepEqual(await listen('cash'), { text: 'raw speech' })
assert.equal(calls.at(-1).body.get('model'), 'saaras:v4')
assert.equal(calls.at(-1).body.has('style'), false)
await listen('ask')
await listen()
settings.voice = false
await assert.rejects(listen('cash'), /Enable voice/)
assert.deepEqual(
  calls.map((c) => c.url),
  [dictate, dictate, dictate, dictate, saaras, saaras, saaras],
)
console.log('Dictate offline checks passed')
