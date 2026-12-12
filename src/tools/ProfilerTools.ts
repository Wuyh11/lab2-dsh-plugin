import { MarkdownReporter } from '../reporters/MarkdownReporter.js';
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

/** Session-scoped diagnostic business operations. Host registration is a separate integration step. */
export class ProfilerTools {
  private readonly markdown: MarkdownReporter;

  constructor(
    private readonly reader: ProfilerSessionReader,
    sanitizeText: ReportTextSanitizer,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.markdown = new MarkdownReporter(sanitizeText);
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
