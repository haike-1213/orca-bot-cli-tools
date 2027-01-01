import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { parseRegistryText, writeRegistry } from './registry'
import { discoverToolsInRoot, mergeDiscoveredTools, scanAndMerge } from './scan'

test('discoverToolsInRoot finds folder-named exe and companions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-cli-scan-'))
  try {
    const jqDir = path.join(root, 'jq')
    const ffmpegDir = path.join(root, 'ffmpeg', 'bin')
    const rgDir = path.join(root, 'ripgrep')
    fs.mkdirSync(jqDir, { recursive: true })
    fs.mkdirSync(ffmpegDir, { recursive: true })
    fs.mkdirSync(rgDir, { recursive: true })
    fs.writeFileSync(path.join(jqDir, 'jq.exe'), '')
    fs.writeFileSync(path.join(ffmpegDir, 'ffmpeg.exe'), '')
    fs.writeFileSync(path.join(ffmpegDir, 'ffprobe.exe'), '')
    fs.writeFileSync(path.join(rgDir, 'rg.exe'), '')
    fs.writeFileSync(
      path.join(root, 'README.md'),
      '| `jq/` | JSON 处理 | 1.0 |\n| `ripgrep/` | 超快搜索 | 1.0 |\n'
    )

    const tools = discoverToolsInRoot(root)
    const byId = Object.fromEntries(tools.map((tool) => [tool.id, tool]))

    assert.ok(byId.jq)
    assert.equal(byId.jq.command, path.join(jqDir, 'jq.exe'))
    assert.match(byId.jq.description, /JSON/)
    assert.ok(byId.ripgrep)
    assert.equal(byId.ripgrep.command, path.join(rgDir, 'rg.exe'))
    assert.ok(byId.ffmpeg)
    assert.ok(byId.ffprobe)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('discoverToolsInRoot prefers 说明.txt over README', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-cli-meta-'))
  try {
    const batDir = path.join(root, 'bat')
    fs.mkdirSync(batDir, { recursive: true })
    fs.writeFileSync(path.join(batDir, 'bat.exe'), '')
    fs.writeFileSync(
      path.join(root, 'README.md'),
      '| `bat/` | README 描述 | 1.0 |\n'
    )
    fs.writeFileSync(
      path.join(batDir, '说明.txt'),
      '中文名: 高亮查看器\n描述: 带语法高亮的文件查看工具\n分组: 文本搜索与编辑\n',
      'utf8'
    )

    const tools = discoverToolsInRoot(root)
    assert.equal(tools.length, 1)
    assert.equal(tools[0].description, '带语法高亮的文件查看工具')
    assert.equal(tools[0].group, '文本搜索与编辑')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('scanAndMerge upserts new tools and refreshes auto-scan commands', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-cli-merge-'))
  const scanRoot = path.join(dir, 'CLI')
  const registryPath = path.join(dir, 'registry.json')
  try {
    fs.mkdirSync(path.join(scanRoot, 'bat'), { recursive: true })
    fs.writeFileSync(path.join(scanRoot, 'bat', 'bat.exe'), '')

    let registry = parseRegistryText('')
    const first = scanAndMerge(registry, [scanRoot])
    registry = writeRegistry(first.registry, registryPath)
    assert.equal(first.summary.added, 1)
    assert.equal(registry.tools[0].id, 'bat')

    // Move binary and rescan: command should update.
    fs.mkdirSync(path.join(scanRoot, 'bat', 'bin'), { recursive: true })
    fs.renameSync(
      path.join(scanRoot, 'bat', 'bat.exe'),
      path.join(scanRoot, 'bat', 'bin', 'bat.exe')
    )
    const second = scanAndMerge(registry, [scanRoot])
    assert.ok(second.summary.updated >= 1)
    assert.ok(second.registry.tools[0].command.endsWith(path.join('bin', 'bat.exe')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('mergeDiscoveredTools preserves manual enable/args', () => {
  let registry = parseRegistryText('')
  registry = {
    ...registry,
    tools: [
      {
        id: 'jq',
        name: 'jq',
        command: 'C:\\old\\jq.exe',
        args: ['-r'],
        cwd: null,
        description: 'hand written',
        group: '',
        tags: ['json'],
        enabled: false,
        updatedAt: new Date().toISOString()
      }
    ]
  }

  const merged = mergeDiscoveredTools(registry, [
    {
      id: 'jq',
      name: 'jq',
      command: 'D:\\fm\\工具\\CLI\\jq\\jq.exe',
      description: 'JSON 处理',
      group: '数据与结构化',
      tags: ['auto-scan', 'jq'],
      folder: 'jq',
      scanRoot: 'D:\\fm\\工具\\CLI'
    }
  ])

  assert.equal(merged.updated, 1)
  assert.equal(merged.registry.tools[0].enabled, false)
  assert.deepEqual(merged.registry.tools[0].args, ['-r'])
  assert.equal(merged.registry.tools[0].description, 'hand written')
  assert.equal(merged.registry.tools[0].group, '数据与结构化')
  assert.ok(merged.registry.tools[0].tags.includes('auto-scan'))
})

test('mergeDiscoveredTools refreshes group for auto-scan tools', () => {
  let registry = parseRegistryText('')
  registry = {
    ...registry,
    tools: [
      {
        id: 'bat',
        name: 'bat',
        command: 'D:\\fm\\工具\\CLI\\bat\\bat.exe',
        args: [],
        cwd: null,
        description: '旧描述',
        group: '',
        tags: ['auto-scan', 'bat'],
        enabled: true,
        updatedAt: new Date().toISOString()
      }
    ]
  }

  const merged = mergeDiscoveredTools(registry, [
    {
      id: 'bat',
      name: 'bat',
      command: 'D:\\fm\\工具\\CLI\\bat\\bat.exe',
      description: '带语法高亮的文件查看工具',
      group: '文本搜索与编辑',
      tags: ['auto-scan', 'bat'],
      folder: 'bat',
      scanRoot: 'D:\\fm\\工具\\CLI'
    }
  ])

  assert.equal(merged.updated, 1)
  assert.equal(merged.registry.tools[0].group, '文本搜索与编辑')
  assert.equal(merged.registry.tools[0].description, '带语法高亮的文件查看工具')
})
