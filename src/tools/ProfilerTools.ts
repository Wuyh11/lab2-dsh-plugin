import { MarkdownReporter } from '../reporters/MarkdownReporter.js';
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
}

export type ProfilerSummaryResult =
  | { readonly ok: true; readonly markdown: string; readonly exportedAt: string }
  | { readonly ok: false; readonly code: 'INVALID_SESSION' | 'SUMMARY_FAILED'; readonly message: string };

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

  constructor(
    private readonly reader: ProfilerSessionReader,
    sanitizeText: ReportTextSanitizer,
    private readonly now: () => Date = () => new Date(),
    private readonly writer?: ReportFileWriter,
  ) {
    this.markdown = new MarkdownReporter(sanitizeText);
    this.json = new JsonReporter(sanitizeText);
    this.html = new HtmlFlamegraphReporter(sanitizeText);
  }

  async exportReport(context: ProfilerInvocationContext, args: { readonly format: string; readonly path?: string }): Promise<ExportResult> {
    const sessionId = context?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.trim()) return { ok: false, code: 'INVALID_SESSION', message: '当前调用缺少有效会话。' };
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
