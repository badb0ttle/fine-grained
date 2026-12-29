import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from '../node_modules/typescript/lib/typescript.js'

const source = readFileSync(new URL('../src/hooks/useData.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source.replaceAll('import.meta.env', '__env'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const snapshot = { scanned_at: '2026-08-19T00:37:35Z', articles: [{ title: 'Saved article', link: 'https://example.org/post', published: '2026-08-19', category: 'Blog', source: 'Example' }] }
const live = { scanned_at: '2026-11-12T00:00:00Z', articles: [] }
const response = data => ({ ok: true, json: async () => data })

async function runLatest({ source = 'api', apiMode = true, base = '/', api = async () => response(live), saved = async () => response(snapshot) } = {}) {
  const states = []
  const urls = []
  const warnings = []
  const exports = {}
  let cursor = 0
  runInNewContext(outputText, {
    exports,
    window: { setInterval() { return 1 }, clearInterval() {} },
    document: { addEventListener() {}, removeEventListener() {} },
    __env: { VITE_ARTICLE_SOURCE: source, VITE_API_MODE: String(apiMode), VITE_API_BASE: 'https://api.example.invalid/api', BASE_URL: base },
    AbortSignal: { timeout: () => AbortSignal.timeout(10) },
    console: { warn: (...args) => warnings.push(args) },
    require(name) {
      assert.equal(name, 'react')
      return {
        useState(initial) {
          const index = cursor++
          if (!(index in states)) states[index] = initial
          return [states[index], value => { states[index] = value }]
        },
        useEffect(effect) { if (states[1]) effect() },
        useCallback(callback) { return callback },
      }
    },
    async fetch(url, options) {
      urls.push(url)
      return url.startsWith('https:') ? api(options) : saved(options)
    },
  })
  exports.useLatest()
  await setTimeout(30)
  cursor = 0
  return { ...exports.useLatest(), urls, warnings }
}

test('healthy API, including an empty feed, stays authoritative', async () => {
  const result = await runLatest()
  assert.equal(result.data, live)
  assert.equal(result.loading, false)
  assert.equal(result.error, null)
  assert.equal(result.usingSnapshot, false)
  assert.deepEqual(result.urls, ['https://api.example.invalid/api/latest'])
})

for (const [name, api] of [
  ['network failure', async () => { throw new TypeError('Failed to fetch') }],
  ['HTTP failure', async () => ({ ok: false, status: 503 })],
  ['invalid JSON', async () => ({ ok: true, json: async () => { throw new SyntaxError('Invalid JSON') } })],
  ['timeout', ({ signal } = {}) => new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
  })],
]) {
  test(`${name} loads the same-site snapshot and marks it as historical`, async () => {
    const result = await runLatest({ api, base: '/ai-intel/' })
    assert.equal(result.data, snapshot)
    assert.equal(result.loading, false)
    assert.equal(result.error, null)
    assert.equal(result.usingSnapshot, true)
    assert.deepEqual(result.urls, ['https://api.example.invalid/api/latest', '/ai-intel/data/latest.json'])
    assert.equal(result.warnings.length, 1)
  })
}

test('both sources failing reports an error rather than an empty feed', async () => {
  const result = await runLatest({
    api: async () => { throw new TypeError('Failed to fetch') },
    saved: async () => ({ ok: false, status: 404 }),
  })
  assert.equal(result.data, null)
  assert.equal(result.loading, false)
  assert.equal(result.error, '404')
  assert.equal(result.usingSnapshot, false)
})

test('static mode requests only its configured same-site file', async () => {
  const result = await runLatest({ apiMode: false, base: '/ai-intel/' })
  assert.equal(result.data, snapshot)
  assert.equal(result.usingSnapshot, false)
  assert.deepEqual(result.urls, ['/ai-intel/data/latest.json'])
})

test('static mode failure does not try the remote API', async () => {
  const result = await runLatest({ apiMode: false, saved: async () => { throw new Error('offline') } })
  assert.equal(result.data, null)
  assert.equal(result.loading, false)
  assert.equal(result.error, 'offline')
  assert.deepEqual(result.urls, ['/data/latest.json'])
})

test('invalid snapshot JSON remains an error', async () => {
  const result = await runLatest({
    api: async () => { throw new TypeError('Failed to fetch') },
    saved: async () => ({ ok: true, json: async () => { throw new SyntaxError('Invalid snapshot') } }),
  })
  assert.equal(result.data, null)
  assert.equal(result.loading, false)
  assert.equal(result.error, 'Invalid snapshot')
  assert.equal(result.usingSnapshot, false)
})

test('Pages deployment uses the scheduled feed even with API mode enabled', async () => {
  const fresh = { scanned_at: new Date().toISOString(), articles: [{ ...snapshot.articles[0], published: new Date().toISOString() }] }
  const result = await runLatest({ source: 'pages', saved: async () => response(fresh) })
  assert.deepEqual(result.urls, ['/data/latest.json'])
  assert.equal(result.data, fresh)
  assert.equal(result.usingSnapshot, false)
})

test('stale Pages data remains readable with a visible warning', async () => {
  const result = await runLatest({ source: 'pages', saved: async () => response({
    ...snapshot, scanned_at: new Date(Date.now() - 4 * 3600000).toISOString(),
  }) })
  assert.equal(result.usingSnapshot, true)
  assert.equal(result.data.articles.length, 1)
})

for (const articles of [null, {}, [null], [{ title: 'Missing fields' }]]) {
  test('malformed API data falls back: ' + JSON.stringify(articles), async () => {
    const result = await runLatest({ api: async () => response({ articles }) })
    assert.equal(result.data, snapshot)
    assert.equal(result.usingSnapshot, true)
  })
}

test('a new scan time cannot hide a stalled publication date', async () => {
  const result = await runLatest({ source: 'pages', saved: async () => response({
    ...snapshot, scanned_at: new Date().toISOString(),
    articles: [{ ...snapshot.articles[0], published: new Date(Date.now() - 96 * 3600000).toISOString() }],
  }) })
  assert.equal(result.usingSnapshot, true)
})
