import path from 'node:path'
import { defaultConfig, writeConfig } from '../src/config'
import { parseRegistryText, resolveRegistryPath, writeRegistry } from '../src/registry'
import { scanAndMerge } from '../src/scan'

const scanRoot = process.argv[2] || 'D:\\fm\\工具\\CLI'
const registryPath = resolveRegistryPath()
const configPath = path.join(path.dirname(registryPath), 'config.json')

writeConfig(
  {
    ...defaultConfig(),
    scanRoots: [scanRoot],
    autoScanOnStart: true
  },
  configPath
)

const merged = scanAndMerge(parseRegistryText(''), [scanRoot])
writeRegistry(merged.registry, registryPath)

console.log(
  JSON.stringify(
    {
      registryPath,
      configPath,
      scanRoot,
      discovered: merged.summary.discovered,
      added: merged.summary.added,
      sample: merged.summary.tools.slice(0, 5).map((tool) => ({
        id: tool.id,
        command: tool.command,
        description: tool.description
      })),
      imagemagick: merged.summary.tools.find((tool) => tool.id === 'imagemagick'),
      jdupes: merged.summary.tools.find((tool) => tool.id === 'jdupes')
    },
    null,
    2
  )
)
