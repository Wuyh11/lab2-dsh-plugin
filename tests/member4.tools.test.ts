import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProfilerTools, LocalReportFileWriter } from '../src/tools/ProfilerTools.js';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReporterSnapshot } from '../src/reporters/MarkdownReporter.js';
import { deepFreeze, emptySnapshot, exportedAt, normalSnapshot, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const now = (): Date => new Date(exportedAt);

test('summary reads exactly the trusted current session and preserves the snapshot', async () => {
  const snapshot = deepFreeze(normalSnapshot());
  const before = JSON.stringify(snapshot);
  const reads: string[] = [];
  const tools = new ProfilerTools({ getSessionSnapshot(id) { reads.push(id); return snapshot; } }, testSanitizer, now);
  const result = await tools.summary({ sessionId: 'session-a' });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('Expected summary');
  assert.match(result.markdown, /1650/);
  assert.equal(result.exportedAt, exportedAt);
  assert.deepEqual(reads, ['session-a']);
  assert.equal(JSON.stringify(snapshot), before);
});

test('empty sessions succeed while missing context never falls back to another session', async () => {
  let reads = 0;
  const tools = new ProfilerTools({ getSessionSnapshot() { reads++; return emptySnapshot(); } }, testSanitizer, now);
  assert.equal((await tools.summary({ sessionId: '  ' })).ok, false);
  assert.equal(reads, 0);
  const result = await tools.summary({ sessionId: 'session-a' });
  assert.ok(result.ok);
  assert.match(result.markdown, /暂无记录/);
});

test('cross-session snapshots and backend errors return fixed safe diagnostics', async () => {
  const mismatch = new ProfilerTools({ getSessionSnapshot: () => emptySnapshot() }, testSanitizer, now);
  const result = await mismatch.summary({ sessionId: 'session-b' });
  assert.equal(result.ok, false);
  const broken = new ProfilerTools({ getSessionSnapshot() { throw new Error(syntheticSecret); } }, testSanitizer, now);
  assert.deepEqual(await broken.summary({ sessionId: 'session-a' }), result);
  assert.ok(!JSON.stringify(result).includes(syntheticSecret));
});

test('concurrent summaries keep independent session ids across asynchronous reads', async () => {
  const pending = new Map<string, (snapshot: ReporterSnapshot) => void>();
  const tools = new ProfilerTools({ getSessionSnapshot: id => new Promise(resolve => { pending.set(id, resolve); }) }, testSanitizer, now);
  const context = { sessionId: 'session-a' };
  const a = tools.summary(context);
  context.sessionId = 'session-b';
  const b = tools.summary(context);
  pending.get('session-b')?.({ ...emptySnapshot(), sessionId: 'session-b' });
  pending.get('session-a')?.(normalSnapshot());
  const [ra, rb] = await Promise.all([a, b]);
  assert.ok(ra.ok && rb.ok);
  assert.match(ra.markdown, /会话：session-a/);
  assert.match(rb.markdown, /会话：session-b/);
  assert.match(ra.markdown, /1650/);
  assert.match(rb.markdown, /暂无记录/);
});

test('redaction and invalid clock failures do not return partial reports', async () => {
  const reader = { getSessionSnapshot: () => normalSnapshot() };
  const brokenSanitizer = new ProfilerTools(reader, () => { throw new Error(syntheticSecret); }, now);
  const brokenClock = new ProfilerTools(reader, testSanitizer, () => new Date(NaN));
  for (const tools of [brokenSanitizer, brokenClock]) {
    const result = await tools.summary({ sessionId: 'session-a' });
    assert.equal(result.ok, false);
    assert.ok(!('markdown' in result));
    assert.ok(!JSON.stringify(result).includes(syntheticSecret));
  }
});

test('all formats export to actual files with correct UTF-8 receipts and one snapshot read', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'member4-export-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  let reads = 0;
  const tools = new ProfilerTools({ getSessionSnapshot() { reads++; return normalSnapshot(); } }, testSanitizer, now, new LocalReportFileWriter(root));
  for (const format of ['md', 'json', 'html']) {
    const before = reads;
    const result = await tools.exportReport({ sessionId: 'session-a' }, { format });
    assert.ok(result.ok);
    assert.equal(reads, before + 1);
    const bytes = await fs.readFile(join(root, result.path));
    assert.equal(result.bytes, bytes.length);
    assert.equal(result.exportedAt, exportedAt);
    assert.match(bytes.toString('utf8'), /1650/);
    if (format === 'json') assert.equal(JSON.parse(bytes.toString('utf8')).summary.totalTokens, 1650);
    assert.ok(!result.path.includes('session-a'));
  }
  assert.equal((await fs.readdir(root)).length, 3);
});

test('invalid format and paths reject before reading or writing', async () => {
  let calls = 0;
  const tools = new ProfilerTools({ getSessionSnapshot() { calls++; return normalSnapshot(); } }, testSanitizer, now, { async write() { calls++; } });
  for (const path of ['', '../outside.md', '/tmp/out.md', 'x/../../out.md', 'file:///out.md', 'https://a/x.md', 'C:\\out.md', 'a\\b.md', 'a\0.md', 'a//b.md', 'a/', 'a.json']) {
    const result = await tools.exportReport({sessionId:'session-a'}, {format:'md', path});
    assert.equal(result.ok, false, path);
  }
  assert.equal((await tools.exportReport({sessionId:'session-a'}, {format:'pdf'})).ok,false);
  assert.equal((await tools.exportReport({sessionId:''}, {format:'md'})).ok,false);
  assert.equal(calls,0);
});

test('exclusive publication preserves existing files and handles simultaneous same-name exports', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'member4-collision-'));
  t.after(() => fs.rm(root, {recursive:true,force:true}));
  const writer = new LocalReportFileWriter(root);
  const tools = new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,now,writer);
  await fs.writeFile(join(root,'existing.md'),'original');
  assert.equal((await tools.exportReport({sessionId:'session-a'},{format:'md',path:'existing.md'})).ok,false);
  assert.equal(await fs.readFile(join(root,'existing.md'),'utf8'),'original');
  const results = await Promise.all([1,2].map(() => tools.exportReport({sessionId:'session-a'},{format:'json',path:'collision.json'})));
  assert.equal(results.filter(r => r.ok).length,1);
  assert.equal(JSON.parse(await fs.readFile(join(root,'collision.json'),'utf8')).summary.totalTokens,1650);
  assert.deepEqual((await fs.readdir(root)).sort(),['collision.json','existing.md']);
});

test('missing parents, file parents and symlinks never escape the configured root', async t => {
  const base = await fs.mkdtemp(join(tmpdir(),'member4-paths-'));
  t.after(() => fs.rm(base,{recursive:true,force:true}));
  const root=join(base,'reports'), outside=join(base,'reports-other');
  await fs.mkdir(root); await fs.mkdir(outside);
  await fs.writeFile(join(root,'file'),'original');
  await fs.symlink(outside,join(root,'jump'));
  await fs.symlink(join(outside,'target.md'),join(root,'target.md'));
  await fs.symlink(root,join(base,'root-link'));
  const writer=new LocalReportFileWriter(root);
  for(const path of ['missing/a.md','file/a.md','jump/a.md','target.md','../reports-other/a.md']) await assert.rejects(writer.write(path,'test'));
  await assert.rejects(new LocalReportFileWriter(join(base,'root-link')).write('x.md','test'));
  await assert.rejects(new LocalReportFileWriter(join(base,'missing')).write('x.md','test'));
  assert.deepEqual(await fs.readdir(outside),[]);
  await fs.mkdir(join(root,'nested'));
  await writer.write('nested/ok.md','中文');
  assert.equal(await fs.readFile(join(root,'nested/ok.md'),'utf8'),'中文');
  assert.ok(!(await fs.readdir(root)).some(name=>name.endsWith('.tmp')));
});

test('injected permission, disk-write and publication errors clean temporary files and return failure', async t => {
  const root=await fs.mkdtemp(join(tmpdir(),'member4-io-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const denied = new LocalReportFileWriter(root,{...fs,open:async()=>{throw Object.assign(new Error(syntheticSecret),{code:'EACCES'});}});
  const disk = new LocalReportFileWriter(root,{...fs,open:async(path,flags,mode)=>{
    const handle=await fs.open(path,flags,mode);
    const write=handle.writeFile.bind(handle);
    handle.writeFile=async()=>{await write('partial');throw Object.assign(new Error(syntheticSecret),{code:'ENOSPC'});};
    return handle;
  }});
  const linkFailure=new LocalReportFileWriter(root,{...fs,link:async()=>{throw new Error(syntheticSecret);}});
  for(const writer of [denied,disk,linkFailure]){
    const tools=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,now,writer);
    const result=await tools.exportReport({sessionId:'session-a'},{format:'md',path:'failed.md'});
    assert.equal(result.ok,false);
    assert.ok(!JSON.stringify(result).includes(syntheticSecret));
    assert.deepEqual(await fs.readdir(root),[]);
  }
});

test('unconfigured writer, mixed session and sanitizer failure do not write an export', async () => {
  let writes=0;
  const writer={async write(){writes++;}};
  const unconfigured=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,now);
  const result=await unconfigured.exportReport({sessionId:'session-a'},{format:'md'});
  assert.ok(!result.ok && result.code==='EXPORT_NOT_READY');
  const mixed=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,now,writer);
  assert.equal((await mixed.exportReport({sessionId:'session-b'},{format:'json'})).ok,false);
  const broken=new ProfilerTools({getSessionSnapshot:normalSnapshot},()=>{throw new Error(syntheticSecret);},now,writer);
  assert.equal((await broken.exportReport({sessionId:'session-a'},{format:'html'})).ok,false);
  assert.equal(writes,0);
});

test('cleanup failure is reported honestly even if publication has already succeeded', async t => {
  const root=await fs.mkdtemp(join(tmpdir(),'member4-cleanup-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const writer=new LocalReportFileWriter(root,{...fs,unlink:async()=>{throw new Error(syntheticSecret);}});
  const tools=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,now,writer);
  const result=await tools.exportReport({sessionId:'session-a'},{format:'json',path:'report.json'});
  assert.equal(result.ok,false);
  assert.ok(!JSON.stringify(result).includes(syntheticSecret));
  assert.equal(JSON.parse(await fs.readFile(join(root,'report.json'),'utf8')).summary.totalTokens,1650);
  assert.equal((await fs.readdir(root)).filter(name=>name.endsWith('.tmp')).length,1);
});
