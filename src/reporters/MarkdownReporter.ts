/** Member 4's minimal read-only boundary; compatible shared types can satisfy it structurally. */
export interface ReportSpan {
  readonly spanId: string;
  readonly sessionId: string;
  readonly turnIndex: number;
  readonly kind: 'llm' | 'tool';
  readonly name: string;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly status: 'ok' | 'error' | 'blocked';
  readonly usage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    /** Subset of inputTokens, not additional tokens. */
    readonly cacheHitTokens?: number;
  };
  readonly costUsd?: number;
  readonly argsPreview?: string;
  readonly errorMessage?: string;
}

export interface ReportAlert {
  readonly timestamp: number;
  readonly sessionId: string;
  readonly level: 'warn' | 'block';
  readonly rule: 'loop-guard' | 'budget-limit' | 'context-bloat';
  readonly message: string;
}

export interface ReporterSnapshot {
  readonly sessionId: string;
  readonly spans: readonly ReportSpan[];
  readonly alerts: readonly ReportAlert[];
  readonly coverage?: {
    readonly retainedSpans: number;
    readonly droppedSpans: number;
  };
}

export interface ReporterRenderOptions {
  readonly exportedAt: string;
}

/** Inject the team's approved redaction adapter. No implicit identity/pass-through default. */
export type ReportTextSanitizer = (text: string) => string;

export interface ReportToolSummary {
  readonly name: string;
  readonly executedCount: number;
  readonly errorCount: number;
  readonly blockedCount: number;
  readonly totalDurationMs: number;
  readonly maxDurationMs: number;
}

export interface ReportSummary {
  readonly scope: 'retained-spans';
  readonly spanCount: number;
  readonly knownCostUsd: number;
  readonly pricedSpanCount: number;
  readonly unknownLlmCostCount: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheHitTokens: number;
  readonly totalTokens: number;
  readonly unknownUsageCount: number;
  readonly unknownCacheUsageCount: number;
  readonly cumulativeDurationMs: number;
  readonly observedDurationMs: number | null;
  readonly llmDurationMs: number;
  readonly toolDurationMs: number;
  readonly llmDurationRatio: number | null;
  readonly toolDurationRatio: number | null;
  readonly executedToolCount: number;
  readonly successfulToolCount: number;
  readonly toolSuccessRate: number | null;
  readonly blockedToolCount: number;
  readonly blockAlertCount: number;
  readonly topTools: readonly ReportToolSummary[];
}

export interface PreparedReport {
  readonly schemaVersion: '1.0.0';
  readonly exportedAt: string;
  readonly sessionId: string;
  readonly coverage: ReporterSnapshot['coverage'] | null;
  readonly summary: ReportSummary;
  readonly spans: readonly ReportSpan[];
  readonly alerts: readonly ReportAlert[];
  readonly warnings: readonly string[];
}

/** Pure report preparation and Markdown rendering; never reads a store or writes a file. */
export class MarkdownReporter {
  constructor(private readonly sanitizeText: ReportTextSanitizer) {
    if (typeof sanitizeText !== 'function') throw new Error('Report text sanitizer is required');
  }

  prepare(snapshot: ReporterSnapshot, options: ReporterRenderOptions): PreparedReport {
    this.validate(snapshot, options);
    const summary = this.summarize(snapshot);
    const warnings: string[] = [];
    if (!snapshot.coverage) warnings.push('记录覆盖元数据未提供；统计仅覆盖本次快照保留的调用。');
    else if (snapshot.coverage.droppedSpans > 0) {
      warnings.push(`已丢弃 ${snapshot.coverage.droppedSpans} 条记录；当前统计不是完整历史总量。`);
    }
    if (summary.unknownLlmCostCount) warnings.push(`${summary.unknownLlmCostCount} 次 LLM 调用费用未知；费用仅为已知小计。`);
    if (summary.unknownUsageCount) warnings.push(`${summary.unknownUsageCount} 次 LLM 调用未提供 usage；Token 仅为已知小计。`);
    if (summary.unknownCacheUsageCount) warnings.push(`${summary.unknownCacheUsageCount} 次已提供 usage 的调用未提供缓存用量。`);
    // Explicit projection prevents extra raw arguments, credentials, or runtime fields from escaping.
    const spans = snapshot.spans.map((span): ReportSpan => ({
      spanId: this.safeText(span.spanId), sessionId: this.safeText(span.sessionId),
      turnIndex: span.turnIndex, kind: span.kind, name: this.safeText(span.name),
      startedAt: span.startedAt, durationMs: span.durationMs, status: span.status,
      ...(span.usage === undefined ? {} : { usage: {
        inputTokens: span.usage.inputTokens, outputTokens: span.usage.outputTokens,
        ...(span.usage.cacheHitTokens === undefined ? {} : { cacheHitTokens: span.usage.cacheHitTokens }),
      } }),
      ...(span.costUsd === undefined ? {} : { costUsd: span.costUsd }),
      ...(span.argsPreview === undefined ? {} : { argsPreview: this.safeText(span.argsPreview) }),
      ...(span.errorMessage === undefined ? {} : { errorMessage: this.safeText(span.errorMessage) }),
    }));
    const alerts = snapshot.alerts.map((alert): ReportAlert => ({
      timestamp: alert.timestamp, sessionId: this.safeText(alert.sessionId),
      level: alert.level, rule: alert.rule, message: this.safeText(alert.message),
    }));
    return {
      schemaVersion: '1.0.0', exportedAt: options.exportedAt,
      sessionId: this.safeText(snapshot.sessionId),
      coverage: snapshot.coverage ? {
        retainedSpans: snapshot.coverage.retainedSpans, droppedSpans: snapshot.coverage.droppedSpans,
      } : null,
      summary: { ...summary, topTools: summary.topTools.map(tool => ({ ...tool, name: this.safeText(tool.name) })) },
      spans, alerts, warnings,
    };
  }

  render(snapshot: ReporterSnapshot, options: ReporterRenderOptions): string {
    const report = this.prepare(snapshot, options);
    const s = report.summary;
    const money = s.pricedSpanCount === 0 && s.unknownLlmCostCount > 0
      ? '未知'
      : s.knownCostUsd > 0 && s.knownCostUsd < 0.000001
        ? '< $0.000001' : `$${s.knownCostUsd.toFixed(6)}`;
    const percentage = (ratio: number | null): string => ratio === null ? 'N/A' : `${(ratio * 100).toFixed(1)}%`;
    const lines = [
      '# Agent 会话诊断报告', '',
      `会话：${this.markdown(report.sessionId)}`, '', `导出时间：${report.exportedAt}`, '',
      '统计范围：本次快照保留的调用；费用来自上游估算。', '',
      ...(report.coverage ? [`保留 ${report.coverage.retainedSpans} 条，丢弃 ${report.coverage.droppedSpans} 条。`, ''] : []),
      ...(s.spanCount === 0 ? ['暂无记录。', ''] : []),
      '| 指标 | 数值 |', '|---|---:|',
      `| 已知费用小计（USD） | ${this.markdown(money)} |`,
      `| 未知费用 LLM 调用 | ${s.unknownLlmCostCount} |`,
      `| 已知输入 / 输出 / 缓存 Token | ${s.inputTokens} / ${s.outputTokens} / ${s.cacheHitTokens} |`,
      `| 已知总 Token（输入 + 输出） | ${s.totalTokens} |`,
      `| 未提供 usage 的 LLM 调用 | ${s.unknownUsageCount} |`,
      `| 累计调用耗时 | ${s.cumulativeDurationMs} ms |`,
      `| 观测时间跨度 | ${s.observedDurationMs === null ? 'N/A' : `${s.observedDurationMs} ms`} |`,
      `| 工具执行成功率（ok / (ok + error)） | ${percentage(s.toolSuccessRate)} |`,
      `| 工具拦截次数 | ${s.blockedToolCount} |`,
      `| 阻断告警数 | ${s.blockAlertCount} |`, '',
      '缓存 Token 是输入的子集，不重复计入总 Token。普通工具缺少 costUsd 不算未知模型费用。', '',
      '## 累计调用耗时分布', '',
      `- LLM：${s.llmDurationMs} ms（${percentage(s.llmDurationRatio)}）。`,
      `- Tool：${s.toolDurationMs} ms（${percentage(s.toolDurationRatio)}）。`, '',
      '比例以累计调用耗时为分母；并行调用可重叠，累计值不是会话墙钟时长。', '',
      '## Top-5 慢工具', '',
      '| 工具 | 执行次数 | 失败次数 | 拦截次数 | 累计耗时（ms） | 最长一次（ms） |',
      '|---|---:|---:|---:|---:|---:|',
      ...s.topTools.map(t => `| ${this.markdown(t.name)} | ${t.executedCount} | ${t.errorCount} | ${t.blockedCount} | ${t.totalDurationMs} | ${t.maxDurationMs} |`),
      ...(s.topTools.length === 0 ? ['暂无工具执行记录。'] : []), '',
      '按累计执行耗时降序；blocked 不算执行次数或执行耗时。', '',
      '## 告警与熔断记录', '',
      '| 时间（UTC） | 级别 | 规则 | 信息 |', '|---|---|---|---|',
      ...report.alerts.map(a => `| ${new Date(a.timestamp).toISOString()} | ${a.level} | ${a.rule} | ${this.markdown(a.message)} |`),
      ...(report.alerts.length === 0 ? ['暂无告警。'] : []), '',
      '## 数据说明', '',
      ...report.warnings.map(w => `- ${w}`),
      '- 时间戳单位为 epoch ms，耗时单位为 ms；费用为 USD。',
      '- 报告已调用注入的文本清洗器；其覆盖范围取决于团队脱敏策略。', '',
    ];
    return lines.join('\n');
  }

  private safeText(text: string): string {
    try {
      const result = this.sanitizeText(text);
      if (typeof result !== 'string') throw new Error();
      return result;
    } catch {
      // Never include source text or the sanitizer's potentially sensitive exception.
      throw new Error('Report redaction failed');
    }
  }

  private markdown(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
      .replace(/[\\`*_{}\[\]()#+!|~]/g, c => `&#${c.charCodeAt(0)};`)
      .replace(/\r\n|\r|\n/g, ' ');
  }

  private validNumber(value: number, integer = false): void {
    if (!Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) {
      throw new Error('Invalid report numeric value');
    }
  }

  private validTimestamp(value: number): void {
    this.validNumber(value);
    if (!Number.isFinite(new Date(value).getTime())) throw new Error('Invalid report timestamp');
  }

  private validate(snapshot: ReporterSnapshot, options: ReporterRenderOptions): void {
    if (typeof snapshot.sessionId !== 'string' || !snapshot.sessionId.trim()
      || !Array.isArray(snapshot.spans) || !Array.isArray(snapshot.alerts)) throw new Error('Invalid report snapshot');
    if (typeof options.exportedAt !== 'string'
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(options.exportedAt)
      || !Number.isFinite(Date.parse(options.exportedAt))
      || new Date(options.exportedAt).toISOString() !== options.exportedAt) throw new Error('Invalid report export timestamp');
    const ids = new Set<string>();
    for (const span of snapshot.spans) {
      if (span.sessionId !== snapshot.sessionId) throw new Error('Report session mismatch');
      if (typeof span.spanId !== 'string' || !span.spanId || ids.has(span.spanId)) throw new Error('Invalid or duplicate report span id');
      ids.add(span.spanId);
      if (typeof span.name !== 'string' || !['llm', 'tool'].includes(span.kind)
        || !['ok', 'error', 'blocked'].includes(span.status)) throw new Error('Invalid report span');
      for (const text of [span.argsPreview, span.errorMessage]) {
        if (text !== undefined && typeof text !== 'string') throw new Error('Invalid report text');
      }
      this.validNumber(span.turnIndex, true);
      this.validTimestamp(span.startedAt);
      this.validNumber(span.durationMs);
      this.validTimestamp(span.startedAt + span.durationMs);
      if (span.status === 'blocked' && span.durationMs !== 0) throw new Error('Blocked report span must have zero execution duration');
      if (span.costUsd !== undefined) this.validNumber(span.costUsd);
      if (span.usage !== undefined) {
        if (span.kind !== 'llm') throw new Error('Token usage is only supported for LLM report spans');
        this.validNumber(span.usage.inputTokens, true);
        this.validNumber(span.usage.outputTokens, true);
        if (span.usage.cacheHitTokens !== undefined) {
          this.validNumber(span.usage.cacheHitTokens, true);
          if (span.usage.cacheHitTokens > span.usage.inputTokens) throw new Error('Cache tokens must be a subset of input tokens');
        }
      }
    }
    for (const alert of snapshot.alerts) {
      if (alert.sessionId !== snapshot.sessionId) throw new Error('Report session mismatch');
      this.validTimestamp(alert.timestamp);
      if (!['warn', 'block'].includes(alert.level)
        || !['loop-guard', 'budget-limit', 'context-bloat'].includes(alert.rule)
        || typeof alert.message !== 'string') throw new Error('Invalid report alert');
    }
    if (snapshot.coverage) {
      this.validNumber(snapshot.coverage.retainedSpans, true);
      this.validNumber(snapshot.coverage.droppedSpans, true);
      if (snapshot.coverage.retainedSpans !== snapshot.spans.length) throw new Error('Report coverage does not match retained spans');
    }
  }

  private summarize(snapshot: ReporterSnapshot): ReportSummary {
    let knownCostUsd = 0, pricedSpanCount = 0, unknownLlmCostCount = 0;
    let inputTokens = 0, outputTokens = 0, cacheHitTokens = 0, unknownUsageCount = 0, unknownCacheUsageCount = 0;
    let llmDurationMs = 0, toolDurationMs = 0, successfulToolCount = 0, executedToolCount = 0, blockedToolCount = 0;
    let start = Infinity, end = -Infinity;
    const tools = new Map<string, { name: string; executedCount: number; errorCount: number; blockedCount: number; totalDurationMs: number; maxDurationMs: number }>();
    for (const span of snapshot.spans) {
      start = Math.min(start, span.startedAt);
      end = Math.max(end, span.startedAt + span.durationMs);
      if (span.costUsd !== undefined) { knownCostUsd += span.costUsd; pricedSpanCount++; }
      else if (span.kind === 'llm') unknownLlmCostCount++;
      if (span.kind === 'llm') {
        llmDurationMs += span.durationMs;
        if (span.usage) {
          inputTokens += span.usage.inputTokens;
          outputTokens += span.usage.outputTokens;
          cacheHitTokens += span.usage.cacheHitTokens ?? 0;
          if (span.usage.cacheHitTokens === undefined) unknownCacheUsageCount++;
        } else unknownUsageCount++;
      } else {
        const tool = tools.get(span.name) ?? { name: span.name, executedCount: 0, errorCount: 0, blockedCount: 0, totalDurationMs: 0, maxDurationMs: 0 };
        if (span.status === 'blocked') { blockedToolCount++; tool.blockedCount++; }
        else {
          executedToolCount++; tool.executedCount++;
          if (span.status === 'ok') successfulToolCount++;
          else tool.errorCount++;
          toolDurationMs += span.durationMs; tool.totalDurationMs += span.durationMs;
          tool.maxDurationMs = Math.max(tool.maxDurationMs, span.durationMs);
        }
        tools.set(span.name, tool);
      }
    }
    const cumulativeDurationMs = llmDurationMs + toolDurationMs;
    const totalTokens = inputTokens + outputTokens;
    for (const value of [inputTokens, outputTokens, cacheHitTokens, totalTokens]) this.validNumber(value, true);
    for (const value of [knownCostUsd, llmDurationMs, toolDurationMs, cumulativeDurationMs]) this.validNumber(value);
    return {
      scope: 'retained-spans', spanCount: snapshot.spans.length,
      knownCostUsd, pricedSpanCount, unknownLlmCostCount,
      inputTokens, outputTokens, cacheHitTokens, totalTokens, unknownUsageCount, unknownCacheUsageCount,
      cumulativeDurationMs, observedDurationMs: snapshot.spans.length ? end - start : null,
      llmDurationMs, toolDurationMs,
      llmDurationRatio: cumulativeDurationMs ? llmDurationMs / cumulativeDurationMs : null,
      toolDurationRatio: cumulativeDurationMs ? toolDurationMs / cumulativeDurationMs : null,
      executedToolCount, successfulToolCount,
      toolSuccessRate: executedToolCount ? successfulToolCount / executedToolCount : null,
      blockedToolCount, blockAlertCount: snapshot.alerts.filter(a => a.level === 'block').length,
      topTools: [...tools.values()].sort((a, b) => b.totalDurationMs - a.totalDurationMs
        || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).slice(0, 5),
    };
  }
}
