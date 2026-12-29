import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

// Render the real home page while isolating animations, network hooks and the router.
const source = readFileSync(new URL('../src/pages/HomePage.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source.replaceAll('import.meta.env.BASE_URL', '"/"'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
})
const require = createRequire(import.meta.url)
const wrap = ({ children }) => children
const empty = () => ({ data: null })

function render(latest, locale = 'zh') {
  const modules = {
    '../hooks/useData': { useLatest: () => latest, useTop5: empty, useTrending: empty, useAgentTools: empty, useEvents: empty },
    '../hooks/useFollowBuilders': { useFollowBuilders: () => null },
    '../components/FollowBuilders': { FollowBuilders: () => 'Builders' },
    '../components/ModelLeaderboard': { ModelLeaderboardPreview: () => 'Models' },
    '../components/Animations': { StaggerContainer: wrap, FadeIn: wrap, ScrollReveal: wrap },
    '../components/Skeleton': { HomePageSkeleton: () => 'Loading' },
    '../lib/icons': { CATEGORY_ICONS: {}, ICON: {} },
    '../lib/LocaleContext': { useLocale: () => ({ locale }) },
    '../lib/useJsonLd': { useJsonLd: () => {} },
    '@fortawesome/react-fontawesome': { FontAwesomeIcon: () => null },
    'react-router-dom': { Link: wrap },
  }
  const exports = {}
  runInNewContext(outputText, { exports, require: name => modules[name] ?? require(name) })
  return renderToStaticMarkup(createElement(exports.HomePage))
}

test('the hero and directory jump to a distinct, localized collection heading', () => {
  const articles = ['AI Lab', 'Blog'].map(category => ({
    title: category, category, source: 'Example', link: 'https://example.org/' + category,
  }))
  const data = { articles, scanned_at: '2026-12-29T08:20:00Z', successful_sources: 3, total_sources: 7 }
  for (const [locale, action, label, category] of [
    ['zh', '查看 2 篇精选', '精选文章', '热点文章'],
    ['en', 'View 2 curated articles', 'Curated articles', 'Hot Articles'],
  ]) {
    const html = render({ data }, locale)
    assert.equal(html.match(/href="#curated-articles"/g)?.length, 2)
    assert.match(html, new RegExp('href="#curated-articles"[^>]*>' + label + '</a>'))
    assert.match(html, new RegExp('href="#category-AI%20Lab"[^>]*>' + category + ' 1</a>'))
    assert.match(html, new RegExp('<h2 id="curated-articles"[^>]*>' + label))
    assert.ok(html.includes(action) && html.indexOf(action) < html.indexOf('Builders'))
    assert.ok(html.indexOf('Models') < html.indexOf('id="curated-articles"'))
    assert.match(html, /<button[^>]*aria-expanded="false"[^>]*aria-controls="source-tags"[^>]*>[^<]*3\/7/)
    assert.match(html, /id="source-tags" hidden=""/)
  }
})

test('no article jump while loading, empty or unavailable', () => {
  for (const state of [{ loading: true }, { data: { articles: [] } }, { data: null, error: 'offline' }]) {
    assert.doesNotMatch(render(state), /href="#curated-articles"/)
  }
})

test('a failure of both article sources keeps the rest of the homepage usable', () => {
  const html = render({ data: null, error: 'offline' })
  for (const text of ['文章加载失败', '搜索文章', 'Builders', 'Models']) assert.ok(html.includes(text), text)
})

test('snapshot and live articles both render, only the snapshot shows a warning', () => {
  const data = { scanned_at: '2026-08-19', articles: [
    { title: 'Example article', link: 'https://example.org/article', source: 'Example', category: 'Blog' },
  ] }
  for (const usingSnapshot of [false, true]) {
    const html = render({ data, usingSnapshot })
    assert.ok(html.includes('Example article'))
    assert.equal(html.includes('历史快照'), usingSnapshot)
    assert.ok(html.includes('2026-08-19'))
  }
})

test('production API mode reads the same-site snapshot after a network failure', async () => {
  const hook = readFileSync(new URL('../src/hooks/useData.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(hook.replaceAll('import.meta.env', 'env'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  const calls = []
  const states = []
  let cursor = 0
  const snapshot = { scanned_at: '2026-08-19T00:37:35Z', articles: [{ title: 'A saved article', source: 'Example', category: 'Blog', published: '2026-08-19', link: 'https://example.org' }] }
  runInNewContext(compiled.outputText, {
    exports, AbortSignal, console: { warn() {} },
    env: { VITE_ARTICLE_SOURCE: 'api', VITE_API_MODE: 'true', VITE_API_BASE: 'https://api.example.org/api', BASE_URL: '/site/' },
    require: () => ({
      useState(initial) {
        const index = cursor++
        if (!(index in states)) states[index] = initial
        return [states[index], value => { states[index] = value }]
      },
      useEffect(callback) { if (!calls.length) callback() },
    }),
    async fetch(url, { signal }) {
      calls.push(url)
      assert.ok(signal instanceof AbortSignal)
      if (calls.length === 1) throw new TypeError('Failed to fetch')
      return { ok: true, json: async () => snapshot }
    },
  })
  exports.useLatest()
  await new Promise(resolve => setImmediate(resolve))
  cursor = 0
  const state = exports.useLatest()
  assert.deepEqual(calls, ['https://api.example.org/api/latest', '/site/data/latest.json'])
  assert.equal(state.usingSnapshot, true)
  assert.equal(state.data, snapshot)
  assert.equal(state.loading, false)
  assert.equal(state.error, null)
})
