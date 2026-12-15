import type {
  CordisLikeContext, Disposable, LlmResponseEvent, PreToolDecision,
  ProfilerToolDefinition, ToolExecutionEvent,
} from '../../src/types.js';

type PreListener = (event: ToolExecutionEvent, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision> | PreToolDecision;
type ExecuteListener = (event: ToolExecutionEvent, next: () => Promise<unknown>) => Promise<unknown>;
type LlmListener = (event: LlmResponseEvent) => void | Promise<void>;
type Listener = (...args: readonly unknown[]) => unknown;

export class MockCordisContext implements CordisLikeContext {
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly cleanups = new Set<Disposable>();
  readonly registeredTools = new Map<string, ProfilerToolDefinition>();
  readonly warnings: string[] = [];
  readonly tools = {
    register: (tool: ProfilerToolDefinition): Disposable => {
      this.registeredTools.set(tool.name, tool);
      return () => { if (this.registeredTools.get(tool.name) === tool) this.registeredTools.delete(tool.name); };
    },
  };
  readonly logger = {
    info: (_message: string): void => undefined,
    warn: (message: string): void => { this.warnings.push(message); },
    error: (_message: string): void => undefined,
  };

  on(event: 'tools/pre-execute', listener: PreListener): Disposable;
  on(event: 'tools/execute', listener: ExecuteListener): Disposable;
  on(event: 'llm/response', listener: LlmListener): Disposable;
  on(event: string, listener: Listener): Disposable;
  on(event: string, listener: (...args: never[]) => unknown): Disposable {
    const group = this.listeners.get(event) ?? new Set<Listener>();
    group.add(listener as Listener);
    this.listeners.set(event, group);
    return () => { group.delete(listener as Listener); if (group.size === 0) this.listeners.delete(event); };
  }

  effect(callback: () => Disposable | void): Disposable {
    const cleanup = callback();
    let active = true;
    const dispose = (): void => {
      if (!active) return;
      active = false;
      this.cleanups.delete(dispose);
      cleanup?.();
    };
    this.cleanups.add(dispose);
    return dispose;
  }

  listenerCount(event?: string): number {
    if (event !== undefined) return this.listeners.get(event)?.size ?? 0;
    return [...this.listeners.values()].reduce((sum, group) => sum + group.size, 0);
  }

  async preExecute(event: ToolExecutionEvent): Promise<PreToolDecision> {
    const chain = [...(this.listeners.get('tools/pre-execute') ?? [])] as PreListener[];
    const dispatch = async (index: number): Promise<PreToolDecision> => {
      const listener = chain[index];
      return listener ? listener(event, () => dispatch(index + 1)) : { kind: 'allow' };
    };
    return dispatch(0);
  }

  async execute(event: ToolExecutionEvent, run: () => Promise<unknown>): Promise<unknown> {
    const decision = await this.preExecute(event);
    if (decision.kind === 'deny') return decision;
    const chain = [...(this.listeners.get('tools/execute') ?? [])] as ExecuteListener[];
    const dispatch = async (index: number): Promise<unknown> => {
      const listener = chain[index];
      return listener ? listener(event, () => dispatch(index + 1)) : run();
    };
    return dispatch(0);
  }

  async llmResponse(event: LlmResponseEvent): Promise<void> {
    for (const listener of [...(this.listeners.get('llm/response') ?? [])] as LlmListener[]) await listener(event);
  }

  async invokeTool(name: string, args: Readonly<Record<string, unknown>>, sessionId: string): Promise<string> {
    const tool = this.registeredTools.get(name);
    if (!tool) throw new Error(`Tool not registered: ${name}`);
    return tool.execute(args, { sessionId });
  }

  dispose(): void {
    for (const cleanup of [...this.cleanups].reverse()) cleanup();
    this.listeners.clear();
    this.registeredTools.clear();
  }
}
