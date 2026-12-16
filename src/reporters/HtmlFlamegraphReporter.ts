import { MarkdownReporter } from './MarkdownReporter.js';
import type { ReporterRenderOptions, ReporterSnapshot, ReportTextSanitizer } from './MarkdownReporter.js';
import {
  buildBreakerGaugeSvg,
  buildDiagnostics,
  buildSparklineSvg,
  COCKPIT_CSS,
  COCKPIT_SCRIPT,
  escapeHtml,
  formatDuration,
  formatMsNum,
} from './htmlCockpitAssets.js';

/** Offline dark-cockpit flamegraph & diagnostics report. Zero external assets or runtime host dependency. */
export class HtmlFlamegraphReporter {
  private readonly preparer: MarkdownReporter;

  constructor(sanitizeText: ReportTextSanitizer) {
    this.preparer = new MarkdownReporter(sanitizeText);
  }

  render(snapshot: ReporterSnapshot, options: ReporterRenderOptions): string {
    const report = this.preparer.prepare(snapshot, options);
    const s = report.summary;
    const percent = (value: number | null): string => value === null ? 'N/A' : `${(value * 100).toFixed(1)}%`;
    const pctNum = (num: number, den: number): number => den > 0 ? Math.max(0, Math.min(100, (num / den) * 100)) : 0;

    const cost = s.pricedSpanCount === 0 && s.unknownLlmCostCount > 0 ? '未知'
      : s.knownCostUsd > 0 && s.knownCostUsd < 0.000001 ? '< $0.000001' : `$${s.knownCostUsd.toFixed(6)}`;

    // A JSON script element still uses HTML raw-text parsing: neutralize closing tags and separators.
    const data = JSON.stringify(report).replace(/[<>&\u2028\u2029]/g,
      char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

    // Per-turn cost series for the Cost KPI sparkline (deterministic sort by turnIndex).
    const costByTurn = new Map<number, number>();
    for (const span of report.spans) {
      if (span.costUsd !== undefined) {
        costByTurn.set(span.turnIndex, (costByTurn.get(span.turnIndex) ?? 0) + span.costUsd);
      }
    }
    const costSeries = [...costByTurn.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
    const sparklineSvg = buildSparklineSvg(costSeries);

    // Health & Circuit Breaker status
    const errorToolCount = Math.max(0, s.executedToolCount - s.successfulToolCount);
    const warnAlertCount = report.alerts.filter(a => a.level === 'warn').length;
    const breakerLevel: 'tripped' | 'warn' | 'healthy' = (s.blockedToolCount > 0 || s.blockAlertCount > 0)
      ? 'tripped'
      : (warnAlertCount > 0 || errorToolCount > 0)
        ? 'warn'
        : 'healthy';
    const breakerBadgeText = breakerLevel === 'tripped'
      ? '已熔断 Tripped'
      : breakerLevel === 'warn'
        ? '风险预警 Warn'
        : '运行正常 Healthy';
    const gaugeRatio = breakerLevel === 'tripped'
      ? 1
      : breakerLevel === 'warn'
        ? Math.min(0.85, Math.max(0.35, (warnAlertCount + errorToolCount) / Math.max(1, s.executedToolCount + warnAlertCount)))
        : s.spanCount > 0 ? 0.14 : 0.06;
    const gaugeLabel = breakerLevel === 'tripped'
      ? 'TRIPPED'
      : breakerLevel === 'warn'
        ? 'WARN'
        : 'OK';
    const gaugeSvg = buildBreakerGaugeSvg(breakerLevel, gaugeRatio, gaugeLabel);

    // Token breakdown percentages
    const uncachedInput = Math.max(0, s.inputTokens - s.cacheHitTokens);
    const uncachedPct = pctNum(uncachedInput, s.totalTokens);
    const cachePct = pctNum(s.cacheHitTokens, s.totalTokens);
    const outPct = pctNum(s.outputTokens, s.totalTokens);
    const cacheHitRate = s.inputTokens > 0 ? `${((s.cacheHitTokens / s.inputTokens) * 100).toFixed(1)}%` : 'N/A';

    // Tool breakdown percentages
    const totalToolAttempts = s.executedToolCount + s.blockedToolCount;
    const toolOkPct = pctNum(s.successfulToolCount, totalToolAttempts);
    const toolErrPct = pctNum(errorToolCount, totalToolAttempts);
    const toolBlkPct = pctNum(s.blockedToolCount, totalToolAttempts);

    // Duration percentages
    const llmPct = s.llmDurationRatio === null ? 0 : s.llmDurationRatio * 100;
    const toolPct = s.toolDurationRatio === null ? 0 : s.toolDurationRatio * 100;

    // Alert banner (highest severity first)
    const primaryAlert = report.alerts.find(a => a.level === 'block') ?? report.alerts[0];
    const bannerHtml = primaryAlert
      ? `<div class="incident-banner${primaryAlert.level === 'block' ? '' : ' warn-only'}" role="status">`
        + `<div class="incident-body">`
        + `<div class="incident-title">${primaryAlert.level === 'block' ? '异常自动熔断已触发' : '运行期风险预警'} · <span class="mono">${escapeHtml(primaryAlert.rule)}</span>${report.alerts.length > 1 ? `<span class="badge neutral">共 ${report.alerts.length} 条告警</span>` : ''}</div>`
        + `<p class="incident-msg">${escapeHtml(primaryAlert.message)}</p>`
        + `</div>`
        + (s.blockedToolCount > 0
          ? `<button id="jump-blocked" class="btn danger" type="button">定位 ${s.blockedToolCount} 条被拦截调用</button>`
          : '')
        + `</div>`
      : '';

    // Diagnostics cards
    const diagnosticsHtml = buildDiagnostics(report)
      .map(d => `<li class="diag-item ${d.severity}"><div class="diag-title">${escapeHtml(d.title)}</div><p class="diag-detail">${escapeHtml(d.detail)}</p></li>`)
      .join('');

    // Top-5 tools rows with visual bar
    const maxToolTotal = s.topTools.reduce((m, t) => Math.max(m, t.totalDurationMs), 0);
    const toolRows = s.topTools.map(tool => {
      const w = maxToolTotal > 0 ? Math.max(4, Math.round((tool.totalDurationMs / maxToolTotal) * 100)) : 0;
      return `<tr>`
        + `<th scope="row" class="cell-left mono">${escapeHtml(tool.name)}</th>`
        + `<td>${tool.executedCount}</td>`
        + `<td>${tool.errorCount}</td>`
        + `<td>${tool.blockedCount}</td>`
        + `<td><div class="mini-bar-wrap"><span class="mono">${formatMsNum(tool.totalDurationMs)}</span><span class="mini-bar" aria-hidden="true"><i style="width:${w}%"></i></span></div></td>`
        + `<td class="mono">${formatMsNum(tool.maxDurationMs)}</td>`
        + `</tr>`;
    }).join('');

    // Alert timeline rows
    const alertRows = report.alerts.map(alert =>
      `<li class="alert ${alert.level}">`
      + `<div class="alert-head"><strong>${alert.level === 'block' ? '阻断 BLOCK' : '警告 WARN'} · <span class="mono">${escapeHtml(alert.rule)}</span></strong>`
      + `<time class="mono">${new Date(alert.timestamp).toISOString()}</time></div>`
      + `<p>${escapeHtml(alert.message)}</p>`
      + `</li>`,
    ).join('');

    const turnCount = new Set(report.spans.map(sp => sp.turnIndex)).size;
    const coverageText = report.coverage
      ? `保留 ${report.coverage.retainedSpans} 条 · 丢弃 ${report.coverage.droppedSpans} 条`
      : `快照共 ${s.spanCount} 条调用`;

    return `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>dsh-profiler 诊断驾驶舱 · ${escapeHtml(report.sessionId)}</title>
<style>${COCKPIT_CSS}</style></head>
<body><div class="shell">
<header class="topbar">
  <div class="brand">
    <div class="brand-icon" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M12.6 2.5c.3 3.2-1.8 4.9-3.1 6.4-1.5 1.7-2.5 3.3-2.5 5.6a5 5 0 0 0 10 0c0-2.6-1.4-4.7-2.8-6.4-.3 1.4-1.1 2.2-2.1 2.6.8-2.4 1.3-5.2.5-8.2Z" fill="#fff" fill-opacity=".95"/>
        <circle cx="12" cy="15.2" r="2.1" fill="#f59e0b"/>
      </svg>
    </div>
    <div class="brand-text">
      <div class="brand-title">
        <h1>dsh-profiler</h1>
        <span class="badge indigo">Agent 火焰图与熔断诊断仪</span>
        <span class="badge ${breakerLevel}"><i class="dot" aria-hidden="true"></i>${breakerBadgeText}</span>
      </div>
      <div class="brand-meta">
        <span>会话 <strong class="mono">${escapeHtml(report.sessionId)}</strong></span>
        <span>导出 <span class="mono">${report.exportedAt}</span></span>
        <span>${turnCount} 轮 · ${coverageText}</span>
      </div>
    </div>
  </div>
  <div class="actions">
    <button id="theme-toggle" class="btn" type="button">切换浅色主题</button>
    <button id="copy-md" class="btn" type="button">复制 Markdown</button>
    <button id="copy-json" class="btn" type="button">复制 JSON</button>
    <button id="download-json" class="btn primary" type="button">导出 JSON</button>
  </div>
</header>
${bannerHtml}
<dl class="kpi-grid">
  <div class="kpi">
    <div class="kpi-head"><dt>运行总耗时 · Duration</dt><span class="badge neutral">${turnCount} Turns</span></div>
    <dd>${formatDuration(s.cumulativeDurationMs)}</dd>
    <div class="split-bar" aria-hidden="true"><span class="split-seg seg-llm" style="width:${llmPct.toFixed(1)}%"></span><span class="split-seg seg-tool" style="width:${toolPct.toFixed(1)}%"></span></div>
    <div class="kpi-sub">观测跨度 <strong>${s.observedDurationMs === null ? 'N/A' : `${formatMsNum(s.observedDurationMs)} ms`}</strong><br>LLM ${formatMsNum(s.llmDurationMs)} ms (${percent(s.llmDurationRatio)}) · Tool ${formatMsNum(s.toolDurationMs)} ms (${percent(s.toolDurationRatio)})</div>
  </div>
  <div class="kpi cost">
    <div class="kpi-head"><dt>费用估算 · Cost</dt><span class="badge neutral">USD</span></div>
    <dd id="cost">${escapeHtml(cost)}</dd>
    ${sparklineSvg}
    <div class="kpi-sub">已计价 ${s.pricedSpanCount} 次 · 未知费用 LLM ${s.unknownLlmCostCount} 次</div>
  </div>
  <div class="kpi tokens">
    <div class="kpi-head"><dt>Token 与缓存效率</dt><span class="badge indigo">缓存 ${cacheHitRate}</span></div>
    <dd id="tokens">${s.totalTokens}</dd>
    <div class="split-bar" aria-hidden="true"><span class="split-seg seg-uncached" style="width:${uncachedPct.toFixed(1)}%"></span><span class="split-seg seg-cache" style="width:${cachePct.toFixed(1)}%"></span><span class="split-seg seg-out" style="width:${outPct.toFixed(1)}%"></span></div>
    <div class="kpi-sub">输入 ${s.inputTokens}（缓存 ${s.cacheHitTokens}） · 输出 ${s.outputTokens}</div>
  </div>
  <div class="kpi health">
    <div class="kpi-head"><dt>工具执行成功率</dt><span class="badge neutral">${totalToolAttempts} 次请求</span></div>
    <dd id="success">${percent(s.toolSuccessRate)}</dd>
    <div class="split-bar" aria-hidden="true"><span class="split-seg seg-ok" style="width:${toolOkPct.toFixed(1)}%"></span><span class="split-seg seg-err" style="width:${toolErrPct.toFixed(1)}%"></span><span class="split-seg seg-blk" style="width:${toolBlkPct.toFixed(1)}%"></span></div>
    <div class="kpi-sub">成功 ${s.successfulToolCount} · 失败 ${errorToolCount} · 拦截 ${s.blockedToolCount}</div>
  </div>
  <div class="kpi breaker ${breakerLevel}">
    <div class="kpi-head"><dt>死循环与熔断状态</dt><span class="badge ${breakerLevel}">${breakerLevel === 'tripped' ? 'Tripped' : breakerLevel === 'warn' ? 'Warn' : 'Safe'}</span></div>
    <div class="gauge-wrap"><div><dd id="blocked">${s.blockedToolCount}</dd><div class="kpi-sub">拦截次数 · 告警 ${report.alerts.length} 条</div></div>${gaugeSvg}</div>
  </div>
</dl>

<section class="panel" aria-labelledby="timeline-heading">
  <div class="panel-head">
    <div class="panel-title">
      <h2 id="timeline-heading">执行火焰图与时间线 · Execution Flamegraph</h2>
      <span class="panel-sub">按轮次分组展示 LLM 与 Tool 耗时分布，悬停查看速览，点击展开详情</span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <div class="segmented" role="group" aria-label="视图模式">
        <button type="button" data-view="flame" class="active">分层火焰图</button>
        <button type="button" data-view="flat">平铺瀑布</button>
      </div>
      <div class="segmented" role="group" aria-label="时间轴缩放">
        <button type="button" data-zoom="1" class="active">1x</button>
        <button type="button" data-zoom="2">2x</button>
        <button type="button" data-zoom="4">4x</button>
      </div>
    </div>
  </div>
  <div class="legend">
    <span class="legend-item"><i class="swatch root"></i>Session 总跨度</span>
    <span class="legend-item"><i class="swatch turn"></i>Turn 轮次分组</span>
    <span class="legend-item"><i class="swatch llm"></i>LLM 推理</span>
    <span class="legend-item"><i class="swatch ok"></i>Tool 成功 (ok)</span>
    <span class="legend-item"><i class="swatch error"></i>Tool 失败 (error)</span>
    <span class="legend-item"><i class="swatch blocked"></i>熔断拦截 (blocked)</span>
  </div>
  <div class="toolbar">
    <label class="field">调用类型<select id="kind"><option value="">全部类型</option><option value="llm">LLM</option><option value="tool">Tool</option></select></label>
    <label class="field">调用状态<select id="status"><option value="">全部状态</option><option value="ok">成功 ok</option><option value="error">失败 error</option><option value="blocked">拦截 blocked</option></select></label>
    <label class="field">轮次筛选<select id="turn"><option value="">全部轮次</option></select></label>
    <label class="field">排序方式<select id="sort"><option value="time">按开始时间</option><option value="duration">按耗时降序</option><option value="cost">按费用降序</option></select></label>
    <label class="field search">关键词搜索（名称 / 参数 / 错误）<input id="name" type="search" placeholder="输入工具名、参数或报错信息..." autocomplete="off"></label>
    <button id="clear" class="btn" type="button">清除筛选</button>
  </div>
  <div class="flame-scroll">
    <div id="flame-stage" class="flame-stage">
      <div class="axis-row"><span>调用节点（按 Turn / 开始时间）</span><div id="axis-ticks" class="axis-ticks"><span>0 ms</span><span>${s.observedDurationMs ?? 0} ms</span></div></div>
      <ol id="timeline" class="timeline"></ol>
    </div>
  </div>
  <p id="empty" class="panel-sub" hidden></p>
  <div class="pagination">
    <span id="count" role="status" aria-live="polite"></span>
    <div class="page-btns"><button id="prev" class="btn" type="button">上一页</button><button id="next" class="btn" type="button">下一页</button></div>
  </div>
  <noscript><p class="panel-sub">请启用浏览器 JavaScript 查看交互式火焰图与筛选；顶部汇总、诊断与告警表仍可阅读。</p></noscript>
  <div id="detail" class="detail" hidden>
    <div class="detail-head">
      <div class="detail-title"><h3 id="detail-name">调用详情</h3><span id="detail-badge" class="status-pill ok"></span></div>
      <div style="display:flex;gap:8px"><button id="detail-copy" class="btn" type="button">复制 JSON</button><button id="detail-close" class="btn" type="button">关闭</button></div>
    </div>
    <div id="detail-stats" class="detail-stats"></div>
    <div id="detail-callouts"></div>
    <pre id="detail-text" tabindex="0" aria-label="选中调用详情"></pre>
  </div>
</section>

<div class="grid-2">
  <section class="panel" aria-labelledby="chart-heading">
    <div class="panel-head">
      <div class="panel-title"><h2 id="chart-heading">每轮趋势分析 · Turn Analytics</h2></div>
      <div class="segmented" role="group" aria-label="图表切换">
        <button type="button" data-chart="duration" class="active">耗时分布</button>
        <button type="button" data-chart="tokens">Token 与缓存</button>
      </div>
    </div>
    <div id="chart-box" class="chart-box"></div>
    <div id="chart-legend" class="chart-legend"></div>
  </section>
  <section class="panel" aria-labelledby="diag-heading">
    <div class="panel-head"><div class="panel-title"><h2 id="diag-heading">自动诊断摘要 · Diagnostic Insights</h2></div></div>
    <ul class="diag-list">${diagnosticsHtml}</ul>
  </section>
</div>

<section class="panel" aria-labelledby="log-heading">
  <div class="panel-head">
    <div class="panel-title"><h2 id="log-heading">全链路采集明细 · Lifecycle Trace Logs</h2><span class="panel-sub">点击任意一行可在上方详情抽屉查看完整脱敏载荷</span></div>
  </div>
  <div class="table-wrap">
    <table>
      <thead><tr><th>轮次</th><th>相对时间</th><th>类型</th><th>调用名称</th><th>耗时</th><th>Token (In/Out)</th><th>费用</th><th>状态</th><th>参数 / 诊断摘要</th></tr></thead>
      <tbody id="trace-log-body"></tbody>
    </table>
  </div>
  <p id="log-empty" class="panel-sub" hidden>当前筛选条件下暂无调用记录。</p>
</section>

<div class="grid-2">
  <section class="panel" aria-labelledby="tools-heading">
    <div class="panel-head"><div class="panel-title"><h2 id="tools-heading">Top-5 慢工具排行</h2><span class="panel-sub">按累计执行耗时降序（blocked 不计耗时）</span></div></div>
    ${toolRows ? `<div class="table-wrap"><table><thead><tr><th>工具</th><th>执行</th><th>失败</th><th>拦截</th><th>累计 ms</th><th>最长 ms</th></tr></thead><tbody>${toolRows}</tbody></table></div>` : '<p class="panel-sub">暂无工具执行记录。</p>'}
  </section>
  <section class="panel" aria-labelledby="alerts-heading">
    <div class="panel-head"><div class="panel-title"><h2 id="alerts-heading">告警与熔断时间轴</h2><span class="panel-sub">实时记录 loop-guard / budget-limit / context-bloat</span></div></div>
    ${alertRows ? `<ul class="alerts">${alertRows}</ul>` : '<p class="panel-sub">暂无告警或熔断记录。</p>'}
  </section>
</div>

<section class="panel" aria-labelledby="notes-heading">
  <div class="panel-head"><div class="panel-title"><h2 id="notes-heading">数据口径与安全说明</h2></div></div>
  <ul class="notes">${report.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}<li>缓存 Token ${s.cacheHitTokens} 是输入 Token 的子集，不重复计入总 Token。</li><li>费用由插件按定价表估算；普通工具缺少 costUsd 不算未知模型费用。</li><li>火焰图按真实 turnIndex 分组并按开始时间对齐，不臆测未采集的父子嵌套关系；零耗时调用保留最小可见标记。</li><li>所有文本字段已通过注入的脱敏清洗器处理，离线单文件零外部请求。</li></ul>
</section>
<footer><span>dsh-profiler 离线诊断驾驶舱 · 无外部资源依赖 · strict CSP</span><span>schema ${report.schemaVersion}</span></footer>
</div>
<div id="tooltip" class="tooltip" hidden role="tooltip"></div>
<div id="toast" class="toast" hidden role="status" aria-live="polite"></div>
<script type="application/json" id="report-data">${data}</script>
<script>${COCKPIT_SCRIPT}</script>
</body></html>\n`;
  }
}
