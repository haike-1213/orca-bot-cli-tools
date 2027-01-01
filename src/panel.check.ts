import { defineCheck, type MockRequests } from 'orca/testing'
import type { RegistryState } from './protocol'

const state: RegistryState = {
  registryPath: 'C:/Users/demo/.bot-cli-tools/registry.json',
  skillHintPath: 'C:/Users/demo/.bot-cli-tools/FOR_AGENTS.md',
  configPath: 'C:/Users/demo/.bot-cli-tools/config.json',
  scanRoots: ['D:/fm/工具/CLI'],
  autoScanOnStart: true,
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
      group: '数据与结构化',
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
      group: '音视频与媒体',
      tags: ['media'],
      enabled: false,
      updatedAt: '2026-12-31T00:00:00.000Z'
    }
  ]
}

const requests: MockRequests = {
  'cliTools.getState': state,
  'cliTools.setScanRoots': state,
  'cliTools.scanRoots': {
    state,
    summary: {
      scanRoots: state.scanRoots,
      discovered: 2,
      added: 2,
      updated: 0,
      skipped: 0,
      missingRoots: []
    }
  },
  'cliTools.probe': {
    results: [
      { id: 'jq', command: state.tools[0].command, ok: true, detail: '路径存在' },
      { id: 'ffmpeg', command: 'ffmpeg', ok: true, detail: '将按 PATH / shell 解析（未验证是否在 PATH 中）' }
    ]
  },
  'cliTools.checkUpdate': {
    ok: true,
    available: false,
    currentVersion: '0.1.2',
    latestVersion: '0.1.2',
    pluginKey: 'local.bot-cli-tools',
    message: '已是最新 0.1.2',
    checkedAt: 0
  }
}

export default defineCheck({
  panel: 'bot-cli-tools',
  requests
})
