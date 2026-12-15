/** Offline, five-turn fixture. Only the host, tool outcomes and clock are simulated. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { apply, createDefaultRuntime, PreExecuteMiddleware, resolveConfig, ToolCollector } from '../src/index.js';
import { withProfilerTools } from '../src/tools/ProfilerTools.js';
import { MockCordisContext } from '../tests/helpers/MockCordisContext.js';

const sessionId = 'demo-retry-loop';
const ctx = new MockCordisContext();
const config = resolveConfig();
const runtime = createDefaultRuntime(config);
// A virtual clock makes the waterfall readable without sleeping or calling an API.
let time = Date.UTC(2026, 11, 10, 8);
const now = () => time;
const collector = new ToolCollector(runtime.store, { wallNow: now, elapsedNow: now });
const guard = new PreExecuteMiddleware(runtime.store, config, now);
const reports = new Map<string, string>();
const modules = withProfilerTools({
  ...runtime,
  onToolExecute: (event, next) => collector.onExecute(event, next),
  onPreExecute: guard.onPreExecute,
  resetSession: guard.resetSession,
  onDispose: guard.onDispose,
}, {
  async write(path, content) {
    assert(!reports.has(path));
    reports.set(path, content);
  },
}, () => false);

let turnIndex = -1;
async function think(durationMs: number, inputTokens: number, outputTokens: number) {
  const startedAt = time;
  time += durationMs;
  await ctx.llmResponse({
    sessionId, turnIndex: ++turnIndex, model: 'deepseek-chat', startedAt, durationMs,
    usage: { inputTokens, outputTokens, cacheHitTokens: turnIndex === 1 ? 0 : 512 },
  });
}

const handle = apply(ctx, config, modules);
try {
  await think(630, 840, 96);
  const contents = await ctx.execute({
    sessionId, turnIndex, tool: 'read_file', args: { path: 'package.json', token: 'demo-private-marker' },
  }, async () => {
    time += 120;
    return readFile(new URL('../package.json', import.meta.url), 'utf8');
  });
  assert.equal(JSON.parse(String(contents)).name, 'dsh-profiler');
  console.log('1  read_file  已读取 package.json');

  let executions = 0;
  const test = (command: string) => ctx.execute({
    sessionId, turnIndex, tool: 'run_tests', args: { command },
  }, async () => {
    executions++;
    time += executions === 1 ? 910 : 480;
    throw new Error('demo.spec.ts: expected 4, received 5');
  });
  await think(410, 1210, 62);
  await assert.rejects(test('npm test'), /expected 4, received 5/);
  console.log('2  run_tests  全量测试失败（模拟）');

  // The first full-suite call differs from all three focused retry requests.
  const focused = 'npm test -- demo.spec.ts';
  for (let retry = 1; retry <= 3; retry++) {
    await think(400 - retry * 60, 1300 + retry * 100, 48);
    if (retry < 3) {
      await assert.rejects(test(focused), /expected 4, received 5/);
      console.log(turnIndex + 1, ' run_tests  第 ' + retry + ' 次定向重试失败');
    } else {
      const decision = await test(focused);
      assert.deepEqual(decision, { kind: 'deny', reason: runtime.store.getSessionSnapshot(sessionId).alerts[0]?.message });
      console.log(turnIndex + 1, ' run_tests  第 3 次定向重试被拦截，工具未执行');
    }
  }
  const snapshot = runtime.store.getSessionSnapshot(sessionId);
  assert.equal(executions, 3);
  assert.deepEqual(snapshot.alerts.map(a => [a.rule, a.level]), [['loop-guard', 'block']]);
  assert.deepEqual(snapshot.spans.filter(s => s.kind === 'tool').map(s => s.status),
    ['ok', 'error', 'error', 'error', 'blocked']);
  assert.equal(snapshot.turnCount, 5);
  assert.equal(snapshot.totalTokens, 6852);
  assert(!JSON.stringify(snapshot).includes('demo-private-marker'));

  for (const format of ['md', 'html']) {
    const path = 'sample-report.' + format;
    const args = { format, path };
    await ctx.execute({ sessionId, tool: 'profiler_export', args },
      () => ctx.invokeTool('profiler_export', args, sessionId));
    const content = reports.get(path);
    assert(content?.includes('loop-guard') && !content.includes('demo-private-marker'));
  }
  assert.deepEqual(ctx.warnings, []);
  // Only replace this example's two generated outputs, after validating both exports.
  for (const [path, content] of reports) {
    assert(['sample-report.md', 'sample-report.html'].includes(path));
    await writeFile(new URL(path, import.meta.url), content);
    console.log('→ examples/' + path);
  }
} finally {
  handle.dispose();
  assert.equal(ctx.listenerCount(), 0);
  assert.equal(ctx.registeredTools.size, 0);
  ctx.dispose();
}
