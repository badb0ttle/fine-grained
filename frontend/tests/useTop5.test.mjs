// Run with: node --test tests/useTop5.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from '../node_modules/typescript/lib/typescript.js'

// Execute the actual hook without a DOM or Vite (and without loading .env).
// Only React's effect/state scheduler and the network boundary are substituted.
const source = readFileSync(new URL('../src/hooks/useData.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source.replaceAll('import.meta.env', '__env'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})

async function runTop5({ apiMode, base = '/', payload, ok = true, reject = false }) {
  const states = []
  const urls = []
  const exports = {}
  runInNewContext(outputText, {
    exports,
    __env: { VITE_API_MODE: String(apiMode), VITE_API_BASE: 'https://api.example.invalid', BASE_URL: base },
    require(name) {
      assert.equal(name, 'react')
      return {
        useState(initial) {
          const index = states.push(initial) - 1
          return [initial, value => { states[index] = value }]
        },
        useEffect(effect) { effect() },
        useCallback(callback) { return callback },
      }
    },
    async fetch(url) {
      urls.push(url)
      if (reject) throw new Error('offline')
      return { ok, status: ok ? 200 : 503, async json() { return payload } }
    },
  })
  const initial = exports.useTop5()
  assert.equal(initial.data, null)
  assert.equal(initial.loading, true)
  await setImmediate()
  return { data: states[0], loading: states[1], urls }
}

function fixture(gains = [10, 600, 20, 400, 500, 300, 200]) {
  return {
    source: 'github_trending_daily',
    source_url: 'https://github.com/trending?since=daily',
    generated_at: '2026-09-18T00:00:00Z',
    repos: gains.map((stars_today, i) => ({
      full_name: `owner/repo-${i}`, name: `repo-${i}`, owner: 'owner',
      description: `Description ${i}`, url: `https://github.com/owner/repo-${i}`,
      stars_today, stars: 1000 + i, forks: 37 + i,
      language: 'TypeScript', summary: `Canonical summary ${i}`,
    })),
  }
}

for (const apiMode of [false, true]) {
  for (const base of ['/', '/ai-intel/']) {
    test(`uses same-site canonical JSON: API_MODE=${apiMode}, BASE_URL=${base}`, async () => {
      const result = await runTop5({ apiMode, base, payload: fixture() })
      assert.deepEqual(result.urls, [`${base}data/github_top5.json?metric=trending-daily`])
      assert.equal(result.loading, false)
    })
  }
  test(`preserves fields and selects five by descending daily gains: API_MODE=${apiMode}`, async () => {
    const payload = fixture()
    const original = structuredClone(payload)
    const result = await runTop5({ apiMode, payload })
    assert.deepEqual(JSON.parse(JSON.stringify(result.data)), {
      ...payload, repos: [payload.repos[1], payload.repos[4], payload.repos[3], payload.repos[5], payload.repos[6]],
    })
    assert.deepEqual(payload, original, 'must not mutate the fetched payload')
    assert.equal(result.loading, false)
  })
}

for (const gains of [[], [5, 20], [20, 20, 5]]) {
  test(`handles short lists and stable ties: ${JSON.stringify(gains)}`, async () => {
    const payload = fixture(gains)
    const result = await runTop5({ apiMode: true, payload })
    assert.deepEqual(JSON.parse(JSON.stringify(result.data)), {
      ...payload, repos: [...payload.repos].sort((a, b) => b.stars_today - a.stars_today),
    })
    assert.equal(result.loading, false)
  })
}

test('does not display a legacy lifetime snapshot as trending', async () => {
  const payload = { ...fixture(), source: 'github_search_stars' }
  const result = await runTop5({ apiMode: true, payload })
  assert.equal(result.data, null)
  assert.equal(result.loading, false)
})

test('never fills the board with missing, malformed or zero gains', async () => {
  const payload = fixture([undefined, null, '600', 0, -1, 1.5, 5])
  const result = await runTop5({ apiMode: false, payload })
  assert.deepEqual(JSON.parse(JSON.stringify(result.data)), { ...payload, repos: [payload.repos[6]] })
})

test('homepage distinguishes the gains, lifetime stars and the snapshot date', () => {
  const localRequire = createRequire(import.meta.url)
  const { createElement } = localRequire('react')
  const { renderToStaticMarkup } = localRequire('react-dom/server')
  const page = readFileSync(new URL('../src/pages/HomePage.tsx', import.meta.url), 'utf8').replaceAll('import.meta.env', '__env')
  const { outputText: ui } = ts.transpileModule(`${page}\nexport { GithubTop5 }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const passThrough = ({ children }) => children
  const exports = {}
  runInNewContext(ui, { exports, require: name => ({
    '../lib/icons': { ICON: {} },
    '../components/Animations': { FadeIn: passThrough, ScrollReveal: passThrough },
    '@fortawesome/react-fontawesome': { FontAwesomeIcon: () => null },
  })[name] ?? (name.startsWith('react') ? localRequire(name) : {}) })

  const data = fixture([246, 3])
  data.repos[1].stars = null
  data.repos[1].forks = null
  for (const locale of ['zh', 'en']) {
    const html = renderToStaticMarkup(createElement(exports.GithubTop5, { data, locale }))
    assert.match(html, /href="https:\/\/github\.com\/trending\?since=daily"/)
    assert.match(html, /<time dateTime="2026-09-18T00:00:00Z">/i)
    assert.match(html, locale === 'zh' ? /今日 \+246 Star/ : /Today \+246 stars/)
    assert.match(html, locale === 'zh' ? /总 Star 1,000/ : /Total stars 1,000/)
    assert.match(html, /Forks? 37/)
    assert.doesNotMatch(html, /Forks? 0/)
  }
})

for (const failure of [{ ok: false }, { reject: true }]) {
  test(`settles loading without data on fetch failure: ${JSON.stringify(failure)}`, async () => {
    const result = await runTop5({ apiMode: true, payload: fixture(), ...failure })
    assert.equal(result.data, null)
    assert.equal(result.loading, false)
  })
}
