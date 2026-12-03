import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Opt-in Windows/macOS/Linux smoke test. This sends synthetic fixture files to the signed-in agy CLI.
const tempRoot = await realpath(os.tmpdir());
const root = await mkdtemp(path.join(tempRoot, 'agy-mcp-live-'));
const cwd = path.join(root, '测试 project');
const stateDirectory = path.join(root, 'state');
const server = fileURLToPath(new URL('../plugin/server.mjs', import.meta.url));
const client = new Client({ name: 'agy-mcp-live-smoke', version: '1' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [server, '--codex'],
  env: { BRIDGE_STATE_DIRECTORY: stateDirectory },
  stderr: 'pipe',
});
transport.stderr.on('data', chunk => process.stderr.write(chunk));

const callTool = async (name, args) => {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 65000 });
  assert.equal(result.isError, undefined, JSON.stringify(result.structuredContent ?? result.content));
  return result.structuredContent;
};
const call = (tool, args = {}) => callTool('antigravity_' + tool, args);
const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd });
const waitFor = async (taskId, expectedStatus = 'completed') => {
  let cursor = {};
  for (let attempt = 0; attempt < 12; attempt++) {
    const state = await call('wait', { taskId, timeoutSeconds: 15, ...cursor });
    if (state.ready) {
      const { task } = await call('result', { taskId, includeResult: false });
      assert.equal(task.status, expectedStatus, JSON.stringify(task.error));
      assert.equal(state.status, expectedStatus);
      const reference = state.messages.findLast(message => message.reference)?.reference;
      assert.equal(reference?.tool, 'antigravity_read_result');
      assert.equal(reference.taskId, taskId);
      return reference;
    }
    cursor = { after: state.nextCursor, cursorMode: state.deliveryMode };
  }
  await call('cancel', { taskId });
  throw new Error('Delegated smoke test exceeded its deadline');
};
const readCompletion = ({ tool, taskId, contentSha256 }) =>
  callTool(tool, { taskId, expectedContentSha256: contentSha256 });

const readTaskRecord = async taskId => {
  try { return JSON.parse(await readFile(path.join(stateDirectory, taskId + '.json'), 'utf8')).record; }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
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
  const reviewResult = await readCompletion(await waitFor(review.taskId));
  assert.ok(reviewResult.text.includes(workingLine), 'Review must quote the value read from the fixture');
  console.log('Review saw the unstaged working-tree file');

  const { task: followUp } = await call('continue', {
    taskId: review.taskId, timeout_seconds: 90,
    prompt: '继续上一轮审阅。确认同一份文件的导出语句，在总结中引用原文。',
  });
  const continued = await readCompletion(await waitFor(followUp.taskId));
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
  console.log('Implementation patch starts from HEAD; source, index and untracked files are unchanged');

  const verification = path.join(root, 'verification');
  git('clone', '--quiet', '--no-local', cwd, verification);
  const file = pathToFileURL(path.join(verification, 'example.mjs')).href;
  const assertValue = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    'import assert from "node:assert/strict"; assert.equal((await import(process.argv[1])).value, 2)', file], { encoding: 'utf8' });
  const baseline = assertValue();
  assert.equal(baseline.status, 1);
  assert.match(baseline.stderr, /1 !== 2/);
  execFileSync('git', ['apply', '--check', '-'], { cwd: verification, input: patch.text });
  execFileSync('git', ['apply', '-'], { cwd: verification, input: patch.text });
  const patched = assertValue();
  assert.equal(patched.status, 0, patched.stderr);
  console.log('Host test failed on HEAD and passed after applying the patch in a second copy');

  const { task: stopping } = await call('start', {
    cwd, includePaths: ['example.mjs'], timeout_seconds: 90,
    prompt: 'Read the supplied file and write a careful, detailed review of the exported module and its possible downstream compatibility effects.',
  });
  const deadline = Date.now() + 20000;
  let pid;
  while (Date.now() < deadline) {
    const record = await readTaskRecord(stopping.taskId);
    if (['running', 'streaming'].includes(record?.status) && Number.isSafeInteger(record.pid)) {
      pid = record.pid;
      break;
    }
    assert.ok(!['failed', 'completed', 'cancelled', 'timeout'].includes(record?.status), JSON.stringify(record?.error));
    await delay(100);
  }
  assert.ok(pid, 'A real agy process must start before testing cancellation');
  process.kill(pid, 0);
  await call('cancel', { taskId: stopping.taskId });
  await waitFor(stopping.taskId, 'cancelled');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.deepEqual(git('status', '--porcelain=v1', '-z'), status);
  console.log('Cancellation reached cancelled and the live agy process exited');
} finally {
  await client.close();
  assert.equal(path.dirname(root), tempRoot);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
