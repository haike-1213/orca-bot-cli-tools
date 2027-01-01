import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  parseRegistryText,
  removeTool,
  resolveRegistryPath,
  setToolEnabled,
  slugify,
  upsertTool,
  writeRegistry
} from './registry'

test('slugify keeps ascii ids', () => {
  assert.equal(slugify('My CLI Tool'), 'my-cli-tool')
})

test('upsert and remove tools round-trip through disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-cli-tools-'))
  const registryPath = path.join(dir, 'registry.json')
  try {
    let registry = parseRegistryText('')
    registry = upsertTool(registry, {
      id: 'jq',
      name: 'jq',
      command: 'C:\\tools\\jq.exe',
      args: ['-r'],
      description: 'JSON processor',
      group: '数据与结构化',
      tags: ['json']
    })
    registry = writeRegistry(registry, registryPath)

    const text = fs.readFileSync(registryPath, 'utf8')
    assert.ok(text.includes('"id": "jq"'))
    assert.ok(text.includes('"group": "数据与结构化"'))
    const hint = fs.readFileSync(path.join(dir, 'FOR_AGENTS.md'), 'utf8')
    assert.ok(hint.includes('group: 数据与结构化'))

    registry = setToolEnabled(registry, 'jq', false)
    registry = writeRegistry(registry, registryPath)
    assert.equal(parseRegistryText(fs.readFileSync(registryPath, 'utf8')).tools[0].enabled, false)

    registry = removeTool(registry, 'jq')
    registry = writeRegistry(registry, registryPath)
    assert.equal(parseRegistryText(fs.readFileSync(registryPath, 'utf8')).tools.length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('resolveRegistryPath points under home', () => {
  assert.ok(resolveRegistryPath().includes('.bot-cli-tools'))
})
