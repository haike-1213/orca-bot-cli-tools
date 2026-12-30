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
  tags: string[]
  enabled: boolean
  updatedAt: string
}

export type RegistryState = {
  registryPath: string
  skillHintPath: string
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
  }

  interface PluginEvents {
    'cliTools.changed': RegistryState
  }
}
