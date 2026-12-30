import { defineCheck, type MockRequests } from 'orca/testing'
import type { RegistryState } from './protocol'

const state: RegistryState = {
  registryPath: 'C:/Users/demo/.bot-cli-tools/registry.json',
  skillHintPath: 'C:/Users/demo/.bot-cli-tools/FOR_AGENTS.md',
  version: 1,
  updatedAt: '2026-12-31T00:00:00.000Z',
  tools: [
    {
      id: 'jq',
      name: 'jq',
      command: 'C:/tools/jq.exe',
      args: [],
      cwd: null,
      description: 'JSON 处理',
      tags: ['json'],
      enabled: true,
      updatedAt: '2026-12-31T00:00:00.000Z'
    },
    {
      id: 'ffmpeg',
      name: 'ffmpeg',
      command: 'ffmpeg',
      args: ['-hide_banner'],
      cwd: null,
      description: '音视频转换',
      tags: ['media'],
      enabled: false,
      updatedAt: '2026-12-31T00:00:00.000Z'
    }
  ]
}

const requests: MockRequests = {
  'cliTools.getState': state,
  'cliTools.probe': {
    results: [
      { id: 'jq', command: state.tools[0].command, ok: true, detail: '路径存在' },
      { id: 'ffmpeg', command: 'ffmpeg', ok: true, detail: '将按 PATH / shell 解析（未验证是否在 PATH 中）' }
    ]
  },
  'cliTools.checkUpdate': {
    ok: true,
    available: false,
    currentVersion: '0.1.1',
    latestVersion: '0.1.1',
    pluginKey: 'local.bot-cli-tools',
    message: '已是最新 0.1.1',
    checkedAt: 0
  }
}

export default defineCheck({
  panel: 'bot-cli-tools',
  requests
})
