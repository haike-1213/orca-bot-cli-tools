---
name: bot-cli-tools
description: >-
  Read the user's Bot CLI tools registry and run configured CLI binaries by id.
  Use when an Orca bot/agent needs a pre-registered local CLI (path, default args,
  cwd, group, tags), or when the user mentions Bot CLI 工具 / ~/.bot-cli-tools.
---

# Bot CLI Tools

The Orca plugin **Bot CLI 工具** keeps a machine-readable registry of local CLIs.

## Registry locations

- JSON: `~/.bot-cli-tools/registry.json` (Windows: `%USERPROFILE%\.bot-cli-tools\registry.json`)
- Agent hint: `~/.bot-cli-tools/FOR_AGENTS.md`
- Scan config: `~/.bot-cli-tools/config.json` (`scanRoots`, default `D:\fm\工具\CLI`)

## Workflow

1. Read `registry.json`.
2. Prefer tools with `"enabled": true`.
3. Match by `id`, `name`, `group`, or `tags`.
4. Execute `command` with default `args` first, then any task-specific arguments.
5. If `cwd` is set, run from that directory.
6. Do not invent alternate binaries when a registry entry already names one.

## Example

```json
{
  "version": 1,
  "tools": [
    {
      "id": "jq",
      "name": "jq",
      "command": "C:\\tools\\jq.exe",
      "args": ["-r"],
      "cwd": null,
      "description": "JSON processor",
      "group": "数据与结构化",
      "tags": ["json"],
      "enabled": true
    }
  ]
}
```

To filter JSON with that tool, run roughly:

```text
C:\tools\jq.exe -r .<filter> <file>
```

## Editing the registry

Users manage entries in the Orca sidebar panel **Bot CLI 工具**. Prefer that UI over hand-editing unless the user asks otherwise.

To refresh tools from configured folders, use panel actions **扫描设置** / **扫描目录**. Auto-discovered tools are tagged `auto-scan`. Each tool folder may include `说明.txt` with `中文名` / `描述` / `分组`; the panel groups by `group` while the scan root stays flat.
