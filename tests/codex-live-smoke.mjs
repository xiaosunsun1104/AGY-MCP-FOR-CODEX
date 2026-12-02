import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Opt-in Windows/macOS/Linux smoke test. This sends synthetic fixture files to the signed-in agy CLI.
const tempRoot = await realpath(os.tmpdir());
const root = await mkdtemp(path.join(tempRoot, 'agy-mcp-live-'));
const cwd = path.join(root, '测试 project');
const server = fileURLToPath(new URL('../plugin/server.mjs', import.meta.url));
const client = new Client({ name: 'agy-mcp-live-smoke', version: '1' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [server, '--codex'],
  env: { BRIDGE_STATE_DIRECTORY: path.join(root, 'state') },
  stderr: 'pipe',
});
transport.stderr.on('data', chunk => process.stderr.write(chunk));

const call = async (tool, args = {}) => {
  const result = await client.callTool({ name: 'antigravity_' + tool, arguments: args }, undefined, { timeout: 65000 });
  assert.equal(result.isError, undefined, JSON.stringify(result.structuredContent ?? result.content));
  return result.structuredContent;
};
const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd });
const waitFor = async taskId => {
  let cursor = {};
  for (let attempt = 0; attempt < 12; attempt++) {
    const state = await call('wait', { taskId, timeoutSeconds: 15, ...cursor });
    if (state.ready) {
      const { task } = await call('result', { taskId, includeResult: false });
      assert.equal(task.status, 'completed', JSON.stringify(task.error));
      return;
    }
    cursor = { after: state.nextCursor, cursorMode: state.cursorMode };
  }
  await call('cancel', { taskId });
  throw new Error('Delegated smoke test exceeded its deadline');
};

try {
  await mkdir(cwd);
  git('init', '--quiet');
  const target = path.join(cwd, 'example.mjs');
  await writeFile(target, 'export const value = 1;\n');
  git('add', '--', 'example.mjs');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'baseline');
  await writeFile(target, 'export const value = 7;\n');
  git('add', '--', 'example.mjs');
  const workingValue = randomInt(100000, 1000000);
  const workingLine = `export const value = ${workingValue};`;
  await writeFile(target, workingLine + '\n');
  await writeFile(path.join(cwd, 'untracked.txt'), 'this file must stay out of implementation\n');
  const status = git('status', '--porcelain=v1', '-z');

  await client.connect(transport);
  assert.equal(client.getServerVersion().name, 'agy-mcp-for-codex');
  const health = await call('health');
  assert.equal(health.installed, true, health.error);
  console.log('MCP connected to agy ' + health.version);

  const { task: review } = await call('start', {
    cwd, includePaths: ['example.mjs'], timeout_seconds: 90,
    prompt: '请只读打开 example.mjs，报告当前 value 的数字。请在结构化审阅总结里原样引用完整的 export 语句。',
  });
  await waitFor(review.taskId);
  const reviewResult = await call('read_result', { taskId: review.taskId });
  assert.ok(reviewResult.text.includes(workingLine), 'Review must quote the value read from the fixture');
  console.log('Review saw the unstaged working-tree file');

  const { task: followUp } = await call('continue', {
    taskId: review.taskId, timeout_seconds: 90,
    prompt: '继续上一轮审阅。确认同一份文件的导出语句，在总结中引用原文。',
  });
  await waitFor(followUp.taskId);
  const continued = await call('read_result', { taskId: followUp.taskId });
  assert.ok(continued.text.includes(workingLine), 'Follow-up must quote the same file contents');
  console.log('Follow-up reused the review task context');

  const { task: write } = await call('start', {
    cwd, includePaths: ['example.mjs'], mode: 'accept-edits', timeout_seconds: 120,
    prompt: 'Use the native file editor on the supplied absolute path for example.mjs in the current copy. The baseline exports value 1. Set the entire line to export const value = 2; with a final newline. Report any file-tool blocker.',
    acceptanceCriteria: [{
      id: 'updated-value', description: 'Export value 2 from example.mjs',
      check: { kind: 'file-contains', path: 'example.mjs', text: 'export const value = 2;' },
    }],
  });
  await waitFor(write.taskId);
  const preview = await call('preview', { taskId: write.taskId, includePatch: false });
  const patch = await call('read_patch', { taskId: write.taskId, expectedSha256: preview.sha256 });
  const diff = /-export const value = 1;\n\+export const value = 2;/;
  if (!diff.test(patch.text)) {
    const { task } = await call('result', { taskId: write.taskId, includeResult: false });
    const report = await call('read_result', { taskId: write.taskId });
    console.error(JSON.stringify({ deniedReads: task.deniedReads, report: report.text }));
  }
  assert.match(patch.text, diff);
  assert.equal(await readFile(target, 'utf8'), workingLine + '\n');
  assert.equal(git('show', ':example.mjs').toString('utf8'), 'export const value = 7;\n');
  assert.deepEqual(git('status', '--porcelain=v1', '-z'), status);
  execFileSync(process.execPath, ['--check', path.join(preview.copyDirectory, 'example.mjs')]);
  console.log('Implementation patch starts from HEAD; source, index and untracked files are unchanged');
} finally {
  await client.close();
  assert.equal(path.dirname(root), tempRoot);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
