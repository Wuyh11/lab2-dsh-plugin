import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_MODEL_PRICING,
  DEFAULT_PROFILER_CONFIG,
  HtmlFlamegraphReporter,
  JsonReporter,
  LocalReportFileWriter,
  MarkdownReporter,
  ProfilerTools,
  REDACTED_PLACEHOLDER,
  apply,
  convertDshLlmUsage,
  createArgsPreview,
  createDefaultRuntime,
  estimateTextTokens,
  extractToolResultError,
  hashArgs,
  name,
  normalizeToolExecution,
  redactSensitive,
  resolveConfig,
  withProfilerTools,
  wrapLlmStream,
  type CordisLikeContext,
  type Disposable,
  type LlmResponseEvent,
  type PreToolDecision,
  type ProfilerToolDefinition,
  type ToolExecutionEvent,
} from '../src/index.js';
import { MockCordisContext } from './helpers/MockCordisContext.js';

function createSimpleContext() {
  const listeners = new Map<string, Set<(...args: readonly unknown[]) => unknown>>();
  const effects = new Set<() => void>();
  const registeredTools = new Map<string, ProfilerToolDefinition>();
  const warnings: string[] = [];

  const ctx: CordisLikeContext = {
    on(event: string, listener: (...args: readonly unknown[]) => unknown): Disposable {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    },
    effect(callback: () => Disposable | void): Disposable {
      const cleanup = callback();
      const dispose = (): void => {
        if (cleanup) {
          cleanup();
        }
        effects.delete(dispose);
      };
      effects.add(dispose);
      return dispose;
    },
    tools: {
      register(tool: ProfilerToolDefinition): Disposable {
        registeredTools.set(tool.name, tool);
        return () => {
          registeredTools.delete(tool.name);
        };
      },
    },
    logger: {
      info: () => undefined,
      warn: (msg: string) => warnings.push(msg),
      error: () => undefined,
    },
  };

  return { ctx, listeners, registeredTools, warnings };
}

test('resolveConfig merges partial overrides with defaults and validates ranges', () => {
  const defaults = resolveConfig();
  assert.deepEqual(defaults, DEFAULT_PROFILER_CONFIG);
  assert.ok(defaults.pricing['deepseek-chat']);
  assert.equal(defaults.pricing['deepseek-chat'].inputPerMillion, DEFAULT_MODEL_PRICING['deepseek-chat']!.inputPerMillion);

  const custom = resolveConfig({
    budget: { maxUsd: 5.0, maxTokens: 100_000 },
    loopGuard: { maxConsecutiveRepeats: 5 },
    pricing: {
      'custom-model': { inputPerMillion: 1.0, outputPerMillion: 2.0 },
    },
  });
  assert.equal(custom.budget.warnUsd, 0.5);
  assert.equal(custom.budget.maxUsd, 5.0);
  assert.equal(custom.budget.maxTokens, 100_000);
  assert.equal(custom.loopGuard.maxConsecutiveRepeats, 5);
  assert.equal(custom.loopGuard.action, 'deny');
  assert.ok(custom.pricing['deepseek-chat']);
  assert.equal(custom.pricing['custom-model']?.outputPerMillion, 2.0);

  assert.throws(() => resolveConfig({ budget: { warnUsd: 3.0, maxUsd: 2.0 } }), RangeError);
  assert.throws(() => resolveConfig({ loopGuard: { maxConsecutiveRepeats: 0 } }), RangeError);
  assert.throws(() => resolveConfig({ contextWarningRatio: 1.5 }), RangeError);
});

test('redactSensitive masks nested secret keys, inline sk- keys, Bearer tokens, and circular refs', () => {
  const payload: Record<string, unknown> = {
    apiKey: 'sk-1234567890abcdef',
    nested: {
      authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload',
      safe: 'hello world',
      cmd: 'curl -H "Authorization: Bearer supersecrettoken123" --token=abc123456789 sk-abcdef12345678',
    },
  };
  payload['self'] = payload;

  const redacted = redactSensitive(payload) as Record<string, unknown>;
  assert.equal(redacted['apiKey'], REDACTED_PLACEHOLDER);
  assert.equal(redacted['self'], '[Circular]');

  const nested = redacted['nested'] as Record<string, unknown>;
  assert.equal(nested['authorization'], REDACTED_PLACEHOLDER);
  assert.equal(nested['safe'], 'hello world');
  assert.doesNotMatch(String(nested['cmd']), /sk-abcdef/);
  assert.doesNotMatch(String(nested['cmd']), /supersecrettoken123/);
  assert.doesNotMatch(String(nested['cmd']), /abc123456789/);

  const preview = createArgsPreview({ query: 'find bug', secret: 'top-secret' }, 80);
  assert.match(preview, /\[REDACTED\]/);
  assert.doesNotMatch(preview, /top-secret/);
});

test('hashArgs is order-independent for object keys and redacts before hashing', () => {
  const h1 = hashArgs({ a: 1, b: { x: true, y: 'ok' } });
  const h2 = hashArgs({ b: { y: 'ok', x: true }, a: 1 });
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);

  const secretA = hashArgs({ token: 'secret-value-1', query: 'foo' });
  const secretB = hashArgs({ token: 'secret-value-2', query: 'foo' });
  assert.equal(secretA, secretB);
});

test('apply registers reversible hooks, fails open on internal errors, and cleans up on dispose', async () => {
  assert.equal(name, 'dsh-profiler');

  const disabledHarness = createSimpleContext();
  const disabledHandle = apply(disabledHarness.ctx, { enabled: false }, {
    onPreExecute: async () => ({ kind: 'deny', reason: 'should not run' }),
  });
  assert.equal(disabledHandle.active, false);
  assert.equal(disabledHarness.listeners.size, 0);

  const harness = createSimpleContext();
  let disposed = false;

  const handle = apply(harness.ctx, undefined, {
    onPreExecute: async () => {
      throw new Error('guard internal boom');
    },
    onLlmResponse: async (_event: LlmResponseEvent) => {
      throw new Error('collector boom');
    },
    tools: [
      {
        name: 'profiler_summary',
        description: 'Return session summary',
        execute: () => 'ok',
      },
    ],
    onDispose: () => {
      disposed = true;
    },
  });

  assert.equal(handle.active, true);
  assert.equal(harness.registeredTools.has('profiler_summary'), true);

  const preListeners = [...(harness.listeners.get('tools/pre-execute') ?? [])];
  assert.equal(preListeners.length, 1);
  const decision = (await preListeners[0]!(
    { tool: 'shell_exec', args: { cmd: 'ls' } } satisfies ToolExecutionEvent,
    async (): Promise<PreToolDecision> => ({ kind: 'allow' }),
  )) as PreToolDecision;
  assert.deepEqual(decision, { kind: 'allow' });

  const llmListeners = [...(harness.listeners.get('llm/response') ?? [])];
  assert.equal(llmListeners.length, 1);
  await llmListeners[0]!({ model: 'deepseek-chat', durationMs: 120 } satisfies LlmResponseEvent);
  assert.equal(harness.warnings.length, 2);

  handle.dispose();
  assert.equal(handle.active, false);
  assert.equal(disposed, true);
  assert.equal(harness.registeredTools.size, 0);
  assert.equal(harness.listeners.get('tools/pre-execute')?.size ?? 0, 0);
  assert.equal(harness.listeners.get('llm/response')?.size ?? 0, 0);
});

test('apply preserves tool results on collector post-error and preserves real tool errors', async () => {
  const harness = createSimpleContext();
  apply(harness.ctx, undefined, {
    onToolExecute: async (_exec, next) => {
      await next();
      throw new Error('post-processing boom');
    },
  });

  const execListener = [...(harness.listeners.get('tools/execute') ?? [])][0]!;
  const result = await execListener(
    { tool: 'read_file', args: { path: 'a.ts' } } satisfies ToolExecutionEvent,
    async () => 'file-content',
  );
  assert.equal(result, 'file-content');
  assert.equal(harness.warnings.length, 1);

  await assert.rejects(
    async () => {
      await execListener(
        { tool: 'read_file', args: { path: 'missing.ts' } } satisfies ToolExecutionEvent,
        async () => {
          throw new Error('ENOENT');
        },
      );
    },
    /ENOENT/,
  );
});

test('estimateTextTokens handles empty, ASCII, CJK, and structured payloads safely', () => {
  assert.equal(estimateTextTokens(undefined), 0);
  assert.equal(estimateTextTokens(null), 0);
  assert.equal(estimateTextTokens(''), 0);

  const asciiEstimate = estimateTextTokens('hello world from dsh-profiler');
  assert.ok(asciiEstimate >= 6 && asciiEstimate <= 12);

  const cjkEstimate = estimateTextTokens('检测工具死循环并自动熔断');
  assert.ok(cjkEstimate >= 7 && cjkEstimate <= 12);

  const objEstimate = estimateTextTokens({ status: 'ok', apiKey: 'sk-1234567890abcdef' });
  assert.ok(objEstimate > 0);
});

test('package.json dsh.bundle.patch points to a valid cordis.patch.yml insert manifest', async () => {
  const pkgRaw = await readFile(resolve('package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw) as {
    name?: string;
    dsh?: { bundle?: { patch?: string } };
  };
  assert.equal(pkg.name, name);
  const patchPath = pkg.dsh?.bundle?.patch;
  assert.equal(patchPath, './cordis.patch.yml');

  const patchRaw = await readFile(resolve(patchPath), 'utf8');
  assert.match(patchRaw, /^-\s+insert:/m);
  assert.match(patchRaw, /id:\s*dsh-profiler/);
  assert.match(patchRaw, /name:\s*['"]?dsh-profiler['"]?/);
});

test('apply wires default TraceStore, collectors, pricing, and guards end-to-end', async () => {
  const ctx = new MockCordisContext();
  const handle = apply(ctx, {
    budget: { warnUsd: 0.2, maxUsd: 0.5 },
    loopGuard: { maxConsecutiveRepeats: 3, action: 'deny' },
    contextWarningRatio: 0.8,
    contextWindowTokens: 1_000_000,
  });

  assert.equal(handle.active, true);
  assert.equal(ctx.listenerCount(), 3);
  assert.ok(handle.getSessionSnapshot);
  assert.ok(handle.resetSession);

  // 1. LLM response records accurate cost & triggers context bloat warning
  await ctx.llmResponse({
    sessionId: 'sess-1',
    turnIndex: 0,
    model: 'deepseek-chat',
    durationMs: 420,
    usage: { inputTokens: 850_000, cacheHitTokens: 250_000, outputTokens: 20_000 },
  });

  const afterLlm = handle.getSessionSnapshot('sess-1');
  assert.equal(afterLlm.turnCount, 1);
  assert.equal(afterLlm.totalInputTokens, 850_000);
  assert.equal(afterLlm.totalCacheHitTokens, 250_000);
  assert.equal(afterLlm.latestContextTokens, 850_000);
  assert.ok(Math.abs(afterLlm.totalCostUsd - 0.2015) < 1e-9);

  // 2. Repeated identical tool calls trigger budget warn + context warn, then 3rd call is denied by loop-guard
  const toolExec: ToolExecutionEvent = {
    sessionId: 'sess-1',
    turnIndex: 0,
    tool: 'web_search_api',
    args: { q: 'cordis', apiKey: 'sk-secretkey123456789' },
  };
  let realExecutions = 0;
  const runTool = async (): Promise<string> => {
    realExecutions += 1;
    return 'search-ok';
  };

  assert.equal(await ctx.execute(toolExec, runTool), 'search-ok');
  assert.equal(await ctx.execute(toolExec, runTool), 'search-ok');
  const blocked = (await ctx.execute(toolExec, runTool)) as PreToolDecision;
  assert.equal(blocked.kind, 'deny');
  assert.equal(realExecutions, 2);

  const afterLoop = handle.getSessionSnapshot('sess-1');
  assert.equal(afterLoop.toolCallCount, 2);
  assert.equal(afterLoop.toolBlockedCount, 1);
  assert.ok(afterLoop.alerts.some((a) => a.rule === 'budget-limit' && a.level === 'warn'));
  assert.ok(afterLoop.alerts.some((a) => a.rule === 'context-bloat' && a.level === 'warn'));
  assert.ok(afterLoop.alerts.some((a) => a.rule === 'loop-guard' && a.level === 'block'));
  assert.doesNotMatch(JSON.stringify(afterLoop), /sk-secretkey/);

  // 3. Reset clears store and guard state so calls are allowed again
  handle.resetSession('sess-1');
  assert.equal(handle.getSessionSnapshot('sess-1').spans.length, 0);
  assert.equal(await ctx.execute(toolExec, runTool), 'search-ok');
  assert.equal(realExecutions, 3);

  // 4. Exceeding maxUsd blocks normal tools but keeps profiler_* diagnostic tools allowed
  await ctx.llmResponse({
    sessionId: 'sess-1',
    turnIndex: 1,
    model: 'deepseek-reasoner',
    durationMs: 300,
    usage: { inputTokens: 1_000_000, outputTokens: 100_000 },
  });
  const budgetBlocked = (await ctx.execute({ sessionId: 'sess-1', tool: 'shell_exec' }, runTool)) as PreToolDecision;
  assert.equal(budgetBlocked.kind, 'deny');
  const diagAllowed = await ctx.preExecute({ sessionId: 'sess-1', tool: 'profiler_summary' });
  assert.deepEqual(diagAllowed, { kind: 'allow' });

  // 5. Dispose removes all listeners cleanly
  handle.dispose();
  assert.equal(handle.active, false);
  assert.equal(ctx.listenerCount(), 0);
});

test('createDefaultRuntime exposes store and components for host/tool composition', () => {
  const runtime = createDefaultRuntime(resolveConfig());
  assert.ok(runtime.store);
  assert.ok(runtime.pricing);
  assert.ok(runtime.toolCollector);
  assert.ok(runtime.llmCollector);
  assert.ok(runtime.preExecute);
});

test('public entrypoint exports reporters and withProfilerTools for full end-to-end usage', async () => {
  assert.equal(typeof MarkdownReporter, 'function');
  assert.equal(typeof JsonReporter, 'function');
  assert.equal(typeof HtmlFlamegraphReporter, 'function');
  assert.equal(typeof ProfilerTools, 'function');

  const tempDir = await mkdtemp(join(tmpdir(), 'dsh-profiler-entry-'));
  const ctx = new MockCordisContext();
  const config = resolveConfig();
  const runtime = withProfilerTools(
    createDefaultRuntime(config),
    new LocalReportFileWriter(tempDir),
    () => true,
  );
  const handle = apply(ctx, config, runtime);

  try {
    assert.equal(ctx.registeredTools.has('profiler_summary'), true);
    assert.equal(ctx.registeredTools.has('profiler_export'), true);
    assert.equal(ctx.registeredTools.has('profiler_reset'), true);

    await ctx.llmResponse({
      sessionId: 'entry-e2e',
      turnIndex: 0,
      model: 'deepseek-chat',
      durationMs: 150,
      usage: { inputTokens: 1_000, outputTokens: 200 },
    });

    const summary = await ctx.invokeTool('profiler_summary', {}, 'entry-e2e');
    assert.match(summary, /entry-e2e/);

    const exportReceipt = await ctx.invokeTool(
      'profiler_export',
      { format: 'html', path: 'report.html' },
      'entry-e2e',
    );
    assert.match(exportReceipt, /report\.html/);
    const html = await readFile(join(tempDir, 'report.html'), 'utf8');
    assert.match(html, /entry-e2e/);

    const resetOutput = await ctx.invokeTool('profiler_reset', {}, 'entry-e2e');
    assert.match(resetOutput, /reset|重置|清空|ok/i);
    assert.equal(handle.getSessionSnapshot?.('entry-e2e').spans.length, 0);
  } finally {
    handle.dispose();
    ctx.dispose();
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('DSH host adapter normalizes native ToolExecution, ToolExecutionFailure, and llm/stream usage', async () => {
  // 1. Native @deepseek-ai/dsh-tools ToolExecution shape
  const normalized = normalizeToolExecution({
    name: 'bash',
    arguments: { cmd: 'npm test', token: 'sk-1234567890abcdef' },
    agent: { session: { id: 'real-dsh-session-1' } },
  });
  assert.equal(normalized.tool, 'bash');
  assert.equal(normalized.sessionId, 'real-dsh-session-1');
  assert.deepEqual(normalized.args, { cmd: 'npm test', token: 'sk-1234567890abcdef' });

  // 2. Normalized ToolExecutionFailure ({ isError: true })
  assert.equal(extractToolResultError({ isError: false, value: 'ok' }), undefined);
  assert.equal(
    extractToolResultError({ isError: true, error: { message: 'exit code 1' }, content: [] }),
    'exit code 1',
  );

  // 3. Disjoint @deepseek-ai/dsh-llm TokenUsage conversion
  const converted = convertDshLlmUsage({
    inputTokens: 600_000,
    cacheReadTokens: 400_000,
    outputTokens: 100_000,
  });
  assert.deepEqual(converted, {
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    cacheHitTokens: 400_000,
  });

  // 4. wrapLlmStream passes through all chunks and records converted usage & finish status
  const recorded: LlmResponseEvent[] = [];
  let nowTick = 1_000;
  const wrapped = wrapLlmStream(
    { model: 'deepseek-flash', sessionId: 'real-dsh-session-1' },
    () => ({
      async *[Symbol.asyncIterator]() {
        nowTick += 50;
        yield { type: 'text-delta', index: 0, text: 'hello' };
        nowTick += 70;
        yield {
          type: 'usage',
          usage: { inputTokens: 300, cacheReadTokens: 200, outputTokens: 50 },
        };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    }),
    (event) => {
      recorded.push(event);
    },
    () => nowTick,
    new Map(),
  );

  const chunks: unknown[] = [];
  for await (const chunk of wrapped) {
    chunks.push(chunk);
  }
  assert.equal(chunks.length, 3);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0]!.sessionId, 'real-dsh-session-1');
  assert.equal(recorded[0]!.model, 'deepseek-flash');
  assert.equal(recorded[0]!.durationMs, 120);
  assert.equal(recorded[0]!.status, 'ok');
  assert.deepEqual(recorded[0]!.usage, {
    inputTokens: 500,
    outputTokens: 50,
    cacheHitTokens: 200,
  });

  // 5. ToolCollector records { isError: true } results as error spans and preserves original return value
  const ctx = new MockCordisContext();
  const handle = apply(ctx, { loopGuard: { maxConsecutiveRepeats: 3, action: 'deny' } });
  const failResult = { isError: true, error: { message: 'timeout 504' }, content: [] };
  const returned = await ctx.execute(
    { tool: 'web_search', sessionId: 'real-dsh-session-1', args: { q: 'a' } },
    async () => failResult,
  );
  assert.equal(returned, failResult);
  const snap = handle.getSessionSnapshot!('real-dsh-session-1');
  assert.equal(snap.toolCallCount, 1);
  assert.equal(snap.toolErrorCount, 1);
  assert.equal(snap.spans[0]!.status, 'error');
  assert.equal(snap.spans[0]!.errorMessage, 'timeout 504');
  handle.dispose();
});
