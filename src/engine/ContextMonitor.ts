import type { AlertEvent, ProfilerConfig, SessionSnapshot } from '../types.js';

type ContextUsage = Pick<SessionSnapshot, 'sessionId' | 'latestContextTokens' | 'totalInputTokens'>;

export class ContextMonitor {
  private readonly lastWarning = new Map<string, number>();

  constructor(private readonly config: Pick<ProfilerConfig, 'contextWindowTokens' | 'contextWarningRatio'>) {}

  evaluate(usage: ContextUsage, timestamp: number): AlertEvent | undefined {
    const { sessionId, latestContextTokens, totalInputTokens } = usage;
    const { contextWindowTokens, contextWarningRatio } = this.config;
    if (latestContextTokens / contextWindowTokens < contextWarningRatio) return undefined;

    // A high-context response always adds input tokens. Subsequent tool calls do not.
    if (this.lastWarning.get(sessionId) === totalInputTokens) return undefined;
    this.lastWarning.set(sessionId, totalInputTokens);
    return {
      sessionId, timestamp, rule: 'context-bloat', level: 'warn',
      message: `Context uses ${latestContextTokens}/${contextWindowTokens} tokens. Summarize earlier turns or trim tool output.`,
    };
  }

  resetSession(sessionId: string): void { this.lastWarning.delete(sessionId); }
  clear(): void { this.lastWarning.clear(); }
}
