import { MarkdownReporter, sanitizeReportText } from '../reporters/MarkdownReporter.js';
import type { ProfilerRuntimeModules, ProfilerToolDefinition } from '../types.js';
import { JsonReporter } from '../reporters/JsonReporter.js';
import { HtmlFlamegraphReporter } from '../reporters/HtmlFlamegraphReporter.js';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { ReporterSnapshot, ReportTextSanitizer } from '../reporters/MarkdownReporter.js';

/** Application boundary, not a claim of compatibility with a particular DSH host. */
export interface ProfilerSessionReader {
  getSessionSnapshot(sessionId: string): ReporterSnapshot | Promise<ReporterSnapshot>;
}

/** Must be supplied by the trusted host adapter, never copied from model arguments. */
export interface ProfilerInvocationContext {
  readonly sessionId: string;
  readonly signal?: AbortSignal;
}

export type ProfilerSummaryResult =
  | { readonly ok: true; readonly markdown: string; readonly exportedAt: string }
  | { readonly ok: false; readonly code: 'INVALID_SESSION' | 'SUMMARY_FAILED'; readonly message: string };

/** The coordinator owns atomic store/guard reset and stale in-flight event isolation.
 * It must preserve budget policy or enforce a separately approved budget reset.
 * A TraceStore.resetSession alone does not implement this semantic contract.
 */
export interface SessionResetter {
  resetSession(sessionId: string, signal?: AbortSignal): void | Promise<void>;
}
export interface ProfilerResetDependencies {
  readonly coordinator: SessionResetter;
  /** Trusted host policy/approval only; never derive permission from tool arguments. */
  readonly authorize: (context: ProfilerInvocationContext) => boolean | Promise<boolean>;
}
export type ResetResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly code: 'INVALID_SESSION' | 'RESET_NOT_READY' | 'RESET_DENIED' | 'RESET_FAILED'; readonly message: string };

/** Raw registration shape observed in installed DSH 0.2.1-rc.3, not the team's older mock interface. */
export interface DshProfilerToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly output: {
    readonly schema: { readonly type: 'string' };
    readonly render: (args: unknown, value: string) => { type: 'text'; text: string }[];
  };
  readonly execute: (args: unknown, exec: DshProfilerExecution) => Promise<string>;
}
export interface DshProfilerExecution {
  readonly agent?: { readonly session: { readonly id: string } };
  readonly signal: AbortSignal;
}
export type ProfilerDisposer = () => void | Promise<void>;
export interface DshProfilerHost {
  readonly tools: { register(definition: DshProfilerToolDefinition): ProfilerDisposer };
  /** Real tools.register already owns its registration effect; this effect only gates stale references. */
  effect(callback: () => ProfilerDisposer): ProfilerDisposer;
}
export type CleanupResult = { readonly ok: true } | { readonly ok: false; readonly code: 'CLEANUP_FAILED' };
export type RegistrationResult =
  | { readonly ok: true; readonly dispose: () => Promise<CleanupResult> }
  | { readonly ok: false; readonly code: 'ALREADY_REGISTERED' | 'REGISTER_FAILED' | 'ROLLBACK_FAILED' };

export type ReportFormat = 'md' | 'json' | 'html';
export interface ReportFileWriter {
  write(path: string, content: string): Promise<void>;
}
export type ExportResult =
  | { readonly ok: true; readonly format: ReportFormat; readonly path: string; readonly bytes: number; readonly exportedAt: string }
  | { readonly ok: false; readonly code: 'INVALID_SESSION' | 'INVALID_EXPORT' | 'EXPORT_NOT_READY' | 'EXPORT_FAILED'; readonly message: string };

/** Local filesystem only. Trusted root must already exist; no automatic directory creation. */
export class LocalReportFileWriter implements ReportFileWriter {
  constructor(private readonly root: string, private readonly io: Pick<typeof fs, 'lstat' | 'realpath' | 'open' | 'link' | 'unlink'> = fs) {}

  async write(path: string, content: string): Promise<void> {
    if (!isAbsolute(this.root) || !LocalReportFileWriter.validPath(path)) throw new Error('Invalid export path');
    const rootStat = await this.io.lstat(this.root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Invalid export root');
    const root = await this.io.realpath(this.root);
    const target = resolve(root, path);
    const within = relative(root, target);
    if (!within || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) throw new Error('Invalid export path');
    let parent = root;
    for (const part of path.split('/').slice(0, -1)) {
      parent = join(parent, part);
      const stat = await this.io.lstat(parent);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid export parent');
    }
    if (await this.io.realpath(parent) !== dirname(target)) throw new Error('Invalid export parent');
    const temporary = join(parent, `.profiler-${randomUUID()}.tmp`);
    let created = false;
    try {
      const handle = await this.io.open(temporary, 'wx', 0o600);
      created = true;
      try { await handle.writeFile(content, 'utf8'); } finally { await handle.close(); }
      // Hard-link publication is atomic and refuses an existing file, directory or symlink.
      await this.io.link(temporary, target);
    } finally {
      if (created) await this.io.unlink(temporary);
    }
  }

  static validPath(path: string): boolean {
    return typeof path === 'string' && path.length > 0 && !isAbsolute(path)
      && !/[\\\x00-\x1f\x7f:]/.test(path)
      && path.split('/').every(part => part.length > 0 && part !== '.' && part !== '..');
  }
}

/** Session-scoped diagnostic business operations. Host registration is a separate integration step. */
export class ProfilerTools {
  private readonly markdown: MarkdownReporter;
  private readonly json: JsonReporter;
  private readonly html: HtmlFlamegraphReporter;
  private registrationHeld = false;

  constructor(
    private readonly reader: ProfilerSessionReader,
    sanitizeText: ReportTextSanitizer,
    private readonly now: () => Date = () => new Date(),
    private readonly writer?: ReportFileWriter,
    private readonly resetDependencies?: ProfilerResetDependencies,
  ) {
    this.markdown = new MarkdownReporter(sanitizeText);
    this.json = new JsonReporter(sanitizeText);
    this.html = new HtmlFlamegraphReporter(sanitizeText);
  }

  async reset(context: ProfilerInvocationContext): Promise<ResetResult> {
    const sessionId = context?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.trim()) return { ok: false, code: 'INVALID_SESSION', message: '当前调用缺少有效会话。' };
    if (!this.resetDependencies) return { ok: false, code: 'RESET_NOT_READY', message: '尚未接入统一会话重置协调器和授权策略。' };
    const captured = Object.freeze({ sessionId, signal: context.signal });
    try {
      captured.signal?.throwIfAborted();
      if (await this.resetDependencies.authorize(captured) !== true) return { ok: false, code: 'RESET_DENIED', message: '当前会话重置未获得可信授权。' };
      captured.signal?.throwIfAborted();
      await this.resetDependencies.coordinator.resetSession(sessionId, captured.signal);
      return { ok: true, message: '当前会话已按协调器策略重置。' };
    } catch {
      return { ok: false, code: 'RESET_FAILED', message: '未确认会话重置完成，请检查协调器状态后再重试。' };
    }
  }

  /** Installs exactly once per live instance, retaining only this instance's cleanup handles. */
  async register(host: DshProfilerHost): Promise<RegistrationResult> {
    if (this.registrationHeld) return { ok: false, code: 'ALREADY_REGISTERED' };
    this.registrationHeld = true;
    let active = false;
    const lifetime = new AbortController();
    const deactivate = (): void => { active = false; lifetime.abort(); };
    const disposers: ProfilerDisposer[] = [];
    let disposal: Promise<CleanupResult> | undefined;
    const dispose = (): Promise<CleanupResult> => {
      deactivate();
      return disposal ??= (async () => {
        let failed = false;
        for (const release of disposers.splice(0).reverse()) {
          try { await release(); } catch { failed = true; }
        }
        // Uncertain cleanup retains the registration latch, preventing leaked duplicate tools.
        if (!failed) this.registrationHeld = false;
        return failed ? { ok: false, code: 'CLEANUP_FAILED' } : { ok: true };
      })();
    };
    try {
      for (const tool of this.definitions(lifetime.signal, () => active)) {
        disposers.push(host.tools.register(tool));
      }
      disposers.push(host.effect(() => deactivate));
      active = true;
      return { ok: true, dispose };
    } catch {
      const cleanup = await dispose();
      return { ok: false, code: cleanup.ok ? 'REGISTER_FAILED' : 'ROLLBACK_FAILED' };
    }
  }

  /** Team apply() owns registration and disposal; use the same validation as raw DSH. */
  runtimeTools(signal: AbortSignal): ProfilerToolDefinition[] {
    return this.definitions(signal, () => !signal.aborted).map(tool => ({
      name: tool.name, description: tool.description, parameters: tool.parameters,
      execute: (args, context) => tool.execute(args, {
        agent: { session: { id: context.sessionId.trim() } }, signal,
      }),
    }));
  }

  private definitions(lifetime: AbortSignal, isActive: () => boolean): DshProfilerToolDefinition[] {
    const definitions = [
      ['profiler_summary', '返回当前会话的 Markdown 诊断摘要。'],
      ['profiler_export', '导出当前会话的 md/json/html 报告到已配置目录；不覆盖已有文件。'],
      ['profiler_reset', '经可信宿主授权后重置当前会话；未接入完整协调器时拒绝执行。'],
    ] as const;
    return definitions.map(([name, description]): DshProfilerToolDefinition => {
        const exporting = name === 'profiler_export';
        return {
          name, description,
          parameters: exporting ? {
            type: 'object', properties: { format: { type: 'string', enum: ['md', 'json', 'html'] }, path: { type: 'string' } },
            required: ['format'], additionalProperties: false,
          } : { type: 'object', properties: {}, additionalProperties: false },
          output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
          execute: async (args, exec) => {
            if (!isActive()) throw new Error('PROFILER_INACTIVE');
            // Raw register does not run defineTool's argument validator; validate here as well as declaring schemas.
            let exportArgs: { format: string; path?: string } = { format: '' };
            try {
              if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error();
              const values = args as Record<string, unknown>;
              if (Object.keys(values).some(key => !(exporting && (key === 'format' || key === 'path')))) throw new Error();
              if (exporting) {
                const { format, path } = values;
                if (typeof format !== 'string' || (path !== undefined && typeof path !== 'string')) throw new Error();
                exportArgs = { format, path };
              }
            } catch { throw new Error('INVALID_ARGUMENTS'); }
            let result: ProfilerSummaryResult | ExportResult | ResetResult;
            try {
              const signal = AbortSignal.any([exec.signal, lifetime]);
              signal.throwIfAborted();
              const context = { sessionId: exec.agent?.session.id ?? '', signal };
              result = name === 'profiler_summary' ? await this.summary(context)
                : name === 'profiler_reset' ? await this.reset(context)
                : await this.exportReport(context, exportArgs);
              signal.throwIfAborted();
            } catch { throw new Error('PROFILER_EXECUTION_FAILED'); }
            if (!isActive()) throw new Error('PROFILER_INACTIVE');
            // The real host catches thrown errors and marks the tool outcome failed.
            if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
            return 'markdown' in result ? result.markdown : JSON.stringify(result);
          },
        };
    });
  }

  async exportReport(context: ProfilerInvocationContext, args: { readonly format: string; readonly path?: string }): Promise<ExportResult> {
    const sessionId = context?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.trim()) return { ok: false, code: 'INVALID_SESSION', message: '当前调用缺少有效会话。' };
    const signal = context.signal;
    const format = args?.format;
    if (format !== 'md' && format !== 'json' && format !== 'html') return { ok: false, code: 'INVALID_EXPORT', message: '请选择 md、json 或 html 格式。' };
    const path = args.path ?? `report-${randomUUID()}.${format}`;
    if (!LocalReportFileWriter.validPath(path) || extname(path) !== `.${format}`) return { ok: false, code: 'INVALID_EXPORT', message: '请使用导出目录内的相对文件名，并匹配格式扩展名。' };
    if (!this.writer) return { ok: false, code: 'EXPORT_NOT_READY', message: '尚未配置可信导出目录或文件服务。' };
    try {
      const snapshot = await this.reader.getSessionSnapshot(sessionId);
      if (snapshot.sessionId !== sessionId) throw new Error('Session mismatch');
      const exportedAt = this.now().toISOString();
      const reporter = format === 'md' ? this.markdown : format === 'json' ? this.json : this.html;
      const content = reporter.render(snapshot, { exportedAt });
      signal?.throwIfAborted();
      await this.writer.write(path, content);
      return { ok: true, format, path, bytes: Buffer.byteLength(content, 'utf8'), exportedAt };
    } catch {
      return { ok: false, code: 'EXPORT_FAILED', message: '报告导出未确认成功；请检查目录、权限或文件名。若文件已出现，请核对后再重试。' };
    }
  }

  async summary(context: ProfilerInvocationContext): Promise<ProfilerSummaryResult> {
    // Capture before awaiting so a mutable host context cannot redirect an in-flight invocation.
    const sessionId = context?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      return { ok: false, code: 'INVALID_SESSION', message: '当前调用缺少有效会话。' };
    }
    try {
      const snapshot = await this.reader.getSessionSnapshot(sessionId);
      if (snapshot.sessionId !== sessionId) throw new Error('Session mismatch');
      const exportedAt = this.now().toISOString();
      // No await between receiving the snapshot and rendering; the reader owns atomic capture.
      const markdown = this.markdown.render(snapshot, { exportedAt });
      return { ok: true, markdown, exportedAt };
    } catch {
      // Store, clock, validation and sanitizer exceptions may contain sensitive source data.
      return { ok: false, code: 'SUMMARY_FAILED', message: '会话摘要生成失败，未修改会话状态。' };
    }
  }
}

/** Compose with the team's default runtime before passing it to apply(). */
export function withProfilerTools(
  runtime: ProfilerRuntimeModules,
  writer: ReportFileWriter,
  authorizeReset: ProfilerResetDependencies['authorize'],
): ProfilerRuntimeModules {
  const { getSessionSnapshot, resetSession, onToolExecute } = runtime;
  if (!getSessionSnapshot || !resetSession || !onToolExecute) throw new Error('Incomplete profiler runtime');
  const lifetime = new AbortController();
  const pending = new Map<string, number>();
  const profiler = new ProfilerTools({ getSessionSnapshot }, sanitizeReportText, undefined, writer, {
    authorize: authorizeReset,
    coordinator: {
      resetSession(id) {
        if (pending.has(id)) throw new Error('Session busy');
        resetSession(id);
      },
    },
  });
  const tools = profiler.runtimeTools(lifetime.signal);
  const names = new Set(tools.map(tool => tool.name));
  if (runtime.tools?.some(tool => names.has(tool.name))) throw new Error('Profiler tools already configured');
  return {
    ...runtime,
    tools: [...runtime.tools ?? [], ...tools],
    async onToolExecute(event, next) {
      if (names.has(event.tool)) return next();
      const id = event.sessionId?.trim() || 'unknown';
      pending.set(id, (pending.get(id) ?? 0) + 1);
      try {
        return await onToolExecute(event, next);
      } finally {
        const remaining = pending.get(id)! - 1;
        if (remaining) pending.set(id, remaining);
        else pending.delete(id);
      }
    },
    onDispose() {
      lifetime.abort();
      runtime.onDispose?.();
    },
  };
}
