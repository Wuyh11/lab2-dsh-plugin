export type SpanKind = 'llm' | 'tool';
export type SpanStatus = 'ok' | 'error' | 'blocked';

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheHitTokens?: number;
}

export interface TraceSpan {
  readonly spanId: string;
  readonly sessionId: string;
  readonly turnIndex: number;
  readonly kind: SpanKind;
  readonly name: string;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly status: SpanStatus;
  readonly usage?: TokenUsage;
  readonly costUsd?: number;
  readonly argsHash?: string;
  readonly argsPreview?: string;
  readonly errorMessage?: string;
  readonly outputTokensEstimate?: number;
}

export type AlertLevel = 'warn' | 'block';
export type AlertRule = 'loop-guard' | 'budget-limit' | 'context-bloat';

export interface AlertEvent {
  readonly timestamp: number;
  readonly sessionId: string;
  readonly level: AlertLevel;
  readonly rule: AlertRule;
  readonly message: string;
}

export interface ModelPricing {
  readonly inputPerMillion: number;
  readonly outputPerMillion: number;
  readonly cacheHitPerMillion?: number;
}

export interface BudgetConfig {
  readonly warnUsd: number;
  readonly maxUsd: number;
  readonly maxTokens?: number;
}

export interface LoopGuardConfig {
  readonly maxConsecutiveRepeats: number;
  readonly action: 'warn' | 'deny';
}

export interface ProfilerConfig {
  readonly enabled: boolean;
  readonly budget: BudgetConfig;
  readonly loopGuard: LoopGuardConfig;
  readonly contextWarningRatio: number;
  readonly contextWindowTokens: number;
  readonly maxSpansPerSession: number;
  readonly reportDir?: string;
  readonly pricing: Readonly<Record<string, ModelPricing>>;
}

export interface PartialProfilerConfig {
  readonly enabled?: boolean;
  readonly budget?: Partial<BudgetConfig>;
  readonly loopGuard?: Partial<LoopGuardConfig>;
  readonly contextWarningRatio?: number;
  readonly contextWindowTokens?: number;
  readonly maxSpansPerSession?: number;
  readonly reportDir?: string;
  readonly pricing?: Readonly<Record<string, ModelPricing>>;
}

export interface ToolStatSummary {
  readonly toolName: string;
  readonly callCount: number;
  readonly errorCount: number;
  readonly blockedCount: number;
  readonly totalDurationMs: number;
  readonly avgDurationMs: number;
  readonly maxDurationMs: number;
}

export interface SessionSnapshot {
  readonly sessionId: string;
  readonly startedAt?: number;
  readonly updatedAt?: number;
  readonly turnCount: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalCacheHitTokens: number;
  readonly totalTokens: number;
  readonly latestContextTokens: number;
  readonly totalCostUsd: number;
  readonly totalDurationMs: number;
  readonly llmDurationMs: number;
  readonly toolDurationMs: number;
  readonly toolCallCount: number;
  readonly toolErrorCount: number;
  readonly toolBlockedCount: number;
  readonly toolStats: readonly ToolStatSummary[];
  readonly spans: readonly TraceSpan[];
  readonly alerts: readonly AlertEvent[];
}

export type Disposable = () => void;

export type PreToolDecision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string };

export interface ToolExecutionEvent {
  readonly sessionId?: string;
  readonly turnIndex?: number;
  readonly tool: string;
  readonly args?: unknown;
  readonly signal?: AbortSignal;
}

export interface LlmResponseEvent {
  readonly sessionId?: string;
  readonly turnIndex?: number;
  readonly model: string;
  readonly startedAt?: number;
  readonly durationMs: number;
  readonly usage?: TokenUsage;
  readonly status?: SpanStatus;
  readonly errorMessage?: string;
}

export interface ProfilerToolContext {
  readonly sessionId: string;
}

export interface ProfilerToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters?: Readonly<Record<string, unknown>>;
  readonly execute: (
    args: Readonly<Record<string, unknown>>,
    context: ProfilerToolContext,
  ) => string | Promise<string>;
}

export interface CordisLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface CordisToolsService {
  register(tool: ProfilerToolDefinition): Disposable;
}

export interface CordisLikeContext {
  on(
    event: 'tools/pre-execute',
    listener: (
      exec: ToolExecutionEvent,
      next: () => Promise<PreToolDecision>,
    ) => Promise<PreToolDecision> | PreToolDecision,
  ): Disposable;
  on(
    event: 'tools/execute',
    listener: (
      exec: ToolExecutionEvent,
      next: () => Promise<unknown>,
    ) => Promise<unknown>,
  ): Disposable;
  on(
    event: 'llm/response',
    listener: (event: LlmResponseEvent) => void | Promise<void>,
  ): Disposable;
  on(event: string, listener: (...args: readonly unknown[]) => unknown): Disposable;
  effect(callback: () => Disposable | void): Disposable;
  readonly tools?: CordisToolsService;
  readonly logger?: CordisLogger;
}

export interface ProfilerRuntimeModules {
  readonly onPreExecute?: (
    exec: ToolExecutionEvent,
    next: () => Promise<PreToolDecision>,
  ) => Promise<PreToolDecision> | PreToolDecision;
  readonly onToolExecute?: (
    exec: ToolExecutionEvent,
    next: () => Promise<unknown>,
  ) => Promise<unknown>;
  readonly onLlmResponse?: (event: LlmResponseEvent) => void | Promise<void>;
  readonly onLlmStream?: (
    options: unknown,
    next: () => AsyncIterable<unknown>,
  ) => AsyncIterable<unknown>;
  readonly tools?: readonly ProfilerToolDefinition[];
  readonly getSessionSnapshot?: (sessionId: string) => SessionSnapshot;
  readonly resetSession?: (sessionId: string) => void;
  readonly onDispose?: () => void;
}

export interface ProfilerHandle {
  readonly config: ProfilerConfig;
  readonly active: boolean;
  readonly getSessionSnapshot?: (sessionId: string) => SessionSnapshot;
  readonly resetSession?: (sessionId: string) => void;
  readonly dispose: Disposable;
}
