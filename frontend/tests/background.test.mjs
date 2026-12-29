import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const script = html.split('</head>')[0].match(/<script>([\s\S]*?)<\/script>/)[1]

for (const [stored, systemLight, expected] of [
  ['light', false, true],
  ['dark', true, false],
  [null, true, true],
  [null, false, false],
  ['blocked', true, true],
]) {
  test(`first paint with stored theme ${stored} and system light=${systemLight}`, () => {
    const classes = {}
    runInNewContext(script, {
      matchMedia: query => ({ matches: query === '(prefers-color-scheme: light)' && systemLight }),
      localStorage: { getItem(key) {
        if (stored === 'blocked') throw new Error('Storage disabled')
        return key === 'theme' ? stored : null
      } },
      document: { documentElement: { classList: { toggle(name, on) { classes[name] = on } } } },
    })
    assert.equal(classes.light, expected)
  })
}
