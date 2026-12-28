import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = ['hooks/useFollowBuilders.ts', 'components/FollowBuilders.tsx']
  .map(path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')).join('\n')
const { outputText } = ts.transpileModule(source.replaceAll('import.meta.env.BASE_URL', '"/"'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
})
const exports = {}
runInNewContext(outputText, { exports, require: createRequire(import.meta.url) })
const { FollowBuilders, parseDigest } = exports
const copy = { zh: '测试中文', en: 'English test' }
const post = { name: 'Jane', handle: 'jane', id: '123', date: '2026-12-27T23:00:00Z',
  headline: copy, summary: copy, url: 'https://x.com/jane/status/123' }
const show = { ...post, id: 'abc', title: 'Podcast', target: 'channel', url: 'https://www.youtube.com/@example',
  points: ['01:10', '03:41', '06:15'].map(at => ({ ...copy, at })) }
const render = (data, locale = 'zh') => renderToStaticMarkup(createElement(FollowBuilders, { digest: parseDigest(data), locale }))

test('bilingual cards and channel fallback do not promise a direct episode link', () => {
  const digest = { builders: [post], podcasts: [show] }
  const zh = render(digest)
  for (const text of ['人物动态', '测试中文', '播客精读', '节目频道', '01:10', '2026年12月28日']) assert.ok(zh.includes(text))
  assert.doesNotMatch(zh, /收听本期/)
  assert.match(render(digest, 'en'), /English test/)
  assert.match(render({ podcasts: [{ ...show, target: 'episode' }] }, 'en'), /Listen to episode/)
})

test('one malformed section cannot hide the other or create unsafe links', () => {
  const html = render({ builders: [null, { ...post, url: 'javascript:alert(1)' }], podcasts: [show] })
  assert.doesNotMatch(html, /人物动态|javascript:/)
  assert.match(html, /播客精读/)
  assert.match(render({ builders: [post], podcasts: [{ ...show, points: [] }] }), /人物动态/)
  assert.equal(render(null), '')
})
