import { randomUUID } from 'node:crypto';
import { hashArgs, redactSensitive } from '../redact.js';
import type {
  AlertEvent, PreToolDecision, ProfilerConfig, ProfilerRuntimeModules,
  SessionSnapshot, ToolExecutionEvent, TraceSpan,
} from '../types.js';
import { BudgetGuard } from './BudgetGuard.js';
import { ContextMonitor } from './ContextMonitor.js';
import { LoopDetector } from './LoopDetector.js';

/** Structural port implemented by TraceStore, with no dependency on the collector or host. */
export interface GuardStore {
  getSessionSnapshot(sessionId: string): SessionSnapshot;
  recordAlert(event: AlertEvent): void;
  recordSpan(span: TraceSpan): void;
  resetSession(sessionId: string): void;
}

export class PreExecuteMiddleware implements ProfilerRuntimeModules {
  private readonly budget: BudgetGuard;
  private readonly context: ContextMonitor;
  private readonly loops: LoopDetector;

  constructor(
    private readonly store: GuardStore,
    private readonly config: ProfilerConfig,
    private readonly now: () => number = Date.now,
  ) {
    this.budget = new BudgetGuard(config.budget);
    this.context = new ContextMonitor(config);
    this.loops = new LoopDetector(config.loopGuard);
  }

  readonly onPreExecute = async (
    exec: ToolExecutionEvent,
    next: () => Promise<PreToolDecision>,
  ): Promise<PreToolDecision> => {
    // Keep local diagnosis and recovery available even at a hard limit.
    if (this.config.enabled && !['profiler_summary', 'profiler_export', 'profiler_reset'].includes(exec.tool)) {
      try {
        const denied = this.check(exec);
        if (denied) return denied;
      } catch {
        // A broken profiler must not stop the host or expose raw exceptions.
      }
    }
    try {
      return await next();
    } catch {
      // apply() retries next() if this listener throws. A downstream decision
      // failed, so do not replay that middleware or disclose its error text.
      return { kind: 'deny', reason: 'A downstream pre-execution check failed. Review the tool policy before retrying.' };
    }
  };

  private check(exec: ToolExecutionEvent): PreToolDecision | undefined {
    const sessionId = exec.sessionId?.trim() || 'unknown';
    const snapshot = this.store.getSessionSnapshot(sessionId);
    if (snapshot.sessionId !== sessionId) return undefined;
    const timestamp = this.now();
    const budget = this.budget.evaluate(snapshot, timestamp);
    const context = this.context.evaluate(snapshot, timestamp);
    const tool = String(redactSensitive(exec.tool || 'unknown-tool'));
    let argsHash: string | undefined;
    try {
      argsHash = hashArgs(exec.args);
    } catch {
      // Arguments can contain throwing getters. Budget and error checks still apply.
    }
    const loop = budget?.level === 'block'
      ? undefined
      : this.loops.evaluate(snapshot, tool, argsHash, timestamp);

    const alerts = [budget, context, loop];
    for (const alert of alerts) {
      if (!alert) continue;
      try {
        this.store.recordAlert(alert);
      } catch {
        // A reporting failure must not change a decision already made.
      }
    }
    const block = alerts.find(alert => alert?.level === 'block');
    if (!block) return undefined;

    // Denied calls never reach tools/execute, so only this hook can count them.
    try {
      this.store.recordSpan({
        spanId: randomUUID(), sessionId, kind: 'tool', name: tool,
        turnIndex: Number.isSafeInteger(exec.turnIndex) && (exec.turnIndex ?? -1) >= 0 ? exec.turnIndex! : 0,
        startedAt: timestamp, durationMs: 0, status: 'blocked', argsHash,
        errorMessage: block.message,
      });
    } catch {
      // Preserve the denial if storage is unavailable.
    }
    return { kind: 'deny', reason: block.message };
  }

  /** Use from profiler_reset after the host authorizes the reset for this session. */
  readonly resetSession = (sessionId: string): void => {
    const id = sessionId.trim() || 'unknown';
    this.store.resetSession(id);
    this.budget.resetSession(id);
    this.context.resetSession(id);
    this.loops.resetSession(id);
  };

  readonly onDispose = (): void => {
    this.budget.clear();
    this.context.clear();
    this.loops.clear();
  };
}
