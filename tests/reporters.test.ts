import assert from 'node:assert/strict';
import test from 'node:test';
import { HtmlFlamegraphReporter } from '../src/reporters/HtmlFlamegraphReporter.js';
import { JsonReporter } from '../src/reporters/JsonReporter.js';
import { sanitizeReportText } from '../src/reporters/MarkdownReporter.js';
import { TraceStore } from '../src/store/TraceStore.js';

test('HTML escapes tool errors and alert text, including script closing tags in embedded JSON', () => {
  const store = new TraceStore();
  const attack = '</script><script>globalThis.pwned=1</script>';
  store.recordSpan({ spanId: '1', sessionId: 'a', turnIndex: 0, kind: 'tool', name: 'shell',
    startedAt: 1, durationMs: 2, status: 'error', errorMessage: attack, argsPreview: attack });
  store.recordAlert({ sessionId: 'a', timestamp: 3, level: 'warn', rule: 'context-bloat', message: attack });
  const html = new HtmlFlamegraphReporter(sanitizeReportText).render(store.getSessionSnapshot('a'), { exportedAt: '2026-01-01T00:00:00.000Z' });
  assert.doesNotMatch(html, /<script>globalThis\.pwned/);
  assert.match(html, /&lt;\/script&gt;&lt;script&gt;globalThis\.pwned/);
  assert.match(html, /\\u003c\/script\\u003e/);
  assert.equal((html.match(/<script\b/g) ?? []).length, 2);
});

test('JSON export masks secrets and excludes private argument hashes', () => {
  const store = new TraceStore();
  const secret = 'sk-' + 'syntheticMember5Key123';
  store.recordSpan({ spanId: '1', sessionId: 'a', turnIndex: 0, kind: 'tool', name: 'shell',
    startedAt: 1, durationMs: 2, status: 'error', argsHash: 'private-hash',
    argsPreview: `apiKey=${secret}`, errorMessage: `failed with ${secret}` });
  const output = new JsonReporter(sanitizeReportText).render(store.getSessionSnapshot('a'), { exportedAt: '2026-01-01T00:00:00.000Z' });
  assert.doesNotMatch(output, /syntheticMember5Key123|private-hash/);
  assert.match(output, /REDACTED/);
  assert.equal(JSON.parse(output).spans[0].argsHash, undefined);
});

test('HTML cockpit renders dark theme, SVG gauge/sparkline, diagnostics and controls safely', () => {
  const store = new TraceStore();
  store.recordSpan({
    spanId: 'l1', sessionId: 's1', turnIndex: 0, kind: 'llm', name: 'deepseek-chat',
    startedAt: 1000, durationMs: 420, status: 'ok',
    usage: { inputTokens: 1000, outputTokens: 120, cacheHitTokens: 400 }, costUsd: 0.0004,
  });
  store.recordSpan({
    spanId: 't1', sessionId: 's1', turnIndex: 0, kind: 'tool', name: 'run_tests',
    startedAt: 1420, durationMs: 380, status: 'error', argsPreview: '{"cmd":"npm test"}', errorMessage: 'boom',
  });
  store.recordSpan({
    spanId: 't2', sessionId: 's1', turnIndex: 1, kind: 'tool', name: 'run_tests',
    startedAt: 1850, durationMs: 0, status: 'blocked', argsPreview: '{"cmd":"npm test"}', errorMessage: 'loop-guard blocked',
  });
  store.recordAlert({ sessionId: 's1', timestamp: 1850, level: 'block', rule: 'loop-guard', message: 'loop-guard blocked' });
  const html = new HtmlFlamegraphReporter(sanitizeReportText).render(
    store.getSessionSnapshot('s1'),
    { exportedAt: '2026-01-01T00:00:00.000Z' },
  );
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /class="gauge-svg"/);
  assert.match(html, /class="sparkline"/);
  assert.match(html, /id="theme-toggle"/);
  assert.match(html, /id="jump-blocked"/);
  assert.match(html, /data-view="flame"/);
  assert.match(html, /data-zoom="2"/);
  assert.match(html, /Prompt 缓存命中率 40\.0%/);
  assert.match(html, /已触发熔断保护/);
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)=/);
});
