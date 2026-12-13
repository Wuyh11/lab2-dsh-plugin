import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarkdownReporter } from '../src/reporters/MarkdownReporter.js';
import { deepFreeze, emptySnapshot, exportedAt, hostileSnapshot, incompleteSnapshot, normalSnapshot, span, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const reporter = new MarkdownReporter(testSanitizer);
const options = { exportedAt };

test('normal fixture agrees with independent hand-calculated accounting', () => {
  const snapshot = deepFreeze(normalSnapshot());
  const before = JSON.stringify(snapshot);
  const { summary: s } = reporter.prepare(snapshot, options);
  assert.equal(s.knownCostUsd, 0.003);
  assert.equal(s.unknownLlmCostCount, 0);
  assert.deepEqual([s.inputTokens, s.outputTokens, s.cacheHitTokens, s.totalTokens], [1500, 150, 200, 1650]);
  assert.deepEqual([s.cumulativeDurationMs, s.observedDurationMs, s.llmDurationMs, s.toolDurationMs], [2300, 2100, 1400, 900]);
  assert.equal(s.toolSuccessRate, 0.75);
  assert.deepEqual([s.executedToolCount, s.blockedToolCount, s.blockAlertCount], [4, 1, 1]);
  assert.deepEqual(s.topTools.map(t => [t.name, t.totalDurationMs, t.executedCount]), [['run_tests', 500, 1], ['read_file', 400, 2], ['stat', 0, 1]]);
  const md = reporter.render(snapshot, options);
  for (const text of ['$0.003000', '1650', '2300 ms', '2100 ms', '75.0%', '接近预算', '重复失败']) assert.ok(md.includes(text));
  assert.equal(JSON.stringify(snapshot), before);
});

test('empty and zero-time reports show unavailable ratios rather than false success', () => {
  const empty = reporter.render(emptySnapshot(), options);
  assert.match(empty, /暂无记录/);
  assert.match(empty, /暂无告警/);
  assert.match(empty, /N\/A/);
  assert.doesNotMatch(empty, /NaN|Infinity/);
  const snapshot = { sessionId: 'session-a', spans: [span({ status: 'blocked' })], alerts: [] };
  const s = reporter.prepare(snapshot, options).summary;
  assert.equal(s.toolSuccessRate, null);
  assert.equal(s.llmDurationRatio, null);
  assert.equal(s.observedDurationMs, 0);
});

test('unknown values and truncated coverage remain explicit', () => {
  const snapshot = deepFreeze(incompleteSnapshot());
  const result = reporter.prepare(snapshot, options);
  assert.equal(result.summary.unknownLlmCostCount, 1);
  assert.equal(result.summary.unknownUsageCount, 1);
  assert.match(result.warnings.join('\n'), /20/);
  assert.match(reporter.render(snapshot, options), /USD） \| 未知/);
  const free = { ...snapshot, spans: [span({ kind: 'llm', costUsd: 0 })] };
  assert.equal(reporter.prepare(free, options).summary.unknownLlmCostCount, 0);
  assert.match(reporter.render(free, options), /\$0\.000000/);
});

test('Markdown contains no raw hostile markup, table delimiters or synthetic secret', () => {
  const md = reporter.render(deepFreeze(hostileSnapshot()), options);
  assert.ok(!md.includes(syntheticSecret));
  assert.ok(!md.includes('<img'));
  assert.ok(!md.includes('</script>'));
  assert.ok(!md.includes('`code`'));
  assert.ok(md.includes('&#124;'));
  assert.ok(md.includes('&lt;'));
});

test('top five sorting is stable and no positive micro-cost is displayed as zero', () => {
  const spans = ['z','c','b','a','d','e'].map((name, index) => span({ name, spanId: String(index), durationMs: 1 }));
  const snapshot = { sessionId: 'session-a', spans, alerts: [] };
  assert.deepEqual(reporter.prepare(snapshot, options).summary.topTools.map(t => t.name), ['a','b','c','d','e']);
  assert.match(reporter.render({ ...snapshot, spans: [span({ costUsd: 1e-8 })] }, options), /&lt; \$0\.000001/);
});

test('invalid or mixed-session input fails with fixed diagnostics', () => {
  const invalidSpans = [span({ durationMs: -1 }), span({ startedAt: NaN }), span({ costUsd: Infinity }),
    span({ sessionId: syntheticSecret }), span({ status: 'blocked', durationMs: 4 }),
    span({ kind: 'llm', usage: { inputTokens: 1, outputTokens: 1, cacheHitTokens: 2 } })];
  for (const item of invalidSpans) {
    assert.throws(() => reporter.prepare({ sessionId: 'session-a', spans: [item], alerts: [] }, options), error => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(syntheticSecret));
      return true;
    });
  }
  assert.throws(() => reporter.prepare({ sessionId: 'session-a', spans: [span(), span()], alerts: [] }, options), /duplicate/);
  assert.throws(() => reporter.prepare(emptySnapshot(), { exportedAt: '2026-02-30T00:00:00.000Z' }), /timestamp/);
  assert.throws(() => reporter.prepare({ ...emptySnapshot(), coverage: { retainedSpans: 1, droppedSpans: 0 } }, options), /coverage/);
});

test('redaction failures never fall back to raw input or reveal the exception', () => {
  const broken = new MarkdownReporter(() => { throw new Error(syntheticSecret); });
  assert.throws(() => broken.render(hostileSnapshot(), options), { message: 'Report redaction failed' });
});

test('aggregate token overflow and unknown cache usage are handled explicitly', () => {
  assert.throws(() => reporter.prepare({ sessionId: 'session-a', alerts: [], spans: [span({ kind: 'llm',
    usage: { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1 } })] }, options), /numeric/);
  const result = reporter.prepare({ sessionId: 'session-a', alerts: [], spans: [span({ kind: 'llm',
    usage: { inputTokens: 100, outputTokens: 5 } })] }, options);
  assert.equal(result.summary.unknownCacheUsageCount, 1);
  assert.match(result.warnings.join('\n'), /缓存/);
});
