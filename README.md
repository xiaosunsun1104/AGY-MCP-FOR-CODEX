# AGY-MCP FOR CODEX

A local MCP bridge for Codex-led collaboration with Google Antigravity. Codex scopes the job, gives Antigravity a focused assignment, and independently reviews its findings or patch. The bridge invokes Google's official `agy` CLI using its existing sign-in.

## Install

Requires Node.js 24+, Git, local Codex, and the [official Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli). Sign in once in `agy`, then install the prebuilt plugin from GitHub:

```sh
codex plugin marketplace add xiaosunsun1104/AGY-MCP-FOR-CODEX
codex plugin add agy-mcp-for-codex@agy-mcp-for-codex
```

Open a new local Codex chat in a Git project. For a first task, ask Codex to have Antigravity review a specific file, such as `README.md`. Use `antigravity_health` when diagnosing CLI or sign-in issues.

### Install the standalone MCP from source

Run these commands from a local checkout of this repository:

```powershell
npm.cmd ci
npm.cmd run build:plugin
$server = (Resolve-Path .\plugin\server.mjs).Path
codex mcp add antigravity -- node $server --codex
codex mcp list
```

On macOS or Linux, use `npm` and `codex mcp add antigravity -- node "$PWD/plugin/server.mjs" --codex`. If `agy` is installed outside the standard user directory and `PATH`, add `--env AGY_PATH=<absolute path>` before `--` in the registration command. `ANTIGRAVITY_CLI_PATH` also works for existing AGY_MCP_CODEX setups.

Use one registration method. Start a new local Codex chat to load a standalone registration. Run `codex mcp remove antigravity` to remove that registration.

## Work with Antigravity

- **Review**. Ask Codex to delegate a second opinion on selected files or a diff. `antigravity_start` defaults to `mode: "plan"` and uses a copy of eligible working-tree files. For review of a precise staged or unstaged diff, Codex can pass that diff in the prompt.
- **Implement**. Ask Codex to delegate an implementation with `mode: "accept-edits"`, an explicit Git root, and testable criteria. Antigravity starts from committed `HEAD`. The bridge returns a patch for Codex to inspect and test independently. Applying that patch is a separate Codex action.
- **Follow up**. Wait with `antigravity_wait`, passing back `nextCursor` as `after` and `deliveryMode` as `cursorMode`. Follow `reference.tool` in the completion message to read the result. For edits, use `antigravity_preview` and `antigravity_read_patch` to inspect the patch. Use `antigravity_continue` for the same completed task or `antigravity_cancel` to stop a running task.

`antigravity_start` takes an absolute Git root as `cwd`, a `prompt`, and optional `mode`, `includePaths`, `model`, `timeout_seconds`, and `acceptanceCriteria`. `antigravity_health` reports CLI availability and `antigravity_tasks` lists retained task records. State is stored locally under `~/.agy-mcp-for-codex` by default.

The normal Codex profile exposes the task lifecycle and patch inspection. Antigravity runs with `agy --sandbox` and scoped file tools in a project copy. Codex runs commands and tests. Selected context and instructions can be sent to Google, so delegate only the files and data the task needs. Large results are available in bounded chunks. After an interrupted process, check task status before deciding whether to rerun. Git symlinks and submodules are outside the committed-file snapshot.

### 中文示例

> 用反重力只读审阅 `src/parser.ts` 的未提交改动，找出可复现的问题。等它完成后由你逐条核实。

> 让反重力从 Git HEAD 的独立副本修复解析器的空输入边界，回传补丁。由你核对改动、独立跑测试，然后给我看结果。

## Upstream projects

- [Black Gravity](https://github.com/Zythenth/black-gravity) at `116629338b947435bba0effec1d0f1ece8d59c30` provides the execution engine, workspace isolation, task persistence, and patch review.
- [AGY_MCP_CODEX](https://github.com/BerryUIKI/AGY_MCP_CODEX) at `b551f3d3aad17b2ae53f214af0fcdf708e50dc66` informed the small task surface, `cwd` / `mode` / `timeout_seconds` inputs, CLI discovery, and Codex coordinator workflow. The fork adds a dedicated scoped profile and committed-HEAD snapshots.

The bridge is an independent MIT-licensed project. See [LICENSE](LICENSE) and [dependency notices](THIRD_PARTY_NOTICES.md) for attribution and retained terms. The original Black Gravity engine documentation is available in [documentation](documentation/).

Run `npm test` for the offline checks. After building and signing in to `agy`, run `node tests/codex-live-smoke.mjs` to check result references, review, follow-up, isolated editing, independent test execution, and cancellation on synthetic project files.
