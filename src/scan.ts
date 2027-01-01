import fs from 'node:fs'
import path from 'node:path'
import type { CliTool } from './protocol'
import { slugify, upsertTool } from './registry'

const EXEC_EXTENSIONS = new Set(['.exe', '.cmd', '.bat', '.ps1'])

/** Folder name → preferred binary basename (without extension). */
const BINARY_ALIASES: Record<string, string[]> = {
  aria2: ['aria2c'],
  'ast-grep': ['ast-grep', 'sg'],
  bottom: ['btm'],
  'googleworkspace-cli': ['gws'],
  imagemagick: ['magick', 'convert'],
  localtunnel: ['lt', 'localtunnel'],
  ncdu: ['ncdu', 'NcduWin'],
  'playwright-cli': ['playwright-cli'],
  'qqmail-notify': ['qqmail-notify'],
  ripgrep: ['rg'],
  tealdeer: ['tldr'],
  thefuck: ['fuck'],
  'whisper-cpp': ['whisper-cli', 'whisper'],
  'windows-automation-tool': ['uia', 'UiAutoCli']
}

/** Extra binaries to register when found next to the primary. */
const COMPANION_BINARIES: Record<string, string[]> = {
  ffmpeg: ['ffmpeg', 'ffprobe', 'ffplay'],
  imagemagick: ['magick'],
  qpdf: ['qpdf'],
  poppler: ['pdftotext', 'pdfinfo', 'pdftoppm']
}

const SKIP_DIR_NAMES = new Set([
  '.git',
  '.venv',
  'node_modules',
  '__pycache__',
  'autocomplete',
  'completions',
  'complete',
  'browsers',
  'docs',
  'doc',
  'examples',
  'test',
  'tests',
  'assets'
])

const SKIP_BASENAME_PATTERNS = [
  /^activate(\.bat|\.ps1)?$/i,
  /^deactivate(\.bat|\.ps1)?$/i,
  /^install/i,
  /^setup/i,
  /^uninstall/i,
  /^build\.(bat|cmd|ps1)$/i,
  /^smoke\.(bat|cmd|ps1)$/i,
  /^_/
]

export type DiscoveredTool = {
  id: string
  name: string
  command: string
  description: string
  group: string
  tags: string[]
  folder: string
  scanRoot: string
}

export type ScanSummary = {
  scanRoots: string[]
  discovered: number
  added: number
  updated: number
  skipped: number
  missingRoots: string[]
  tools: DiscoveredTool[]
}

type Candidate = {
  absolutePath: string
  basename: string
  extension: string
  depth: number
  relativePath: string
}

function shouldSkipDirName(name: string): boolean {
  const lower = name.toLowerCase()
  if (SKIP_DIR_NAMES.has(lower)) return true
  if (lower.endsWith('-repo') || lower.endsWith('-model') || lower.endsWith('-src')) return true
  if (lower.startsWith('node-v')) return true
  return false
}

function shouldSkipBasename(name: string): boolean {
  return SKIP_BASENAME_PATTERNS.some((pattern) => pattern.test(name))
}

function listImmediateDirs(root: string): string[] {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !shouldSkipDirName(name) && !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b, 'en'))
  } catch {
    return []
  }
}

function walkCandidates(toolDir: string, maxDepth = 4): Candidate[] {
  const results: Candidate[] = []

  const visit = (dir: string, depth: number): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const absolutePath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth >= maxDepth) continue
        if (shouldSkipDirName(entry.name)) continue
        visit(absolutePath, depth + 1)
        continue
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue
      const extension = path.extname(entry.name).toLowerCase()
      if (!EXEC_EXTENSIONS.has(extension)) continue
      const basename = path.basename(entry.name, extension)
      if (shouldSkipBasename(entry.name) || shouldSkipBasename(basename)) continue
      const relativePath = path.relative(toolDir, absolutePath)
      // Skip venv / nested package noise even if walk entered via odd layout.
      if (/(^|[\\/])(\.venv|node_modules|browsers|exiftool_files)([\\/]|$)/i.test(relativePath)) {
        continue
      }
      results.push({
        absolutePath,
        basename,
        extension,
        depth,
        relativePath
      })
    }
  }

  visit(toolDir, 0)
  return results
}

function preferredNames(folderName: string): string[] {
  const aliases = BINARY_ALIASES[folderName.toLowerCase()] ?? []
  return [folderName, ...aliases]
}

function scoreCandidate(candidate: Candidate, folderName: string): number {
  const prefs = preferredNames(folderName).map((name) => name.toLowerCase())
  const base = candidate.basename.toLowerCase()
  let score = 0

  const exactIndex = prefs.findIndex((name) => name === base)
  if (exactIndex === 0) score += 120
  else if (exactIndex > 0) score += 100
  else if (prefs.some((name) => base.startsWith(name) || name.startsWith(base))) score += 40

  if (candidate.extension === '.exe') score += 25
  else if (candidate.extension === '.cmd') score += 15
  else if (candidate.extension === '.bat') score += 8
  else score += 2

  if (/(^|[\\/])bin([\\/]|$)/i.test(candidate.relativePath)) score += 18
  score += Math.max(0, 12 - candidate.depth * 3)

  // Prefer non-versioned shallow layouts over nested extract folders when tied.
  if (!/[\\/]/.test(candidate.relativePath)) score += 8

  return score
}

function pickPrimary(candidates: Candidate[], folderName: string): Candidate | null {
  if (!candidates.length) return null
  const ranked = candidates
    .map((candidate) => ({ candidate, score: scoreCandidate(candidate, folderName) }))
    .filter((item) => {
      // Ignore weak script hits unless they clearly match the tool name/alias.
      if (item.score < 40) return false
      if (['.bat', '.ps1'].includes(item.candidate.extension) && item.score < 90) return false
      return true
    })
    .sort((a, b) => b.score - a.score || a.candidate.depth - b.candidate.depth)
  return ranked[0]?.candidate ?? null
}

function companionCandidates(
  folderName: string,
  primary: Candidate,
  all: Candidate[]
): Candidate[] {
  const names = COMPANION_BINARIES[folderName.toLowerCase()]
  if (!names?.length) return []
  const primaryDir = path.dirname(primary.absolutePath)
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  return all.filter((candidate) => {
    if (candidate.absolutePath === primary.absolutePath) return false
    if (path.dirname(candidate.absolutePath) !== primaryDir && !/(^|[\\/])bin([\\/]|$)/i.test(candidate.relativePath)) {
      return false
    }
    return wanted.has(candidate.basename.toLowerCase())
  })
}

type ToolMeta = {
  nameZh: string
  description: string
  group: string
}

function readKeyValueMeta(filePath: string): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    if (!fs.existsSync(filePath)) return out
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
    for (const line of lines) {
      const match = line.match(/^\s*([^:#]+)\s*[:：]\s*(.+?)\s*$/)
      if (!match) continue
      const key = match[1].trim().toLowerCase()
      const value = match[2].trim()
      if (key && value) out[key] = value
    }
  } catch {
    // ignore
  }
  return out
}

/** Prefer `说明.txt`, then `_META.txt` fields (`name_zh` / `description`). */
function loadToolMeta(toolDir: string, folderName: string): ToolMeta {
  const descFile = readKeyValueMeta(path.join(toolDir, '说明.txt'))
  const metaFile = readKeyValueMeta(path.join(toolDir, '_META.txt'))
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const fromDesc = descFile[key]
      if (fromDesc) return fromDesc
      const fromMeta = metaFile[key]
      if (fromMeta) return fromMeta
    }
    return ''
  }

  const nameZh = pick('name_zh', '中文名', 'chinese_name')
  const description = pick('description', '描述', 'desc')
  const group = pick('group', '分组', 'category', '分类')
  if (description || nameZh || group) {
    return { nameZh, description: description || nameZh, group }
  }

  const version = metaFile.version?.trim()
  if (version && version !== '-') {
    return { nameZh: '', description: `${folderName} ${version}`.trim(), group: '' }
  }
  return { nameZh: '', description: '', group: '' }
}

function loadReadmeDescriptions(scanRoot: string): Map<string, string> {
  const map = new Map<string, string>()
  const readmePath = path.join(scanRoot, 'README.md')
  try {
    if (!fs.existsSync(readmePath)) return map
    const lines = fs.readFileSync(readmePath, 'utf8').split(/\r?\n/)
    for (const line of lines) {
      const match = line.match(/^\|\s*`([^`/]+)\/?`\s*\|\s*([^|]+)\|/)
      if (!match) continue
      const folder = match[1].trim()
      const description = match[2].trim()
      if (folder && description) map.set(folder.toLowerCase(), description)
    }
  } catch {
    // ignore
  }
  return map
}

function toolIdFor(name: string, used: Set<string>): string {
  let id = slugify(name).toLowerCase()
  if (!/^[a-z0-9_-]+$/.test(id)) id = `tool-${Date.now().toString(36)}`
  if (!used.has(id)) {
    used.add(id)
    return id
  }
  let i = 2
  while (used.has(`${id}-${i}`)) i += 1
  const next = `${id}-${i}`
  used.add(next)
  return next
}

export function discoverToolsInRoot(scanRoot: string): DiscoveredTool[] {
  const root = path.resolve(scanRoot)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return []

  const readme = loadReadmeDescriptions(root)
  const discovered: DiscoveredTool[] = []
  const usedIds = new Set<string>()

  for (const folderName of listImmediateDirs(root)) {
    const toolDir = path.join(root, folderName)
    const candidates = walkCandidates(toolDir)
    const primary = pickPrimary(candidates, folderName)
    if (!primary) continue

    const extras = companionCandidates(folderName, primary, candidates)
    const selected = [primary, ...extras]

    for (const candidate of selected) {
      const displayName =
        candidate === primary ? folderName : candidate.basename.replace(/\.exe$/i, '')
      const id = toolIdFor(displayName, usedIds)
      const readmeDesc = readme.get(folderName.toLowerCase())
      const toolMeta = loadToolMeta(toolDir, folderName)
      const primaryDesc =
        toolMeta.description || readmeDesc || `Auto-scanned from ${folderName}`
      const description =
        candidate === primary
          ? primaryDesc
          : `${toolMeta.description || readmeDesc || folderName} · ${candidate.basename}`

      discovered.push({
        id,
        name: displayName,
        command: candidate.absolutePath,
        description,
        group: toolMeta.group,
        tags: ['auto-scan', folderName.toLowerCase()],
        folder: folderName,
        scanRoot: root
      })
    }
  }

  return discovered
}

export function discoverTools(scanRoots: string[]): {
  tools: DiscoveredTool[]
  missingRoots: string[]
} {
  const tools: DiscoveredTool[] = []
  const missingRoots: string[] = []
  const usedIds = new Set<string>()

  for (const root of scanRoots) {
    const trimmed = root.trim()
    if (!trimmed) continue
    const resolved = path.resolve(trimmed)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      missingRoots.push(resolved)
      continue
    }
    for (const tool of discoverToolsInRoot(resolved)) {
      // Keep original id when unique across roots; otherwise allocate a sibling id.
      let id = tool.id
      if (usedIds.has(id)) id = toolIdFor(tool.name, usedIds)
      else usedIds.add(id)
      tools.push({ ...tool, id })
    }
  }

  return { tools, missingRoots }
}

type StoredRegistry = {
  version: number
  updatedAt: string
  tools: CliTool[]
}

/**
 * Merge auto-scanned tools into the registry.
 * - New ids are inserted (enabled).
 * - Existing auto-scan / same-id tools refresh `command` + empty description.
 * - Manually curated fields (args/cwd/enabled/tags beyond auto) are preserved when possible.
 */
export function mergeDiscoveredTools(
  registry: StoredRegistry,
  discovered: DiscoveredTool[]
): { registry: StoredRegistry; added: number; updated: number; skipped: number } {
  let next = registry
  let added = 0
  let updated = 0
  let skipped = 0

  const byId = new Map(registry.tools.map((tool) => [tool.id, tool]))
  const byCommand = new Map(
    registry.tools.map((tool) => [normalizeCommandKey(tool.command), tool])
  )

  for (const item of discovered) {
    const existing =
      byId.get(item.id) ||
      byCommand.get(normalizeCommandKey(item.command)) ||
      registry.tools.find(
        (tool) =>
          tool.name.toLowerCase() === item.name.toLowerCase() &&
          tool.tags.includes('auto-scan')
      )

    if (!existing) {
      next = upsertTool(next, {
        id: item.id,
        name: item.name,
        command: item.command,
        description: item.description,
        group: item.group,
        tags: item.tags,
        enabled: true
      })
      added += 1
      continue
    }

    const sameCommand = normalizeCommandKey(existing.command) === normalizeCommandKey(item.command)
    const shouldRefreshDescription =
      !existing.description.trim() ||
      existing.description.startsWith('Auto-scanned from') ||
      existing.tags.includes('auto-scan')
    const discoveredGroup = item.group.trim()
    const mergedGroup = discoveredGroup || existing.group || ''
    const shouldRefreshGroup =
      Boolean(discoveredGroup) && discoveredGroup !== (existing.group || '').trim()

    if (sameCommand && !shouldRefreshDescription && !shouldRefreshGroup) {
      skipped += 1
      continue
    }

    const mergedTags = Array.from(new Set([...existing.tags, ...item.tags]))
    next = upsertTool(next, {
      id: existing.id,
      name: existing.name,
      command: item.command,
      args: existing.args,
      cwd: existing.cwd,
      description: shouldRefreshDescription ? item.description : existing.description,
      group: mergedGroup,
      tags: mergedTags,
      enabled: existing.enabled
    })
    updated += 1
  }

  return { registry: next, added, updated, skipped }
}

function normalizeCommandKey(command: string): string {
  return path.normalize(command.trim()).toLowerCase()
}

export function scanAndMerge(
  registry: StoredRegistry,
  scanRoots: string[]
): { registry: StoredRegistry; summary: ScanSummary } {
  const { tools, missingRoots } = discoverTools(scanRoots)
  const merged = mergeDiscoveredTools(registry, tools)
  return {
    registry: merged.registry,
    summary: {
      scanRoots: scanRoots.map((root) => path.resolve(root.trim())).filter(Boolean),
      discovered: tools.length,
      added: merged.added,
      updated: merged.updated,
      skipped: merged.skipped,
      missingRoots,
      tools
    }
  }
}
