import type { AlertEvent, BudgetConfig, SessionSnapshot } from '../types.js';

type Totals = Pick<SessionSnapshot, 'sessionId' | 'totalCostUsd' | 'totalTokens'>;

export class BudgetGuard {
  private readonly warned = new Set<string>();

  constructor(private readonly limits: BudgetConfig) {}

  evaluate({ sessionId, totalCostUsd, totalTokens }: Totals, timestamp: number): AlertEvent | undefined {
    const { warnUsd, maxUsd, maxTokens } = this.limits;
    const event = { sessionId, timestamp, rule: 'budget-limit' } as const;
    if (totalCostUsd >= maxUsd) {
      return { ...event, level: 'block', message: `Session cost reached the USD ${maxUsd} limit. Review the budget before retrying.` };
    }
    if (maxTokens !== undefined && totalTokens >= maxTokens) {
      return { ...event, level: 'block', message: `Session token limit reached (${maxTokens} tokens). Review the budget before retrying.` };
    }
    if (totalCostUsd >= warnUsd && !this.warned.has(sessionId)) {
      this.warned.add(sessionId);
      return { ...event, level: 'warn', message: `Session cost reached USD ${warnUsd} (limit USD ${maxUsd}).` };
    }
    return undefined;
  }

  resetSession(sessionId: string): void { this.warned.delete(sessionId); }
  clear(): void { this.warned.clear(); }
}
