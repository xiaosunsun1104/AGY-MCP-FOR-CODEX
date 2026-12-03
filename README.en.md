# AGY-MCP FOR CODEX

[简体中文](README.md) · **English**

A local MCP bridge for delegating focused work from Codex to Google Antigravity. Codex defines the task, reviews the findings or patch, runs tests, and decides whether to apply changes.

## Download

Get the [latest release](https://github.com/xiaosunsun1104/AGY-MCP-FOR-CODEX/releases/latest). Install Node.js 24+, Git, local Codex, and the [official Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli). Sign in to your Google account in `agy`.

| Download | How to use |
| --- | --- |
| Windows setup | Double-click the file ending in `-setup.exe` and confirm registration with Codex. The installer is unsigned and installs for your Windows account. |
| Portable ZIP | Extract it to a folder you want to keep. Run the PowerShell commands below from that folder. |
| Source code | Use it to develop or build the project. |

The release includes a `SHA256SUMS.txt` file for verifying the ZIP and installer.

```powershell
$server = (Resolve-Path ./plugin/server.mjs).Path
codex mcp add antigravity -- node $server --codex
```

## Install from the Codex marketplace

```sh
codex plugin marketplace add xiaosunsun1104/AGY-MCP-FOR-CODEX
codex plugin add agy-mcp-for-codex@agy-mcp-for-codex
```

Choose one installation method, then start a new local Codex chat in a Git repository. If `agy` is in a nonstandard location, add `--env AGY_PATH=<absolute path>` before `--` when registering the standalone MCP. Use `codex mcp remove antigravity` to remove the standalone registration.

## Use Antigravity in Codex

- **Review.** Ask Codex to delegate a read-only second opinion on selected files or a diff. Reviewing files also works in a clean Git repository.
- **Implement.** Ask Codex to delegate implementation from committed `HEAD` in an isolated copy and return the patch. Codex reviews and tests the patch before applying it.
- **Follow up.** Codex can keep waiting for a task, read its result, continue the session, or cancel a running task. Use `antigravity_health` to diagnose CLI or sign-in problems.

When using the MCP interface directly, pass `nextCursor` and `deliveryMode` from `antigravity_wait` back as `after` and `cursorMode`. Follow `reference.tool` in the completion message to read the result.

> Ask Antigravity to review this repository's README in read-only mode. Wait for its findings, then verify them yourself.

Project context selected for a task can be sent to Google. Local bridge records are stored under `~/.agy-mcp-for-codex` by default. The committed-file snapshot omits Git symlinks and submodules.

## Develop and verify

Use `npm ci` and `npm run build:plugin` to rebuild the plugin. Run `npm test` for offline tests. After signing in to `agy`, run `node tests/codex-live-smoke.mjs` for live review, follow-up, isolated edits, independent test execution, and cancellation using synthetic files. On Windows, `npm run build:windows` creates the ZIP, installer, and checksums in `dist/windows-release`.

## Upstream projects

- [Black Gravity](https://github.com/Zythenth/black-gravity) at `116629338b947435bba0effec1d0f1ece8d59c30` provides the core bridge, workspace isolation, persistence, and patch review.
- [AGY_MCP_CODEX](https://github.com/BerryUIKI/AGY_MCP_CODEX) at `b551f3d3aad17b2ae53f214af0fcdf708e50dc66` informed the compact task tools, CLI discovery, and Codex coordinator workflow.

AGY-MCP FOR CODEX is an independent project under the [MIT license](LICENSE). See the [third-party notices](THIRD_PARTY_NOTICES.md) and [upstream engine documentation](https://github.com/xiaosunsun1104/AGY-MCP-FOR-CODEX/tree/main/documentation).
