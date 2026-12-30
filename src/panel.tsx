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
const draftTags = atom('')
const draftEnabled = atom(true)

function resetForm(): void {
  set(formOpen, false)
  set(editingId, null)
  set(draftId, '')
  set(draftName, '')
  set(draftCommand, '')
  set(draftArgs, '')
  set(draftCwd, '')
  set(draftDescription, '')
  set(draftTags, '')
  set(draftEnabled, true)
}

function beginCreate(): void {
  resetForm()
  set(formOpen, true)
  set(draftEnabled, true)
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

async function refreshState(): Promise<void> {
  set(loading, true)
  set(error, null)
  try {
    const next = await plugin.request('cliTools.getState')
    set(state, next)
  } catch (err) {
    set(error, err instanceof Error ? err.message : String(err))
  } finally {
    set(loading, false)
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
  const busy = read(loading) || read(saving) || read(probing) || isUpdatingPlugin
  const tools = snapshot?.tools ?? []
  const enabledCount = tools.filter((tool) => tool.enabled).length

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={3}>Bot CLI 工具</Heading>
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
            点「添加工具」，填入可执行文件路径或 PATH 命令名。保存后 Bot 即可读取注册表。
          </Callout>
        ) : null}

        {tools.map((tool) => {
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
                  <Button size="xs" variant="ghost" disabled={busy} onPress={() => void toggleEnabled(tool)}>
                    {tool.enabled ? '停用' : '启用'}
                  </Button>
                  <Button size="xs" variant="ghost" disabled={busy} onPress={() => void probeTools(tool.id)}>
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
