import { hashArgs } from '../redact.js';
import type { AlertEvent, LoopGuardConfig, SessionSnapshot, TraceSpan } from '../types.js';

type ToolHistory = Pick<SessionSnapshot, 'sessionId' | 'toolCallCount' | 'spans'>;

interface Streak {
  readonly tool: string;
  readonly hash: string;
  readonly count: number;
}

interface SessionState {
  seenCalls: number;
  attempts?: Streak;
  failures?: Streak;
}

function advance(last: Streak | undefined, tool: string, hash?: string): Streak | undefined {
  if (!hash) return undefined;
  const count = last?.tool === tool && last.hash === hash ? last.count + 1 : 1;
  return { tool, hash, count };
}

export class LoopDetector {
  private readonly sessions = new Map<string, SessionState>();

  constructor(private readonly config: LoopGuardConfig) {}

  evaluate(history: ToolHistory, tool: string, argsHash: string | undefined, timestamp: number): AlertEvent | undefined {
    const { sessionId, toolCallCount } = history;
    const { maxConsecutiveRepeats: limit, action } = this.config;
    let state = this.sessions.get(sessionId);
    if (!state || toolCallCount < state.seenCalls) {
      state = { seenCalls: 0 };
      this.sessions.set(sessionId, state);
      this.observeResults(history, state, true);
    } else {
      this.observeResults(history, state, false);
    }

    // Count the candidate now. Its outcome cannot count until tools/execute finishes.
    state.attempts = advance(state.attempts, tool, argsHash);
    const repeatedArgs = (state.attempts?.count ?? 0) >= limit;
    const repeatedErrors = state.failures?.tool === tool && state.failures.count >= limit;
    if (!repeatedArgs && !repeatedErrors) return undefined;

    const cause = repeatedArgs ? 'identical arguments' : 'the same error';
    return {
      sessionId, timestamp, rule: 'loop-guard', level: action === 'deny' ? 'block' : 'warn',
      message: `Detected ${limit} consecutive calls to the same tool with ${cause}. Change strategy or request human assistance.`,
    };
  }

  private observeResults(history: ToolHistory, state: SessionState, bootstrap: boolean): void {
    // toolCallCount is cumulative and excludes denied calls. The span buffer is bounded.
    const delta = history.toolCallCount - state.seenCalls;
    const recent: TraceSpan[] = [];
    for (let i = history.spans.length - 1; i >= 0 && recent.length < delta; i--) {
      const span = history.spans[i]!;
      if (span.sessionId === history.sessionId && span.kind === 'tool' && span.status !== 'blocked') {
        recent.push(span);
      }
    }
    // Do not assume that failures were consecutive across an unobserved gap.
    if (recent.length < delta) state.failures = undefined;
    for (const span of recent.reverse()) {
      if (bootstrap) state.attempts = advance(state.attempts, span.name, span.argsHash);
      const summary = span.status === 'error' ? span.errorMessage?.trim().replace(/\s+/g, ' ') : undefined;
      state.failures = advance(state.failures, span.name, summary ? hashArgs(summary) : undefined);
    }
    state.seenCalls = history.toolCallCount;
  }

  resetSession(sessionId: string): void { this.sessions.delete(sessionId); }
  clear(): void { this.sessions.clear(); }
}
