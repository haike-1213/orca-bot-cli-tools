import fs from 'node:fs'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readConfig, resolveConfigPath, setScanRoots, writeConfig } from './config'
import type { ProbeResult, RegistryState } from './protocol'
import {
  readRegistry,
  removeTool,
  resolveRegistryPath,
  setToolEnabled,
  toPublicState,
  upsertTool,
  writeRegistry
} from './registry'
import { scanAndMerge } from './scan'
import { checkSelfUpdate, updateSelfPlugin } from './self-update'

const UPDATE_NOTIFIED_KEY = 'updateNotifiedVersion'
const AUTO_SCAN_DONE_KEY = 'autoScanDoneOnce'

/** Orca validates panel RPC answers with z.json(); `undefined` fields are rejected. */
function asPluginJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function loadState(): RegistryState {
  const registryPath = resolveRegistryPath()
  return toPublicState(readRegistry(registryPath), registryPath)
}

function persistAndBroadcast(
  orca: OrcaWorkerApi,
  mutate: (current: ReturnType<typeof readRegistry>) => ReturnType<typeof readRegistry>
): RegistryState {
  const registryPath = resolveRegistryPath()
  const next = writeRegistry(mutate(readRegistry(registryPath)), registryPath)
  const state = toPublicState(next, registryPath)
  orca.panels.post('cliTools.changed', asPluginJson(state))
  void updateStatusBar(orca, state)
  return state
}

async function updateStatusBar(orca: OrcaWorkerApi, state: RegistryState): Promise<void> {
  const enabled = state.tools.filter((tool) => tool.enabled).length
  const total = state.tools.length
  try {
    await orca.host.call('statusBar.update', {
      id: 'bot-cli-tools',
      text: total ? `CLI ${enabled}/${total}` : 'CLI',
      tooltip: total
        ? `Bot CLI 工具：${enabled} 个启用 / 共 ${total} 个\n扫描目录：${state.scanRoots.join('; ')}\n${state.registryPath}`
        : `尚未注册 CLI 工具\n扫描目录：${state.scanRoots.join('; ')}\n${state.registryPath}`,
      visible: true
    })
  } catch {
    // optional
  }
}

async function notify(orca: OrcaWorkerApi, title: string, body: string): Promise<void> {
  try {
    await orca.host.call('notifications.show', { title, body })
  } catch {
    // optional
  }
}

function probeCommand(command: string): { ok: boolean; detail: string } {
  const trimmed = command.trim()
  if (!trimmed) return { ok: false, detail: '命令为空' }

  if (path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    try {
      const stat = fs.statSync(trimmed)
      if (stat.isFile() || stat.isSymbolicLink()) {
        return { ok: true, detail: '路径存在' }
      }
      if (stat.isDirectory()) {
        return { ok: false, detail: '指向的是目录，不是可执行文件' }
      }
    } catch {
      return { ok: false, detail: '绝对路径不存在' }
    }
  }

  return { ok: true, detail: '将按 PATH / shell 解析（未验证是否在 PATH 中）' }
}

function runScan(orca: OrcaWorkerApi, scanRoots?: string[]): {
  state: RegistryState
  summary: ReturnType<typeof scanAndMerge>['summary']
} {
  const registryPath = resolveRegistryPath()
  const configPath = resolveConfigPath()
  const config = readConfig(configPath)
  const roots = (scanRoots?.length ? scanRoots : config.scanRoots).map((root) => root.trim()).filter(Boolean)
  const result = scanAndMerge(readRegistry(registryPath), roots)
  const next = writeRegistry(result.registry, registryPath)
  // Ensure config file exists so the path is editable/visible.
  writeConfig({ ...config, scanRoots: config.scanRoots }, configPath)
  const state = toPublicState(next, registryPath)
  orca.panels.post('cliTools.changed', asPluginJson(state))
  void updateStatusBar(orca, state)
  return { state, summary: result.summary }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('cliTools.getState', async () => asPluginJson(loadState()))

  orca.panels.handle('cliTools.upsert', async (input) =>
    asPluginJson(persistAndBroadcast(orca, (current) => upsertTool(current, input)))
  )

  orca.panels.handle('cliTools.remove', async ({ id }) =>
    asPluginJson(persistAndBroadcast(orca, (current) => removeTool(current, id)))
  )

  orca.panels.handle('cliTools.setEnabled', async ({ id, enabled }) =>
    asPluginJson(persistAndBroadcast(orca, (current) => setToolEnabled(current, id, enabled)))
  )

  orca.panels.handle('cliTools.setScanRoots', async (input) => {
    const configPath = resolveConfigPath()
    setScanRoots(input.scanRoots ?? [], {
      autoScanOnStart: input.autoScanOnStart,
      configPath
    })
    // Rewrite skill hint so scan roots stay visible even before next registry write.
    const registryPath = resolveRegistryPath()
    writeRegistry(readRegistry(registryPath), registryPath)
    const state = loadState()
    orca.panels.post('cliTools.changed', asPluginJson(state))
    void updateStatusBar(orca, state)
    return asPluginJson(state)
  })

  orca.panels.handle('cliTools.scanRoots', async (input = {}) => {
    const result = runScan(orca, input.scanRoots)
    const { summary } = result
    void notify(
      orca,
      'Bot CLI 目录扫描完成',
      `发现 ${summary.discovered}，新增 ${summary.added}，更新 ${summary.updated}` +
        (summary.missingRoots.length ? `；缺失目录 ${summary.missingRoots.length}` : '')
    )
    return asPluginJson(result)
  })

  orca.panels.handle('cliTools.probe', async (input = {}) => {
    const state = loadState()
    const targets = input.id
      ? state.tools.filter((tool) => tool.id === input.id)
      : state.tools
    const results: ProbeResult[] = targets.map((tool) => {
      const probed = probeCommand(tool.command)
      return {
        id: tool.id,
        command: tool.command,
        ok: probed.ok,
        detail: probed.detail
      }
    })
    return asPluginJson({ results })
  })

  orca.panels.handle('cliTools.updatePlugin', async () => {
    const result = await updateSelfPlugin()
    if (result.ok) {
      void notify(orca, 'Bot CLI 工具已更新', result.message)
      if (result.status === 'updated' && result.version) {
        await orca.storage.set(UPDATE_NOTIFIED_KEY, result.version)
      }
    }
    return asPluginJson(result)
  })

  orca.panels.handle('cliTools.checkUpdate', async () => asPluginJson(await checkSelfUpdate()))

  async function maybeNotifyUpdateAvailable(): Promise<void> {
    try {
      const check = await checkSelfUpdate()
      if (!check.ok || !check.available || !check.latestVersion) return
      const already = await orca.storage.get(UPDATE_NOTIFIED_KEY)
      if (already === check.latestVersion) return
      await orca.storage.set(UPDATE_NOTIFIED_KEY, check.latestVersion)
      void notify(
        orca,
        'Bot CLI 工具有新版本',
        `${check.message}\n打开面板点「更新插件」即可升级。`
      )
    } catch {
      // optional
    }
  }

  async function maybeAutoScan(): Promise<void> {
    try {
      const config = readConfig()
      if (!config.autoScanOnStart) return
      const already = await orca.storage.get(AUTO_SCAN_DONE_KEY)
      const registry = readRegistry()
      // Auto-scan when empty, or once after enabling the feature.
      if (registry.tools.length > 0 && already === '1') return
      const result = runScan(orca)
      await orca.storage.set(AUTO_SCAN_DONE_KEY, '1')
      if (result.summary.added > 0) {
        void notify(
          orca,
          '已自动扫描 CLI 目录',
          `从 ${result.summary.scanRoots.join('; ')} 新增 ${result.summary.added} 个工具`
        )
      }
    } catch {
      // optional
    }
  }

  try {
    void updateStatusBar(orca, loadState())
  } catch {
    // registry may be missing on first launch
  }
  void maybeNotifyUpdateAvailable()
  void maybeAutoScan()
}
