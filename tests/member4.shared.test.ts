import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionSnapshot, TraceSpan } from '../src/types.js';
import { MarkdownReporter, sanitizeReportText } from '../src/reporters/MarkdownReporter.js';
import { JsonReporter } from '../src/reporters/JsonReporter.js';
import { HtmlFlamegraphReporter } from '../src/reporters/HtmlFlamegraphReporter.js';
import { ProfilerTools } from '../src/tools/ProfilerTools.js';
import { deepFreeze, exportedAt, normalSnapshot } from './member4.fixtures.js';

function sharedSnapshot(): SessionSnapshot {
  const fixture = normalSnapshot();
  return {
    sessionId: fixture.sessionId, spans: fixture.spans, alerts: fixture.alerts, turnCount: 50, totalInputTokens: 90000, totalOutputTokens: 10000,
    totalCacheHitTokens: 30000, totalTokens: 100000, latestContextTokens: 40000,
    totalCostUsd: 99, totalDurationMs: 90000, llmDurationMs: 80000, toolDurationMs: 10000,
    toolCallCount: 500, toolErrorCount: 50, toolBlockedCount: 20, toolStats: [],
  };
}

test('canonical SessionSnapshot works directly and all-history counters do not overwrite retained-span accounting', () => {
  const snapshot=deepFreeze(sharedSnapshot());
  const before=JSON.stringify(snapshot);
  const report=new MarkdownReporter(sanitizeReportText).prepare(snapshot,{exportedAt});
  assert.equal(report.summary.totalTokens,1650);
  assert.equal(report.summary.knownCostUsd,0.003);
  assert.equal(report.summary.cumulativeDurationMs,2300);
  assert.equal(report.summary.observedDurationMs,2100);
  assert.equal(report.coverage,null);
  assert.ok(report.warnings.some(warning=>warning.includes('覆盖元数据未提供')));
  assert.equal(JSON.stringify(snapshot),before);
});

test('formal redactor covers known secret patterns in every exported text field while preserving numeric token metrics', () => {
  // Deliberately synthetic credentials, assembled so repository secret scanners do not mistake fixtures for live credentials.
  const secret='sk-'+'member4SyntheticOnly123456';
  const bearer='member4SyntheticBearer123';
  const payload=`${secret} Bearer ${bearer} password=member4FakePassword`;
  const base=sharedSnapshot();
  const spans: TraceSpan[]=base.spans.map(span=>({...span,sessionId:payload,name:payload,argsPreview:payload,errorMessage:payload,
    argsHash:'private-hash-field',outputTokensEstimate:987654}));
  const snapshot=deepFreeze({...base,sessionId:payload,spans,alerts:base.alerts.map(alert=>({...alert,sessionId:payload,message:payload}))});
  for(const reporter of [new MarkdownReporter(sanitizeReportText),new JsonReporter(sanitizeReportText),new HtmlFlamegraphReporter(sanitizeReportText)]) {
    const output=reporter.render(snapshot,{exportedAt});
    for(const raw of [secret,bearer,'member4FakePassword','private-hash-field','987654']) assert.ok(!output.includes(raw));
    assert.match(output,/REDACTED/);
    assert.match(output,/1650/);
  }
  const json=JSON.parse(new JsonReporter(sanitizeReportText).render(snapshot,{exportedAt}));
  assert.equal(json.summary.inputTokens,1500);
  assert.equal(json.summary.cacheHitTokens,200);
  assert.ok(!('argsHash' in json.spans[0]));
  assert.ok(!('outputTokensEstimate' in json.spans[0]));
});

test('ProfilerTools consumes the canonical reader and formal sanitizer without casts or a synthetic runtime', async () => {
  const snapshot=sharedSnapshot();
  const writes=new Map<string,string>();
  const tools=new ProfilerTools({getSessionSnapshot:():SessionSnapshot=>snapshot},sanitizeReportText,()=>new Date(exportedAt),{
    async write(path,content){writes.set(path,content);},
  });
  const summary=await tools.summary({sessionId:snapshot.sessionId});
  assert.ok(summary.ok); assert.match(summary.markdown,/1650/);
  const result=await tools.exportReport({sessionId:snapshot.sessionId},{format:'json',path:'shared.json'});
  assert.ok(result.ok);
  assert.equal(JSON.parse(writes.get('shared.json')!).summary.totalTokens,1650);
  const reset=await tools.reset({sessionId:snapshot.sessionId});
  assert.ok(!reset.ok && reset.code==='RESET_NOT_READY');
});
