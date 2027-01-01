# Bot CLI 工具

Orca 侧栏插件：把常用本机 CLI 注册成一份固定 JSON，Bot / Agent 可直接读取并调用。

## 做什么

- 在面板里增删改 CLI：名称、命令/绝对路径、默认参数、工作目录、分组、标签、说明
- **可配置扫描目录**（默认 `D:\fm\工具\CLI`）：点「扫描目录」自动识别一级子目录里的可执行文件并写入注册表；优先读取各工具目录下的 `说明.txt`（`中文名` / `描述` / `分组`）
- 面板按 `分组` 分区展示（目录仍平铺；无分组归入「未分组」）
- 写入 `%USERPROFILE%\.bot-cli-tools\registry.json`（macOS/Linux：`~/.bot-cli-tools/registry.json`）
- 扫描配置：`%USERPROFILE%\.bot-cli-tools\config.json`
- 同步生成 `FOR_AGENTS.md`，方便 Agent 浏览
- 仓库内附带 skill：`skills/bot-cli-tools`
- 面板标题旁「更新插件」：执行 `orca plugin update`；对照 GitHub `main` 版本并提示升级

Bot 使用方式：读注册表 → 按 `id` / 标签选工具 → 执行 `command` + 默认 `args`。

## Install

```sh
orca plugin install haike-1213/orca-bot-cli-tools
# or local
orca plugin install .
orca plugin open haike-1213.bot-cli-tools --panel bot-cli-tools
```

安装会请求 `trusted-worker`：插件在本机 Node 进程读写注册表。请只从信任来源安装。

## Develop

```sh
orca plugin validate .
orca plugin test .
orca plugin check .
orca plugin install . --approve <fingerprint>
orca plugin open local.bot-cli-tools --panel bot-cli-tools
```

## Skill（给 Bot）

把 `skills/bot-cli-tools` 拷到 Agent skills 目录，或在对话里 `@` / 引用该 skill。插件启用后，Agent 应优先读：

```text
~/.bot-cli-tools/registry.json
```

## License

MIT
