import { assert, test } from 'orca/testing'
import { PLUGIN_ID, compareSemver, parseOrcaJson } from './orca-cli'

test('parseOrcaJson reads nested CLI envelopes', () => {
  const raw =
    'noise\n{"ok":true,"result":{"status":"up-to-date","pluginKey":"local.bot-cli-tools","version":"0.1.1"}}\n'
  const parsed = parseOrcaJson<{ ok: boolean; result: { status: string; pluginKey: string } }>(raw)
  assert.equal(parsed?.ok, true)
  assert.equal(parsed?.result.status, 'up-to-date')
  assert.equal(parsed?.result.pluginKey.endsWith(`.${PLUGIN_ID}`), true)
})

test('parseOrcaJson returns null for garbage', () => {
  assert.equal(parseOrcaJson('not-json'), null)
})

test('compareSemver orders dotted versions', () => {
  assert.equal(compareSemver('0.1.1', '0.1.0'), 1)
  assert.equal(compareSemver('0.1.0', '0.1.1'), -1)
  assert.equal(compareSemver('v0.1.1', '0.1.1'), 0)
  assert.equal(compareSemver('1.0.0', '0.9.9'), 1)
})
