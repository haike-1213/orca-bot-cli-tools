import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_SCAN_ROOT,
  REGISTRY_DIR_NAME,
  readConfig,
  resolveConfigPath
} from './config'
import type { CliTool, RegistryState } from './protocol'

export const REGISTRY_VERSION = 1
export { REGISTRY_DIR_NAME }
export const REGISTRY_FILE_NAME = 'registry.json'
export const SKILL_HINT_FILE_NAME = 'FOR_AGENTS.md'

type StoredRegistry = {
  version: number
  updatedAt: string
  tools: CliTool[]
}

export function resolveRegistryDir(home = os.homedir()): string {
  return path.join(home, REGISTRY_DIR_NAME)
}

export function resolveRegistryPath(home = os.homedir()): string {
  return path.join(resolveRegistryDir(home), REGISTRY_FILE_NAME)
}

export function resolveSkillHintPath(home = os.homedir()): string {
  return path.join(resolveRegistryDir(home), SKILL_HINT_FILE_NAME)
}

function emptyRegistry(): StoredRegistry {
  return {
    version: REGISTRY_VERSION,
    updatedAt: new Date().toISOString(),
    tools: []
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function normalizeTool(raw: unknown): CliTool | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const id = asString(item.id).trim()
  const name = asString(item.name).trim()
  const command = asString(item.command).trim()
  if (!id || !name || !command) return null
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null
  const cwdRaw = asString(item.cwd).trim()
  return {
    id,
    name,
    command,
    args: asStringArray(item.args),
    cwd: cwdRaw || null,
    description: asString(item.description).trim(),
    group: asString(item.group).trim(),
    tags: asStringArray(item.tags).map((tag) => tag.trim()).filter(Boolean),
    enabled: item.enabled !== false,
    updatedAt: asString(item.updatedAt) || new Date().toISOString()
  }
}

export function parseRegistryText(text: string): StoredRegistry {
  if (!text.trim()) return emptyRegistry()
  const json = JSON.parse(text) as Record<string, unknown>
  const tools = Array.isArray(json.tools)
    ? json.tools.map(normalizeTool).filter((tool): tool is CliTool => Boolean(tool))
    : []
  return {
    version: typeof json.version === 'number' ? json.version : REGISTRY_VERSION,
    updatedAt: asString(json.updatedAt) || new Date().toISOString(),
    tools
  }
}

export function readRegistry(registryPath = resolveRegistryPath()): StoredRegistry {
  try {
    if (!fs.existsSync(registryPath)) return emptyRegistry()
    return parseRegistryText(fs.readFileSync(registryPath, 'utf8'))
  } catch {
    return emptyRegistry()
  }
}

export function writeRegistry(
  registry: StoredRegistry,
  registryPath = resolveRegistryPath()
): StoredRegistry {
  const dir = path.dirname(registryPath)
  fs.mkdirSync(dir, { recursive: true })
  const next: StoredRegistry = {
    version: REGISTRY_VERSION,
    updatedAt: new Date().toISOString(),
    tools: registry.tools
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  }
  fs.writeFileSync(registryPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  writeSkillHint(next, path.join(dir, SKILL_HINT_FILE_NAME), registryPath)
  return next
}

export function toPublicState(
  registry: StoredRegistry,
  registryPath = resolveRegistryPath()
): RegistryState {
  const configPath = resolveConfigPath(path.dirname(registryPath))
  const config = readConfig(configPath)
  return {
    registryPath,
    skillHintPath: path.join(path.dirname(registryPath), SKILL_HINT_FILE_NAME),
    configPath,
    scanRoots: config.scanRoots.length ? config.scanRoots : [DEFAULT_SCAN_ROOT],
    autoScanOnStart: config.autoScanOnStart,
    version: registry.version,
    updatedAt: registry.updatedAt,
    tools: registry.tools
  }
}

export function upsertTool(
  registry: StoredRegistry,
  input: {
    id?: string
    name: string
    command: string
    args?: string[]
    cwd?: string | null
    description?: string
    group?: string
    tags?: string[]
    enabled?: boolean
  }
): StoredRegistry {
  const name = input.name.trim()
  const command = input.command.trim()
  if (!name) throw Object.assign(new Error('名称不能为空'), { code: 'invalid_name' })
  if (!command) throw Object.assign(new Error('命令/路径不能为空'), { code: 'invalid_command' })

  const id = (input.id?.trim() || slugify(name)).toLowerCase()
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw Object.assign(new Error(`无效 id: ${id}`), { code: 'invalid_id' })
  }

  const nextTool: CliTool = {
    id,
    name,
    command,
    args: (input.args ?? []).map((arg) => String(arg)),
    cwd: input.cwd?.trim() || null,
    description: (input.description ?? '').trim(),
    group: (input.group ?? '').trim(),
    tags: (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
    enabled: input.enabled !== false,
    updatedAt: new Date().toISOString()
  }

  const tools = registry.tools.filter((tool) => tool.id !== id)
  tools.push(nextTool)
  return { ...registry, tools }
}

export function removeTool(registry: StoredRegistry, id: string): StoredRegistry {
  if (!registry.tools.some((tool) => tool.id === id)) {
    throw Object.assign(new Error(`未知工具: ${id}`), { code: 'unknown_tool' })
  }
  return { ...registry, tools: registry.tools.filter((tool) => tool.id !== id) }
}

export function setToolEnabled(
  registry: StoredRegistry,
  id: string,
  enabled: boolean
): StoredRegistry {
  const tools = registry.tools.map((tool) =>
    tool.id === id
      ? { ...tool, enabled, updatedAt: new Date().toISOString() }
      : tool
  )
  if (!tools.some((tool) => tool.id === id)) {
    throw Object.assign(new Error(`未知工具: ${id}`), { code: 'unknown_tool' })
  }
  return { ...registry, tools }
}

export function slugify(name: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return ascii || `tool-${Date.now().toString(36)}`
}

function writeSkillHint(
  registry: StoredRegistry,
  hintPath: string,
  registryPath = resolveRegistryPath()
): void {
  const enabled = registry.tools.filter((tool) => tool.enabled)
  const lines = [
    '# Bot CLI Tools registry',
    '',
    'This file is maintained by the Orca plugin **Bot CLI 工具**.',
    `Registry JSON: \`${registryPath}\``,
    '',
    '## Enabled tools',
    ''
  ]

  if (!enabled.length) {
    lines.push(
      '_No enabled tools yet. Open the Bot CLI 工具 panel and click 「扫描目录」, or add tools manually._',
      ''
    )
  } else {
    for (const tool of enabled) {
      lines.push(`### ${tool.name} (\`${tool.id}\`)`)
      lines.push('')
      lines.push(`- command: \`${tool.command}\``)
      if (tool.args.length) lines.push(`- default args: \`${JSON.stringify(tool.args)}\``)
      if (tool.cwd) lines.push(`- cwd: \`${tool.cwd}\``)
      if (tool.group) lines.push(`- group: ${tool.group}`)
      if (tool.tags.length) lines.push(`- tags: ${tool.tags.join(', ')}`)
      if (tool.description) lines.push(`- notes: ${tool.description}`)
      lines.push('')
    }
  }

  const config = readConfig(path.join(path.dirname(hintPath), 'config.json'))
  lines.push('## Scan roots', '')
  for (const root of config.scanRoots) {
    lines.push(`- \`${root}\``)
  }
  lines.push(
    '',
    '## How agents should use this',
    '',
    '1. Read `registry.json` next to this file.',
    '2. Pick an enabled tool by `id` or `name`.',
    '3. Run `command` (+ default `args`) with any extra task-specific arguments.',
    '4. Prefer the absolute `command` path when present; do not invent alternate binaries.',
    '5. Tools tagged `auto-scan` were discovered from the scan roots above.',
    ''
  )

  fs.mkdirSync(path.dirname(hintPath), { recursive: true })
  fs.writeFileSync(hintPath, `${lines.join('\n')}\n`, 'utf8')
}
