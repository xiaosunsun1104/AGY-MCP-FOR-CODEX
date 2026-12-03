# AGY-MCP FOR CODEX

**简体中文** · [English](README.en.md)

一个让 Codex 调用 Google Antigravity（反重力）的本地 MCP。Codex 负责拆任务、核实结果、运行测试和决定是否应用补丁。反重力可以协助审阅代码，或在独立副本中完成实现。

## 下载与安装

打开 [最新 Release](https://github.com/xiaosunsun1104/AGY-MCP-FOR-CODEX/releases/latest)。使用前请安装 Node.js 24+、Git、本地 Codex 和 [官方 Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli)，并在终端运行 `agy` 登录 Google。

| 下载项 | 怎么用 |
| --- | --- |
| Windows 安装程序 | 双击文件名以 `-setup.exe` 结尾的文件，确认后安装到当前 Windows 用户并注册到 Codex。安装程序未签名。 |
| 便携 ZIP | 解压到打算长期存放的目录，在该目录打开 PowerShell，运行下面两条命令。 |
| Source code（源码） | 用来开发或自行构建。 |

Release 中的 `SHA256SUMS.txt` 可用于核对 ZIP 和安装程序。

```powershell
$server = (Resolve-Path ./plugin/server.mjs).Path
codex mcp add antigravity -- node $server --codex
```

## 通过 Codex 插件市场安装

```sh
codex plugin marketplace add xiaosunsun1104/AGY-MCP-FOR-CODEX
codex plugin add agy-mcp-for-codex@agy-mcp-for-codex
```

选一种安装方式即可。装好后，在 Codex 里打开一个本地 Git 仓库并新建会话。如果 `agy` 装在非标准目录，手动注册 MCP 时可在 `--` 前加 `--env AGY_PATH=<绝对路径>`。需要移除独立 MCP 注册时，运行 `codex mcp remove antigravity`。

## 在 Codex 里使用

- **只读审阅**。可以指定文件或 diff。即使仓库没有未提交改动，也可以让反重力审阅指定文件。
- **隔离实现**。反重力从已提交的 Git `HEAD` 创建独立副本并回传补丁。Codex 审阅和测试后，再决定是否应用。
- **跟进任务**。Codex 可以等待、读取结果、续接会话或取消正在运行的任务。遇到 CLI 或登录问题时，用 `antigravity_health` 排查。

直接使用 MCP 接口时，把 `antigravity_wait` 返回的 `nextCursor` 和 `deliveryMode` 分别传回 `after` 和 `cursorMode`。任务完成后，按消息中的 `reference.tool` 读取结果。

> 让反重力只读审阅这个仓库的 README，等它返回后，由你逐条核实。

委派任务时，选定的项目上下文可能会发送给 Google。桥接器的状态默认保存在 `~/.agy-mcp-for-codex`。从 Git 提取副本时会跳过符号链接和子模块。

## 开发与验证

运行 `npm ci` 和 `npm run build:plugin` 构建插件。`npm test` 运行离线测试。登录 `agy` 后运行 `node tests/codex-live-smoke.mjs`，可以用合成文件验证审阅、续接、隔离编辑、独立测试和取消。在 Windows 上运行 `npm run build:windows`，会在 `dist/windows-release` 生成 ZIP、安装程序和校验文件。

## 上游项目

- [Black Gravity](https://github.com/Zythenth/black-gravity) 的 `116629338b947435bba0effec1d0f1ece8d59c30` 提供了桥接内核、工作区隔离、任务持久化和补丁审阅。
- [AGY_MCP_CODEX](https://github.com/BerryUIKI/AGY_MCP_CODEX) 的 `b551f3d3aad17b2ae53f214af0fcdf708e50dc66` 为精简的任务工具、CLI 发现和 Codex 主导的协作流程提供了参考。

本项目采用 [MIT 许可证](LICENSE)。更多信息见 [第三方许可](THIRD_PARTY_NOTICES.md) 和 [上游引擎文档](https://github.com/xiaosunsun1104/AGY-MCP-FOR-CODEX/tree/main/documentation)。
