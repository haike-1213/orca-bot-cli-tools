export {}

export type CliTool = {
  id: string
  name: string
  /** Absolute path or command name on PATH. */
  command: string
  /** Default arguments prepended before agent-supplied args. */
  args: string[]
  /** Optional working directory when launching the tool. */
  cwd: string | null
  description: string
  /** Display group from 说明.txt `分组` (empty = 未分组). */
  group: string
  tags: string[]
  enabled: boolean
  updatedAt: string
}

export type ScanSummary = {
  scanRoots: string[]
  discovered: number
  added: number
  updated: number
  skipped: number
  missingRoots: string[]
}

export type RegistryState = {
  registryPath: string
  skillHintPath: string
  configPath: string
  scanRoots: string[]
  autoScanOnStart: boolean
  version: number
  updatedAt: string
  tools: CliTool[]
}

export type ProbeResult = {
  id: string
  command: string
  ok: boolean
  detail: string
}

declare module 'orca' {
  interface PluginRequests {
    'cliTools.getState': { output: RegistryState }
    'cliTools.upsert': {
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
      output: RegistryState
    }
    'cliTools.remove': { input: { id: string }; output: RegistryState }
    'cliTools.setEnabled': {
      input: { id: string; enabled: boolean }
      output: RegistryState
    }
    'cliTools.probe': { input: { id?: string }; output: { results: ProbeResult[] } }
    /** Persist configurable scan directories used for auto-discovery. */
    'cliTools.setScanRoots': {
      input: { scanRoots: string[]; autoScanOnStart?: boolean }
      output: RegistryState
    }
    /** Scan configured directories and merge discovered CLIs into the registry. */
    'cliTools.scanRoots': {
      input: { scanRoots?: string[] }
      output: { state: RegistryState; summary: ScanSummary }
    }
    /** Runs `orca plugin update` for this plugin (or installs from GitHub if missing). */
    'cliTools.updatePlugin': {
      output: {
        ok: boolean
        status: 'updated' | 'up-to-date' | 'approval_required' | 'error'
        pluginKey?: string
        version?: string
        previousVersion?: string
        message: string
        approveCommand?: string
      }
    }
    /** Compares installed version with GitHub main `orca-plugin.json`. */
    'cliTools.checkUpdate': {
      output: {
        ok: boolean
        available: boolean
        currentVersion: string
        latestVersion: string | null
        pluginKey?: string
        message: string
        checkedAt: number
      }
    }
  }

  interface PluginPanelEvents {
    'cliTools.changed': RegistryState
  }
}
