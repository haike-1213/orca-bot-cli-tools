import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Checkbox,
  Heading,
  IconButton,
  Input,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  Textarea,
  update,
  type PanelContext
} from 'orca'
import type { CliTool, ProbeResult, RegistryState } from './protocol'

const state = atom<RegistryState | null>(null)
const loading = atom(false)
const saving = atom(false)
const probing = atom(false)
const updatingPlugin = atom(false)
const updateCheckLoading = atom(false)
const updateCheck = atom<{
  available: boolean
  currentVersion: string
  latestVersion: string | null
  message: string
} | null>(null)
const error = atom<string | null>(null)
const notice = atom<string | null>(null)
const probes = atom<Record<string, ProbeResult>>({})

const formOpen = atom(false)
const editingId = atom<string | null>(null)
const draftId = atom('')
const draftName = atom('')
const draftCommand = atom('')
const draftArgs = atom('')
const draftCwd = atom('')
const draftDescription = atom('')
const draftGroup = atom('')
const draftTags = atom('')
const draftEnabled = atom(true)
const scanning = atom(false)
const draftScanRoots = atom('D:\\fm\\工具\\CLI')
const draftAutoScanOnStart = atom(true)
const settingsOpen = atom(false)
/** null = group tiles home; otherwise drill into that group. */
const selectedGroup = atom<string | null>(null)
const UNGROUPED_LABEL = '未分组'

function resetForm(): void {
  set(formOpen, false)
  set(editingId, null)
  set(draftId, '')
  set(draftName, '')
  set(draftCommand, '')
  set(draftArgs, '')
  set(draftCwd, '')
  set(draftDescription, '')
  set(draftGroup, '')
  set(draftTags, '')
  set(draftEnabled, true)
}

function beginCreate(): void {
  resetForm()
  set(formOpen, true)
  set(draftEnabled, true)
  const group = read(selectedGroup)
  if (group && group !== UNGROUPED_LABEL) set(draftGroup, group)
}

function openGroup(group: string): void {
  resetForm()
  set(settingsOpen, false)
  set(selectedGroup, group)
}

function backToGroups(): void {
  resetForm()
  set(selectedGroup, null)
}

function beginEdit(tool: CliTool): void {
  set(formOpen, true)
  set(editingId, tool.id)
  set(draftId, tool.id)
  set(draftName, tool.name)
  set(draftCommand, tool.command)
  set(draftArgs, tool.args.join(' '))
  set(draftCwd, tool.cwd ?? '')
  set(draftDescription, tool.description)
  set(draftGroup, tool.group || '')
  set(draftTags, tool.tags.join(', '))
  set(draftEnabled, tool.enabled)
}

function parseArgs(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function parseTags(text: string): string[] {
  return text
    .split(/[,，]/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function groupTools(tools: CliTool[]): Array<{ group: string; tools: CliTool[] }> {
  const buckets = new Map<string, CliTool[]>()
  for (const tool of tools) {
    const key = tool.group?.trim() || UNGROUPED_LABEL
    const list = buckets.get(key)
    if (list) list.push(tool)
    else buckets.set(key, [tool])
  }
  const named = Array.from(buckets.entries())
    .filter(([group]) => group !== UNGROUPED_LABEL)
    .sort(([a], [b]) => a.localeCompare(b, 'zh-CN'))
  const ungrouped = buckets.get(UNGROUPED_LABEL)
  const sections = named.map(([group, items]) => ({ group, tools: items }))
  if (ungrouped?.length) sections.push({ group: UNGROUPED_LABEL, tools: ungrouped })
  return sections
}

function syncSettingsDraft(snapshot: RegistryState): void {
  set(draftScanRoots, snapshot.scanRoots.join('\n'))
  set(draftAutoScanOnStart, snapshot.autoScanOnStart)
}

async function refreshState(): Promise<void> {
  set(loading, true)
  set(error, null)
  try {
    const next = await plugin.request('cliTools.getState')
    set(state, next)
    syncSettingsDraft(next)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(loading, false)
  }
}

function parseScanRoots(text: string): string[] {
  return text
    .split(/\r?\n|;|；/)
    .map((part) => part.trim())
    .filter(Boolean)
}

async function saveScanSettings(): Promise<void> {
  const roots = parseScanRoots(read(draftScanRoots))
  if (!roots.length) {
    set(error, '至少配置一个扫描目录')
    return
  }
  set(saving, true)
  set(error, null)
  set(notice, null)
  try {
    const next = await plugin.request('cliTools.setScanRoots', {
      scanRoots: roots,
      autoScanOnStart: read(draftAutoScanOnStart)
    })
    set(state, next)
    syncSettingsDraft(next)
    set(notice, '已保存扫描目录配置')
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(saving, false)
  }
}

async function scanConfiguredRoots(): Promise<void> {
  set(scanning, true)
  set(error, null)
  set(notice, null)
  try {
    // Persist draft roots first so scan uses the visible config.
    const roots = parseScanRoots(read(draftScanRoots))
    if (roots.length) {
      await plugin.request('cliTools.setScanRoots', {
        scanRoots: roots,
        autoScanOnStart: read(draftAutoScanOnStart)
      })
    }
    const result = await plugin.request('cliTools.scanRoots', {
      ...(roots.length ? { scanRoots: roots } : {})
    })
    set(state, result.state)
    syncSettingsDraft(result.state)
    const missing = result.summary.missingRoots.length
      ? `；缺失 ${result.summary.missingRoots.length} 个目录`
      : ''
    set(
      notice,
      `扫描完成：发现 ${result.summary.discovered}，新增 ${result.summary.added}，更新 ${result.summary.updated}，跳过 ${result.summary.skipped}${missing}`
    )
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(scanning, false)
  }
}

async function checkPluginUpdate(options: { quiet?: boolean } = {}): Promise<void> {
  set(updateCheckLoading, true)
  try {
    const result = await plugin.request('cliTools.checkUpdate')
    set(updateCheck, {
      available: result.available,
      currentVersion: result.currentVersion,
      latestVersion: result.latestVersion,
      message: result.message
    })
    if (!options.quiet && result.ok && !result.available) {
      set(notice, result.message)
    }
    if (!options.quiet && !result.ok && result.message) {
      set(error, result.message)
    }
  } catch (err) {
    if (!options.quiet) {
      set(error, err instanceof Error ? err.message : String(err))
    }
  } finally {
    set(updateCheckLoading, false)
  }
}

async function updatePlugin(): Promise<void> {
  set(updatingPlugin, true)
  set(error, null)
  set(notice, null)
  try {
    const result = await plugin.request('cliTools.updatePlugin')
    if (result.ok) {
      set(notice, result.message)
      await checkPluginUpdate({ quiet: true })
    } else {
      set(error, result.message)
    }
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(updatingPlugin, false)
  }
}

async function saveTool(): Promise<void> {
  const name = read(draftName).trim()
  const command = read(draftCommand).trim()
  if (!name || !command) {
    set(error, '名称和命令/路径都必填')
    return
  }

  set(saving, true)
  set(error, null)
  set(notice, null)
  try {
    const id = read(editingId) || read(draftId).trim() || undefined
    const next = await plugin.request('cliTools.upsert', {
      ...(id ? { id } : {}),
      name,
      command,
      args: parseArgs(read(draftArgs)),
      cwd: read(draftCwd).trim() || null,
      description: read(draftDescription).trim(),
      group: read(draftGroup).trim(),
      tags: parseTags(read(draftTags)),
      enabled: read(draftEnabled)
    })
    set(state, next)
    resetForm()
    set(notice, `已保存 ${name}`)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(saving, false)
  }
}

async function removeTool(id: string, name: string): Promise<void> {
  set(saving, true)
  set(error, null)
  set(notice, null)
  try {
    const next = await plugin.request('cliTools.remove', { id })
    set(state, next)
    if (read(editingId) === id) resetForm()
    set(notice, `已删除 ${name}`)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(saving, false)
  }
}

async function toggleEnabled(tool: CliTool): Promise<void> {
  set(saving, true)
  set(error, null)
  try {
    const next = await plugin.request('cliTools.setEnabled', {
      id: tool.id,
      enabled: !tool.enabled
    })
    set(state, next)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(saving, false)
  }
}

async function probeTools(id?: string): Promise<void> {
  set(probing, true)
  set(error, null)
  try {
    const result = await plugin.request('cliTools.probe', id ? { id } : {})
    update(probes, (current) => {
      const next = { ...current }
      for (const item of result.results) next[item.id] = item
      return next
    })
    set(notice, id ? '已探测该工具' : `已探测 ${result.results.length} 个工具`)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(probing, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('cliTools.changed', (payload) => {
      set(state, payload)
    })
  )
  const updateTimer = setInterval(() => {
    void checkPluginUpdate({ quiet: true })
  }, 6 * 60 * 60_000)
  ctx.subscriptions.push({
    dispose: () => clearInterval(updateTimer)
  })
  void refreshState()
  void checkPluginUpdate({ quiet: true })
}

export default function Panel() {
  const snapshot = read(state)
  const isUpdatingPlugin = read(updatingPlugin)
  const pluginUpdate = read(updateCheck)
  const isUpdateCheckLoading = read(updateCheckLoading)
  const busy =
    read(loading) || read(saving) || read(probing) || read(scanning) || isUpdatingPlugin
  const tools = snapshot?.tools ?? []
  const enabledCount = tools.filter((tool) => tool.enabled).length
  const sections = groupTools(tools)
  const activeGroup = read(selectedGroup)
  const activeSection = activeGroup
    ? sections.find((section) => section.group === activeGroup) || null
    : null
  const detailTools = activeSection?.tools ?? []

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          {activeGroup ? (
            <Button size="xs" variant="ghost" disabled={busy} onPress={backToGroups}>
              ← 分组
            </Button>
          ) : null}
          <Heading level={3}>{activeGroup ? activeGroup : 'Bot CLI 工具'}</Heading>
          {pluginUpdate?.available ? (
            <Badge tone="warning">新版本 {pluginUpdate.latestVersion}</Badge>
          ) : pluginUpdate?.currentVersion ? (
            <Badge tone="neutral">v{pluginUpdate.currentVersion}</Badge>
          ) : null}
        </Row>
        <Row gap="xs" align="center">
          {busy ? <Spinner label="处理中" labelHidden={true} /> : null}
          <IconButton
            icon="download"
            label="更新插件"
            tooltip={
              pluginUpdate?.available
                ? `${pluginUpdate.message}；点击立即更新`
                : isUpdateCheckLoading
                  ? '正在检查更新…'
                  : pluginUpdate?.message || '运行 orca plugin update，从原安装源拉取最新版'
            }
            size="sm"
            disabled={busy}
            onPress={() => void updatePlugin()}
          />
          <Button size="xs" variant="ghost" disabled={busy} onPress={() => void refreshState()}>
            刷新
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onPress={() => set(settingsOpen, !read(settingsOpen))}
          >
            扫描设置
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onPress={() => void scanConfiguredRoots()}>
            {read(scanning) ? '扫描中…' : '扫描目录'}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy || !tools.length} onPress={() => void probeTools()}>
            探测全部
          </Button>
          <Button size="xs" variant="solid" tone="accent" disabled={busy} onPress={beginCreate}>
            添加工具
          </Button>
        </Row>
      </Row>

      {pluginUpdate?.available ? (
        <Callout tone="warning" title={`有新版本 ${pluginUpdate.latestVersion}`} icon="download">
          <Stack gap="xs">
            <Text size="sm">
              当前 {pluginUpdate.currentVersion}，可一键更新到 {pluginUpdate.latestVersion}。
            </Text>
            <Button size="sm" icon="download" disabled={busy} onPress={() => void updatePlugin()}>
              {isUpdatingPlugin ? '更新中…' : '立即更新'}
            </Button>
          </Stack>
        </Callout>
      ) : null}

      {snapshot ? (
        <Box background="card" padding="md" radius="md" border gap="xs">
          <Text size="xs" muted>
            注册表：{snapshot.registryPath}
          </Text>
          <Text size="xs" muted>
            启用 {enabledCount} / 共 {tools.length} · Agent 提示：{snapshot.skillHintPath}
          </Text>
          <Text size="xs" muted>
            扫描目录：{snapshot.scanRoots.join(' ； ')}
            {snapshot.autoScanOnStart ? ' · 启动自动扫描' : ''}
          </Text>
        </Box>
      ) : null}

      {read(settingsOpen) ? (
        <Box background="card" padding="md" radius="md" border gap="sm">
          <Text weight="semibold">扫描目录（可配置）</Text>
          <Text size="xs" muted>
            每个扫描根下的一级子目录视为一个 CLI；自动识别 exe/cmd 并写入注册表，供 Agent 直接使用。
          </Text>
          <Textarea
            label="扫描根目录（每行一个）"
            value={read(draftScanRoots)}
            rows={3}
            placeholder={'D:\\fm\\工具\\CLI'}
            disabled={busy}
            onChange={(value) => set(draftScanRoots, value)}
          />
          <Checkbox
            label="启动时自动扫描（注册表为空或首次启用时）"
            checked={read(draftAutoScanOnStart)}
            disabled={busy}
            onChange={(checked) => set(draftAutoScanOnStart, checked)}
          />
          <Row gap="xs">
            <Button disabled={busy} onPress={() => void saveScanSettings()}>
              保存配置
            </Button>
            <Button disabled={busy} onPress={() => void scanConfiguredRoots()}>
              {read(scanning) ? '扫描中…' : '立即扫描'}
            </Button>
            <Button variant="ghost" disabled={busy} onPress={() => set(settingsOpen, false)}>
              收起
            </Button>
          </Row>
        </Box>
      ) : null}

      {read(formOpen) ? (
        <Box background="card" padding="md" radius="md" border gap="sm">
          <Text weight="semibold">{read(editingId) ? '编辑工具' : '添加工具'}</Text>
          <Input
            label="名称"
            value={read(draftName)}
            placeholder="例如 jq / investoday"
            disabled={busy}
            onChange={(value) => set(draftName, value)}
          />
          {!read(editingId) ? (
            <Input
              label="ID（可选）"
              value={read(draftId)}
              placeholder="默认由名称生成，如 jq"
              disabled={busy}
              onChange={(value) => set(draftId, value)}
            />
          ) : (
            <Text size="xs" muted>
              ID：{read(editingId)}
            </Text>
          )}
          <Input
            label="命令 / 绝对路径"
            value={read(draftCommand)}
            placeholder="C:\tools\jq.exe 或 PATH 上的命令名"
            disabled={busy}
            onChange={(value) => set(draftCommand, value)}
          />
          <Input
            label="默认参数（空格分隔）"
            value={read(draftArgs)}
            placeholder="-r --color"
            disabled={busy}
            onChange={(value) => set(draftArgs, value)}
          />
          <Input
            label="工作目录（可选）"
            value={read(draftCwd)}
            placeholder="留空则用当前工作区"
            disabled={busy}
            onChange={(value) => set(draftCwd, value)}
          />
          <Input
            label="分组"
            value={read(draftGroup)}
            placeholder="例如 浏览器与抓取 / 音视频与媒体"
            disabled={busy}
            onChange={(value) => set(draftGroup, value)}
          />
          <Input
            label="标签（逗号分隔）"
            value={read(draftTags)}
            placeholder="json, finance"
            disabled={busy}
            onChange={(value) => set(draftTags, value)}
          />
          <Textarea
            label="说明"
            value={read(draftDescription)}
            rows={3}
            placeholder="Bot 何时该用这个工具、常用子命令等"
            disabled={busy}
            onChange={(value) => set(draftDescription, value)}
          />
          <Checkbox
            label="启用（Bot 默认只看启用项）"
            checked={read(draftEnabled)}
            disabled={busy}
            onChange={(checked) => set(draftEnabled, checked)}
          />
          <Row gap="xs">
            <Button disabled={busy} onPress={() => void saveTool()}>
              {read(saving) ? '保存中…' : '保存'}
            </Button>
            <Button variant="ghost" disabled={busy} onPress={resetForm}>
              取消
            </Button>
          </Row>
        </Box>
      ) : null}

      <Stack gap="sm">
        {tools.length === 0 && !read(loading) ? (
          <Callout tone="neutral" title="还没有工具" icon="info">
            点「扫描目录」自动识别配置目录（默认 D:\fm\工具\CLI）下的 CLI；或手动「添加工具」。保存后 Bot
            即可读取注册表。
          </Callout>
        ) : null}

        {!activeGroup && tools.length ? (
          <Stack gap="sm">
            <Text size="xs" muted>
              点击方块进入该分组；工具列表默认不展开。
            </Text>
            <Box columns={2} gap="sm">
              {sections.map((section) => {
                const enabledInGroup = section.tools.filter((tool) => tool.enabled).length
                return (
                  <Box
                    key={section.group}
                    background="card"
                    padding="md"
                    radius="md"
                    border
                    gap="sm"
                    minHeight={96}
                  >
                    <Stack gap="xs">
                      <Text weight="semibold">{section.group}</Text>
                      <Text size="xs" muted>
                        {section.tools.length} 个工具 · 启用 {enabledInGroup}
                      </Text>
                      <Button size="sm" disabled={busy} onPress={() => openGroup(section.group)}>
                        进入分组
                      </Button>
                    </Stack>
                  </Box>
                )
              })}
            </Box>
          </Stack>
        ) : null}

        {activeGroup ? (
          <Stack gap="sm">
            <Row justify="between" align="center">
              <Text size="xs" muted>
                {detailTools.length} 个工具
              </Text>
              <Button size="xs" variant="ghost" disabled={busy} onPress={backToGroups}>
                返回分组首页
              </Button>
            </Row>
            {detailTools.length === 0 ? (
              <Callout tone="neutral" title="该分组暂无工具" icon="info">
                可能已被删除或改组。点「返回分组首页」重新选择。
              </Callout>
            ) : null}
            {detailTools.map((tool) => {
              const probe = read(probes)[tool.id]
              return (
                <Box key={tool.id} background="card" padding="md" radius="md" border gap="sm">
                  <Row justify="between" align="start" gap="sm">
                    <Stack gap="xs">
                      <Row gap="xs" align="center">
                        <Text weight="semibold">{tool.name}</Text>
                        <Badge tone={tool.enabled ? 'success' : 'neutral'}>
                          {tool.enabled ? '启用' : '停用'}
                        </Badge>
                        {probe ? (
                          <Badge tone={probe.ok ? 'success' : 'danger'}>
                            {probe.ok ? '可达' : '异常'}
                          </Badge>
                        ) : null}
                      </Row>
                      <Text size="xs" muted>
                        {tool.id} · {tool.command}
                        {tool.args.length ? ` ${tool.args.join(' ')}` : ''}
                      </Text>
                      {tool.description ? <Text size="xs">{tool.description}</Text> : null}
                      {tool.tags.length ? (
                        <Text size="xs" muted>
                          标签：{tool.tags.join(', ')}
                        </Text>
                      ) : null}
                      {tool.cwd ? (
                        <Text size="xs" muted>
                          cwd：{tool.cwd}
                        </Text>
                      ) : null}
                      {probe ? (
                        <Text size="xs" muted>
                          探测：{probe.detail}
                        </Text>
                      ) : null}
                    </Stack>
                    <Stack gap="xs">
                      <Button size="xs" variant="ghost" disabled={busy} onPress={() => beginEdit(tool)}>
                        编辑
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onPress={() => void toggleEnabled(tool)}
                      >
                        {tool.enabled ? '停用' : '启用'}
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onPress={() => void probeTools(tool.id)}
                      >
                        探测
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onPress={() => void removeTool(tool.id, tool.name)}
                      >
                        删除
                      </Button>
                    </Stack>
                  </Row>
                </Box>
              )
            })}
          </Stack>
        ) : null}
      </Stack>

      {read(error) ? (
        <Callout tone="danger" title="出错了" icon="error">
          {read(error)}
        </Callout>
      ) : null}
      {read(notice) ? (
        <Callout tone="success" title="完成" icon="check">
          {read(notice)}
        </Callout>
      ) : null}
    </Stack>
  )
}
