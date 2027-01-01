import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CONFIG_FILE_NAME = 'config.json'
export const DEFAULT_SCAN_ROOT = 'D:\\fm\\工具\\CLI'
export const REGISTRY_DIR_NAME = '.bot-cli-tools'

export type BotCliConfig = {
  version: number
  /** Directories whose immediate child folders are treated as CLI tools. */
  scanRoots: string[]
  /** When true, worker scans roots once on activate. */
  autoScanOnStart: boolean
}

const CONFIG_VERSION = 1

export function resolveConfigDir(home = os.homedir()): string {
  return path.join(home, REGISTRY_DIR_NAME)
}

export function resolveConfigPath(registryDir = resolveConfigDir()): string {
  return path.join(registryDir, CONFIG_FILE_NAME)
}

export function defaultConfig(): BotCliConfig {
  return {
    version: CONFIG_VERSION,
    scanRoots: [DEFAULT_SCAN_ROOT],
    autoScanOnStart: true
  }
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function normalizeConfig(raw: unknown): BotCliConfig {
  const base = defaultConfig()
  if (!raw || typeof raw !== 'object') return base
  const item = raw as Record<string, unknown>
  const scanRoots = asStringArray(item.scanRoots)
  return {
    version: typeof item.version === 'number' ? item.version : CONFIG_VERSION,
    scanRoots: scanRoots.length ? scanRoots : base.scanRoots,
    autoScanOnStart: item.autoScanOnStart !== false
  }
}

export function readConfig(configPath = resolveConfigPath()): BotCliConfig {
  try {
    if (!fs.existsSync(configPath)) return defaultConfig()
    return normalizeConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')))
  } catch {
    return defaultConfig()
  }
}

export function writeConfig(
  config: BotCliConfig,
  configPath = resolveConfigPath()
): BotCliConfig {
  const next = normalizeConfig(config)
  fs.mkdirSync(path.dirname(configPath), { recursive: true })
  fs.writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return next
}

export function setScanRoots(
  roots: string[],
  options: { autoScanOnStart?: boolean; configPath?: string } = {}
): BotCliConfig {
  const configPath = options.configPath ?? resolveConfigPath()
  const current = readConfig(configPath)
  const cleaned = roots.map((root) => root.trim()).filter(Boolean)
  return writeConfig(
    {
      ...current,
      scanRoots: cleaned.length ? cleaned : [DEFAULT_SCAN_ROOT],
      autoScanOnStart:
        typeof options.autoScanOnStart === 'boolean'
          ? options.autoScanOnStart
          : current.autoScanOnStart
    },
    configPath
  )
}
