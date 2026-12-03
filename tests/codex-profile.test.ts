import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CliAdapter } from '../src/cli-adapter.js';
import { loadConfig } from '../src/config.js';
import { createProjectCopy, discardProjectCopy, previewProjectCopy } from '../src/isolation.js';
import { createMcpServer } from '../src/mcp-server.js';
import { appendMessage, resultReference } from '../src/messages.js';
import { TaskManager } from '../src/task-manager.js';
import { codexToolNames } from '../src/tool-profiles.js';

test('implementation snapshots committed bytes, leaving staged, unstaged and untracked work intact', async t => {
  const root = await realpath(os.tmpdir());
  const repo = await mkdtemp(path.join(root, 'agy-mcp-head-test-'));
  t.after(async () => {
    assert.equal(path.dirname(repo), root);
    await rm(repo, { recursive: true, force: true, maxRetries: 3 });
  });
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: repo });
  git('init', '--quiet');
  await mkdir(path.join(repo, 'space dir'));
  const relative = 'space dir/例.txt';
  const source = path.join(repo, relative);
  await writeFile(source, 'committed\n');
  git('add', '--', relative);
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'baseline');
  await writeFile(source, 'staged\n');
  git('add', '--', relative);
  await writeFile(source, 'unstaged\n');
  await writeFile(path.join(repo, 'untracked.txt'), 'untracked\n');
  const before = git('status', '--porcelain=v1', '-z');

  const snapshot = await createProjectCopy(repo, undefined, undefined, undefined, [], undefined, undefined, true);
  try {
    assert.equal(snapshot.sourceDirectory, repo);
    assert.deepEqual(snapshot.includedFiles, [relative]);
    assert.equal(await readFile(path.join(snapshot.copyDirectory, relative), 'utf8'), 'committed\n');
    await writeFile(path.join(snapshot.copyDirectory, relative), 'implemented\n');
    const preview = await previewProjectCopy(snapshot);
    assert.match(preview.patch, /-committed\n\+implemented/);
    assert.doesNotMatch(preview.patch, /staged|untracked/);
    assert.equal(await readFile(source, 'utf8'), 'unstaged\n');
    assert.equal(git('show', ':' + relative).toString('utf8'), 'staged\n');
    assert.deepEqual(git('status', '--porcelain=v1', '-z'), before);
  } finally {
    await discardProjectCopy(snapshot);
  }
});

test('Codex exposes the delegation tools and refuses unsupported arguments', async t => {
  const root = await realpath(os.tmpdir());
  const state = await mkdtemp(path.join(root, 'agy-mcp-profile-test-'));
  const config = loadConfig({
    AGY_PATH: path.join(state, 'agy-missing'),
    BRIDGE_TOOL_PROFILE: 'codex',
    BRIDGE_STATE_DIRECTORY: state,
  });
  const adapter = new CliAdapter(config);
  const tasks = new TaskManager(adapter, config);
  const server = createMcpServer(adapter, tasks);
  const client = new Client({ name: 'codex-profile-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await server.close();
    await tasks.shutdown();
    assert.equal(path.dirname(state), root);
    await rm(state, { recursive: true, force: true, maxRetries: 3 });
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  assert.equal(client.getServerVersion()?.name, 'agy-mcp-for-codex');
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), Object.values(codexToolNames).sort());
  const invalid = await client.callTool({
    name: 'antigravity_start',
    arguments: { cwd: state, prompt: 'Inspect this task', skipPermissions: true },
  });
  assert.equal(invalid.isError, true);
  const missing = await client.callTool({ name: 'antigravity_health', arguments: {} });
  assert.equal(missing.isError, undefined);
  const health = missing.structuredContent as Record<string, unknown>;
  assert.equal(health.installed, false);
  assert.equal(health.toolProfile, 'codex');

  const taskId = randomUUID();
  const reference = resultReference({ taskId, result: { response: 'Fixture result' } })!;
  const message = appendMessage({ taskId }, 'final', 'bridge', 'Fixture result', reference);
  t.mock.method(tasks, 'wait', async () => ({
    taskId, status: 'completed', ready: true, timedOut: false, deliveryMode: 'messages',
    cursorReset: false, messages: [message], nextCursor: 1, oldestAvailable: 1, truncated: false,
  }));

  const response = await client.callTool({ name: 'antigravity_wait', arguments: { taskId } });
  assert.equal(response.isError, undefined);
  const payload = response.structuredContent as { messages: Array<{ reference: typeof reference }> };
  assert.deepEqual(payload.messages[0]!.reference, { ...reference, tool: 'antigravity_read_result' });
  assert.equal(reference.tool, 'black_gravity_read_result');
  assert.ok(tools.some(tool => tool.name === payload.messages[0]!.reference.tool));
  const text = (response.content as Array<{ text: string }>)[0]!.text;
  assert.deepEqual(JSON.parse(text), payload);
});
