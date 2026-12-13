import { MarkdownReporter } from './MarkdownReporter.js';
import type { ReporterRenderOptions, ReporterSnapshot, ReportTextSanitizer } from './MarkdownReporter.js';

/** Versioned JSON projection sharing exactly the Markdown report's data policy. */
export class JsonReporter {
  private readonly preparer: MarkdownReporter;

  constructor(sanitizeText: ReportTextSanitizer) {
    this.preparer = new MarkdownReporter(sanitizeText);
  }

  render(snapshot: ReporterSnapshot, options: ReporterRenderOptions): string {
    return `${JSON.stringify(this.preparer.prepare(snapshot, options), null, 2)}\n`;
  }
}
