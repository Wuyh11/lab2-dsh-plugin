import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProfilerTools } from '../src/tools/ProfilerTools.js';
import type { DshProfilerHost, DshProfilerToolDefinition, ProfilerDisposer, ProfilerResetDependencies } from '../src/tools/ProfilerTools.js';
import type { ReporterSnapshot } from '../src/reporters/MarkdownReporter.js';
import { emptySnapshot, normalSnapshot, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const invocation = () => ({ agent: { session: { id: 'session-a' } }, signal: new AbortController().signal });
const business = (reset?: ProfilerResetDependencies) => new ProfilerTools({ getSessionSnapshot: normalSnapshot }, testSanitizer, undefined, undefined, reset);

/** Lifecycle/registry substitute matching inspected methods; not a running DSH host. */
class TestHost implements DshProfilerHost {
  readonly registered = new Map<string, DshProfilerToolDefinition>();
  readonly released: string[] = [];
  readonly effects: ProfilerDisposer[] = [];
  failName = '';
  failRelease = '';
  failEffect = false;
  readonly tools = {
    register: (definition: DshProfilerToolDefinition): ProfilerDisposer => {
      if (definition.name === this.failName || this.registered.has(definition.name)) throw new Error(syntheticSecret);
      this.registered.set(definition.name, definition);
      let released = false;
      const release = async (): Promise<void> => {
        if (released) return;
        released = true;
        this.released.push(definition.name);
        if (definition.name === this.failRelease) throw new Error(syntheticSecret);
        this.registered.delete(definition.name);
      };
      this.effects.push(release);
      return release;
    },
  };
  effect(callback: () => ProfilerDisposer): ProfilerDisposer {
    if (this.failEffect) throw new Error(syntheticSecret);
    const release = callback();
    this.effects.push(release);
    return release;
  }
  async unload(): Promise<void> {
    for (const release of this.effects.splice(0).reverse()) await release();
  }
  tool(name: string): DshProfilerToolDefinition {
    const tool = this.registered.get(name);
    assert.ok(tool);
    return tool;
  }
}

test('reset requires a valid session, a coordinator, and trusted authorization', async () => {
  const noReset = business();
  assert.deepEqual((await noReset.reset({sessionId:'session-a'})), {ok:false,code:'RESET_NOT_READY',message:'尚未接入统一会话重置协调器和授权策略。'});
  let auth = 0, resets = 0;
  const denied = business({authorize: () => {auth++; return false;}, coordinator:{resetSession(){resets++;}}});
  const invalid = await denied.reset({sessionId:' '});
  assert.ok(!invalid.ok && invalid.code === 'INVALID_SESSION');
  assert.equal(auth,0);
  const result = await denied.reset({sessionId:'session-a'});
  assert.ok(!result.ok && result.code === 'RESET_DENIED');
  assert.equal(auth,1); assert.equal(resets,0);
});

test('reset captures session before approval and waits for the coordinator; errors never imply success', async () => {
  let approve: ((allowed: boolean) => void) | undefined;
  let finish: (() => void) | undefined;
  const calls: string[] = [];
  const tools = business({authorize: ctx => {
    assert.ok(Object.isFrozen(ctx));
    return new Promise(resolve => {approve = resolve;});
  }, coordinator:{resetSession: id => {
    calls.push(id);
    return new Promise<void>(resolve => {finish=resolve;});
  }}});
  const context = {sessionId:'session-a'};
  let settled = false;
  const result = tools.reset(context).then(value => {settled=true; return value;});
  context.sessionId='session-b';
  approve?.(true);
  await Promise.resolve();
  assert.deepEqual(calls,['session-a']); assert.equal(settled,false);
  finish?.(); assert.equal((await result).ok,true);
  for(const failAt of ['authorization','reset']) {
    const failed=business({authorize:()=>{if(failAt==='authorization') throw new Error(syntheticSecret); return true;},
      coordinator:{async resetSession(){throw new Error(syntheticSecret);}}});
    const failure=await failed.reset({sessionId:'session-a'});
    assert.ok(!failure.ok && failure.code==='RESET_FAILED');
    assert.ok(!JSON.stringify(failure).includes(syntheticSecret));
  }
});

test('coordinator contract fixture resets one session and rejects stale generation completions', async () => {
  // This models the REQUIRED upstream contract; it does not retrofit the real collectors.
  const states=new Map(['session-a','session-b'].map(id => [id, {
    epoch:0, snapshot:{...normalSnapshot(),sessionId:id} as ReporterSnapshot,
    loops:3, dedupe:new Set(['budget-warning']), budgetLedger:100,
  }]));
  const a=states.get('session-a')!, b=states.get('session-b')!;
  const oldEpoch=a.epoch;
  const tools=new ProfilerTools({getSessionSnapshot:id=>states.get(id)!.snapshot},testSanitizer,undefined,undefined,{
    authorize:()=>true,coordinator:{resetSession(id){
      const state=states.get(id)!;
      state.epoch++;
      state.snapshot={...emptySnapshot(),sessionId:id};
      state.loops=0; state.dedupe.clear();
      // Retain budget accounting. Any policy allowing budget reset needs explicit upstream approval.
    }},
  });
  assert.equal((await tools.reset({sessionId:'session-a'})).ok,true);
  if(a.epoch===oldEpoch) a.snapshot=normalSnapshot();
  assert.equal(a.snapshot.spans.length,0); assert.equal(a.loops,0); assert.equal(a.dedupe.size,0); assert.equal(a.budgetLedger,100);
  assert.equal(b.snapshot.spans.length,7); assert.equal(b.loops,3); assert.equal(b.dedupe.size,1);
  assert.equal((await tools.reset({sessionId:'session-a'})).ok,true);
  const summary=await tools.summary({sessionId:'session-a'});
  assert.ok(summary.ok); assert.match(summary.markdown,/暂无记录/);
});

test('three raw DSH definitions expose schemas and use only the trusted owning agent session', async () => {
  const host=new TestHost(); const tools=business();
  const registration=await tools.register(host); assert.ok(registration.ok);
  assert.equal(host.registered.size,3);
  const summary=host.tool('profiler_summary');
  assert.deepEqual(summary.output.schema,{type:'string'});
  assert.deepEqual(summary.output.render({},'hello'),[{type:'text',text:'hello'}]);
  assert.equal(summary.parameters.additionalProperties,false);
  assert.deepEqual(host.tool('profiler_export').parameters.required,['format']);
  assert.match(await summary.execute({},invocation()),/1650/);
  await assert.rejects(summary.execute({}, {signal:invocation().signal}),/INVALID_SESSION/);
  for(const args of [null, [], 'bad', {sessionId:'session-b'}, {confirm:true}]) {
    await assert.rejects(summary.execute(args,invocation()),/INVALID_ARGUMENTS/);
  }
  await assert.rejects(host.tool('profiler_reset').execute({confirm:true},invocation()),/INVALID_ARGUMENTS/);
  await assert.rejects(host.tool('profiler_reset').execute({},invocation()),/RESET_NOT_READY/);
  for(const args of [{}, {format:3}, {format:'md',path:3}, {format:'md',sessionId:'session-b'}]) {
    await assert.rejects(host.tool('profiler_export').execute(args,invocation()),/INVALID_ARGUMENTS/);
  }
  await assert.rejects(host.tool('profiler_export').execute({get format(){throw new Error(syntheticSecret);}},invocation()),/^Error: INVALID_ARGUMENTS$/);
  await assert.rejects(host.tool('profiler_export').execute({format:'pdf'},invocation()),/INVALID_EXPORT/);
  await assert.rejects(host.tool('profiler_export').execute({format:'md'},invocation()),/EXPORT_NOT_READY/);
  assert.deepEqual(await registration.dispose(),{ok:true});
});

test('all three registered tools execute successfully through the adapter', async () => {
  const host=new TestHost(); const files=new Map<string,string>(); let resets=0;
  const tools=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,undefined,
    {async write(path,content){files.set(path,content);}},
    {authorize:()=>true,coordinator:{resetSession(id){assert.equal(id,'session-a'); resets++;}}});
  const registration=await tools.register(host); assert.ok(registration.ok);
  assert.match(await host.tool('profiler_summary').execute({},invocation()),/1650/);
  const receipt=JSON.parse(await host.tool('profiler_export').execute({format:'json',path:'report.json'},invocation()));
  assert.equal(receipt.ok,true); assert.equal(receipt.bytes,Buffer.byteLength(files.get('report.json')!));
  assert.equal(JSON.parse(await host.tool('profiler_reset').execute({},invocation())).ok,true);
  assert.equal(resets,1); await registration.dispose();
});

test('duplicate registration and repeated cleanup preserve unrelated tools and disable retained callbacks', async () => {
  const host=new TestHost(), tools=business();
  const registration=await tools.register(host); assert.ok(registration.ok);
  const stale=host.tool('profiler_summary');
  host.tools.register({...stale,name:'unrelated'});
  assert.deepEqual(await tools.register(host),{ok:false,code:'ALREADY_REGISTERED'});
  assert.deepEqual(await business().register(host),{ok:false,code:'REGISTER_FAILED'});
  assert.equal(host.registered.size,4);
  const [first,second]=await Promise.all([registration.dispose(),registration.dispose()]);
  assert.deepEqual(first,{ok:true}); assert.deepEqual(second,first);
  assert.deepEqual([...host.registered.keys()],['unrelated']);
  assert.equal(host.released.length,3);
  await assert.rejects(stale.execute({},invocation()),/PROFILER_INACTIVE/);
  const next=await tools.register(host); assert.ok(next.ok); await next.dispose();
});

test('partial registration and effect failure roll back all acquired registrations', async () => {
  for(const failAt of ['profiler_summary','profiler_export','profiler_reset','effect']) {
    const host=new TestHost(); host.failName=failAt; host.failEffect=failAt==='effect';
    const tools=business();
    assert.deepEqual(await tools.register(host),{ok:false,code:'REGISTER_FAILED'});
    assert.equal(host.registered.size,0);
    host.failName=''; host.failEffect=false;
    const retry=await tools.register(host); assert.ok(retry.ok); await retry.dispose();
  }
});

test('cleanup attempts every handle, reports rejection safely and prevents unsafe re-registration', async () => {
  for(const rollback of [true,false]) {
    const host=new TestHost(), tools=business();
    host.failRelease='profiler_export';
    if(rollback) host.failName='profiler_reset';
    const registration=await tools.register(host);
    if(rollback) assert.deepEqual(registration,{ok:false,code:'ROLLBACK_FAILED'});
    else {
      assert.ok(registration.ok);
      assert.deepEqual(await registration.dispose(),{ok:false,code:'CLEANUP_FAILED'});
      assert.deepEqual(await registration.dispose(),{ok:false,code:'CLEANUP_FAILED'});
    }
    assert.ok(host.released.includes('profiler_summary'));
    assert.deepEqual([...host.registered.keys()],['profiler_export']);
    await assert.rejects(host.tool('profiler_export').execute({format:'md'},invocation()),/PROFILER_INACTIVE/);
    assert.deepEqual(await tools.register(host),{ok:false,code:'ALREADY_REGISTERED'});
  }
});

test('host unload disables retained callbacks and cancels reset awaiting approval', async () => {
  let approve: ((allowed: boolean) => void) | undefined; let resets=0;
  const host=new TestHost();
  const tools=business({authorize:()=>new Promise(resolve=>{approve=resolve;}),coordinator:{resetSession(){resets++;}}});
  const registration=await tools.register(host); assert.ok(registration.ok);
  const reset=host.tool('profiler_reset');
  const pending=reset.execute({},invocation());
  const rejected=assert.rejects(pending,/PROFILER_EXECUTION_FAILED/);
  await host.unload(); approve?.(true); await rejected;
  assert.equal(resets,0); assert.equal(host.registered.size,0);
  await assert.rejects(reset.execute({},invocation()),/PROFILER_INACTIVE/);
  assert.deepEqual(await registration.dispose(),{ok:true});
});

test('caller cancellation blocks reset and export before side effects', async () => {
  let resets=0, writes=0;
  const tools=new ProfilerTools({getSessionSnapshot:normalSnapshot},testSanitizer,undefined,{async write(){writes++;}},
    {authorize:()=>true,coordinator:{resetSession(){resets++;}}});
  const signal=AbortSignal.abort(new Error(syntheticSecret));
  const result=await tools.reset({sessionId:'session-a',signal});
  assert.ok(!result.ok && result.code==='RESET_FAILED');
  assert.ok(!JSON.stringify(result).includes(syntheticSecret));
  assert.equal((await tools.exportReport({sessionId:'session-a',signal},{format:'md'})).ok,false);
  assert.equal(resets,0); assert.equal(writes,0);
  const host=new TestHost(); const registration=await tools.register(host); assert.ok(registration.ok);
  await assert.rejects(host.tool('profiler_summary').execute({}, {...invocation(),signal}),/PROFILER_EXECUTION_FAILED/);
  await registration.dispose();
});


test('unload during an asynchronous export snapshot prevents later file publication', async () => {
  let finish: ((snapshot: ReporterSnapshot) => void) | undefined; let writes=0;
  const host=new TestHost();
  const tools=new ProfilerTools({getSessionSnapshot:()=>new Promise(resolve=>{finish=resolve;})},testSanitizer,undefined,
    {async write(){writes++;}});
  const registration=await tools.register(host); assert.ok(registration.ok);
  const pending=host.tool('profiler_export').execute({format:'json'},invocation());
  const rejected=assert.rejects(pending,/PROFILER_EXECUTION_FAILED/);
  await registration.dispose(); finish?.(normalSnapshot()); await rejected;
  assert.equal(writes,0);
});
