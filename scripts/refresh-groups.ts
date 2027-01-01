import { readRegistry, resolveRegistryPath, writeRegistry } from '../src/registry'
import { scanAndMerge } from '../src/scan'

const scanRoot = process.argv[2] || 'D:\\fm\\工具\\CLI'
const registryPath = resolveRegistryPath()
const current = readRegistry(registryPath)
const merged = scanAndMerge(current, [scanRoot])
const written = writeRegistry(merged.registry, registryPath)
const groups = Array.from(
  new Set(written.tools.map((tool) => tool.group.trim() || '未分组'))
).sort((a, b) => a.localeCompare(b, 'zh-CN'))

console.log(
  JSON.stringify(
    {
      registryPath,
      discovered: merged.summary.discovered,
      added: merged.summary.added,
      updated: merged.summary.updated,
      skipped: merged.summary.skipped,
      total: written.tools.length,
      withGroup: written.tools.filter((tool) => tool.group.trim()).length,
      groups,
      sample: written.tools
        .filter((tool) => ['agent-browser', 'ffmpeg', 'jq'].includes(tool.id))
        .map((tool) => ({ id: tool.id, group: tool.group, description: tool.description }))
    },
    null,
    2
  )
)
