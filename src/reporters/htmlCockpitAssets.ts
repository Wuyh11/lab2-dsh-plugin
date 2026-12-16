import type { PreparedReport } from './MarkdownReporter.js';

export type DiagnosticSeverity = 'critical' | 'warn' | 'good' | 'info';

export interface DiagnosticItem {
  readonly severity: DiagnosticSeverity;
  readonly title: string;
  readonly detail: string;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMsNum(ms: number): string {
  if (Number.isInteger(ms)) return String(ms);
  const rounded = Math.round(ms * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatDuration(ms: number): string {
  if (ms >= 10000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${formatMsNum(ms)} ms`;
}

export function buildSparklineSvg(values: readonly number[]): string {
  const w = 220;
  const h = 24;
  if (values.length === 0) {
    return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><line x1="2" y1="${h - 4}" x2="${w - 2}" y2="${h - 4}" stroke="currentColor" stroke-opacity="0.25" stroke-width="1.5" stroke-dasharray="3 3"/></svg>`;
  }
  const pts = values.length === 1 ? [values[0] ?? 0, values[0] ?? 0] : values;
  const maxVal = Math.max(...pts, 1e-12);
  const padX = 4;
  const padY = 4;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const coords = pts.map((v, i) => {
    const x = padX + (innerW * i) / (pts.length - 1);
    const y = padY + innerH - (v / maxVal) * innerH;
    return [x.toFixed(1), y.toFixed(1)] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
  const last = coords[coords.length - 1] ?? ['4', String(h - 4)];
  const first = coords[0] ?? ['4', String(h - 4)];
  const area = `${line} L${last[0]},${h - 1} L${first[0]},${h - 1} Z`;
  return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">`
    + `<path d="${area}" fill="var(--amber-soft)"/>`
    + `<path d="${line}" fill="none" stroke="var(--amber)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<circle cx="${last[0]}" cy="${last[1]}" r="2.8" fill="var(--amber)"/>`
    + `</svg>`;
}

export function buildBreakerGaugeSvg(
  level: 'tripped' | 'warn' | 'healthy',
  ratio: number,
  centerLabel: string,
): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const arcLength = 157.08; // pi * 50
  const dashOffset = (arcLength * (1 - clamped)).toFixed(2);
  const colorVar = level === 'tripped'
    ? 'var(--crimson)'
    : level === 'warn'
      ? 'var(--amber)'
      : 'var(--emerald)';
  return `<svg class="gauge-svg" viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">`
    + `<path d="M 10 62 A 50 50 0 0 1 110 62" fill="none" stroke="var(--track-bg)" stroke-width="10" stroke-linecap="round"/>`
    + `<path d="M 10 62 A 50 50 0 0 1 110 62" fill="none" stroke="${colorVar}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${arcLength.toFixed(2)}" stroke-dashoffset="${dashOffset}"/>`
    + `<text x="60" y="54" text-anchor="middle" class="gauge-text">${escapeHtml(centerLabel)}</text>`
    + `</svg>`;
}

export function buildDiagnostics(report: PreparedReport): readonly DiagnosticItem[] {
  const items: DiagnosticItem[] = [];
  const s = report.summary;

  if (s.blockedToolCount > 0 || s.blockAlertCount > 0) {
    const firstBlock = report.alerts.find(a => a.level === 'block');
    items.push({
      severity: 'critical',
      title: `已触发熔断保护（拦截 ${s.blockedToolCount} 次工具请求）`,
      detail: firstBlock
        ? `规则 ${firstBlock.rule}：${firstBlock.message}`
        : `检测到 ${s.blockedToolCount} 次高风险重复或超限调用，已在执行前拦截。`,
    });
  }

  const failedToolSpans = report.spans.filter(sp => sp.kind === 'tool' && sp.status === 'error');
  if (failedToolSpans.length > 0) {
    const wastedMs = failedToolSpans.reduce((sum, sp) => sum + sp.durationMs, 0);
    const ratio = s.cumulativeDurationMs > 0
      ? ((wastedMs / s.cumulativeDurationMs) * 100).toFixed(1)
      : '0.0';
    items.push({
      severity: 'warn',
      title: `工具失败重试消耗 ${formatMsNum(wastedMs)} ms（占累计耗时 ${ratio}%）`,
      detail: `共 ${failedToolSpans.length} 次工具执行报错；建议检查失败参数的根因或缩短连续重试上限。`,
    });
  }

  const slowest = s.topTools[0];
  if (slowest && s.cumulativeDurationMs > 0 && slowest.totalDurationMs > 0) {
    const share = ((slowest.totalDurationMs / s.cumulativeDurationMs) * 100).toFixed(1);
    items.push({
      severity: Number(share) >= 40 ? 'warn' : 'info',
      title: `主要工具瓶颈：${slowest.name}（累计 ${formatMsNum(slowest.totalDurationMs)} ms，占比 ${share}%）`,
      detail: `执行 ${slowest.executedCount} 次，失败 ${slowest.errorCount} 次，拦截 ${slowest.blockedCount} 次，单次最长 ${formatMsNum(slowest.maxDurationMs)} ms。`,
    });
  }

  if (s.inputTokens > 0) {
    const cacheRate = (s.cacheHitTokens / s.inputTokens) * 100;
    items.push({
      severity: cacheRate >= 30 ? 'good' : cacheRate > 0 ? 'info' : 'warn',
      title: `Prompt 缓存命中率 ${cacheRate.toFixed(1)}%（${s.cacheHitTokens} / ${s.inputTokens} 输入 Token）`,
      detail: cacheRate >= 30
        ? '上下文前缀复用良好，有效降低了输入 Token 账单。'
        : '缓存命中率偏低，可保持系统提示词与工具定义前缀稳定以提升命中率。',
    });
  }

  if (s.spanCount === 0) {
    items.push({
      severity: 'info',
      title: '当前快照暂无调用轨迹',
      detail: '触发任意 LLM 推理或工具调用后重新导出，即可查看火焰图与诊断分析。',
    });
  } else if (items.length === 0) {
    items.push({
      severity: 'good',
      title: '本次会话运行健康，未触发熔断或失败重试',
      detail: `共记录 ${s.spanCount} 条调用，累计耗时 ${s.cumulativeDurationMs} ms，工具成功率 ${s.toolSuccessRate === null ? 'N/A' : `${(s.toolSuccessRate * 100).toFixed(1)}%`}。`,
    });
  }

  return items;
}

export const COCKPIT_CSS = `
:root{
  color-scheme:dark;
  --bg:#090d16;
  --bg-glow:radial-gradient(1200px 520px at 14% -8%,rgba(79,140,255,.16),transparent 62%),radial-gradient(900px 440px at 88% -6%,rgba(245,158,11,.11),transparent 60%);
  --surface:#111827;
  --surface-2:#162033;
  --surface-3:#1d2a42;
  --border:#24324b;
  --border-strong:#33476b;
  --ink:#e8effa;
  --muted:#8fa3bf;
  --subtle:#697d99;
  --track-bg:rgba(148,163,184,.12);
  --grid-line:rgba(148,163,184,.12);
  --indigo:#4f8cff;
  --indigo-soft:rgba(79,140,255,.18);
  --violet:#a855f7;
  --violet-soft:rgba(168,85,247,.18);
  --emerald:#10b981;
  --emerald-soft:rgba(16,185,129,.16);
  --amber:#f59e0b;
  --amber-soft:rgba(245,158,11,.16);
  --crimson:#f43f5e;
  --crimson-soft:rgba(244,63,94,.16);
  --cyan:#06b6d4;
  --shadow:0 12px 32px rgba(0,0,0,.35);
  --radius:12px;
}
:root[data-theme="light"]{
  color-scheme:light;
  --bg:#f1f5f9;
  --bg-glow:radial-gradient(1200px 500px at 10% -10%,rgba(37,99,235,.09),transparent 60%),radial-gradient(900px 420px at 90% -10%,rgba(217,119,6,.08),transparent 60%);
  --surface:#ffffff;
  --surface-2:#f8fafc;
  --surface-3:#eef2f7;
  --border:#d8e2ee;
  --border-strong:#b8c7db;
  --ink:#0f172a;
  --muted:#475569;
  --subtle:#64748b;
  --track-bg:rgba(15,23,42,.08);
  --grid-line:rgba(15,23,42,.08);
  --indigo:#2563eb;
  --indigo-soft:rgba(37,99,235,.12);
  --violet:#7c3aed;
  --violet-soft:rgba(124,58,237,.12);
  --emerald:#059669;
  --emerald-soft:rgba(5,150,105,.12);
  --amber:#d97706;
  --amber-soft:rgba(217,119,6,.13);
  --crimson:#e11d48;
  --crimson-soft:rgba(225,29,72,.12);
  --cyan:#0891b2;
  --shadow:0 6px 20px rgba(15,23,42,.07);
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  background-color:var(--bg);
  background-image:var(--bg-glow);
  background-attachment:fixed;
  color:var(--ink);
  font:14px/1.55 "Inter","SF Pro Text","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.shell{max-width:1380px;margin:0 auto;padding:22px 24px 56px}
h1,h2,h3,h4{margin:0;font-weight:650;letter-spacing:-.015em}
p{margin:6px 0;overflow-wrap:anywhere}
code,pre,.mono{font-family:"JetBrains Mono","SFMono-Regular",ui-monospace,Menlo,Consolas,monospace}

/* Topbar */
.topbar{
  display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;
  padding:18px 22px;background:var(--surface);border:1px solid var(--border);
  border-radius:var(--radius);box-shadow:var(--shadow);
}
.brand{display:flex;align-items:center;gap:14px;min-width:0}
.brand-icon{
  width:42px;height:42px;border-radius:11px;flex-shrink:0;
  background:linear-gradient(135deg,#f59e0b 0%,#f43f5e 52%,#6366f1 100%);
  display:grid;place-items:center;box-shadow:0 6px 18px rgba(244,63,94,.3);
}
.brand-text{min-width:0}
.brand-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.brand-title h1{font-size:20px;line-height:1.2}
.badge{
  display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;
  font-size:12px;font-weight:600;line-height:1.3;border:1px solid transparent;white-space:nowrap;
}
.badge.healthy{background:var(--emerald-soft);color:var(--emerald);border-color:rgba(16,185,129,.35)}
.badge.warn{background:var(--amber-soft);color:var(--amber);border-color:rgba(245,158,11,.4)}
.badge.tripped{background:var(--crimson-soft);color:var(--crimson);border-color:rgba(244,63,94,.45)}
.badge.neutral{background:var(--surface-3);color:var(--muted);border-color:var(--border)}
.badge.indigo{background:var(--indigo-soft);color:var(--indigo);border-color:rgba(79,140,255,.35)}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
.badge.tripped .dot{box-shadow:0 0 0 4px rgba(244,63,94,.28)}
.brand-meta{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:5px;font-size:12px;color:var(--muted)}
.brand-meta span{display:inline-flex;align-items:center;gap:5px}

.actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
button,select,input{font:inherit;color:inherit}
.btn{
  cursor:pointer;display:inline-flex;align-items:center;gap:6px;
  padding:7px 12px;border-radius:8px;font-size:12.5px;font-weight:550;
  background:var(--surface-2);border:1px solid var(--border);color:var(--ink);
  transition:background .15s,border-color .15s,transform .08s;
}
.btn:hover{background:var(--surface-3);border-color:var(--border-strong)}
.btn:active{transform:translateY(1px)}
.btn:disabled{opacity:.45;cursor:default;transform:none}
.btn.primary{background:var(--indigo-soft);border-color:rgba(79,140,255,.45);color:var(--indigo)}
.btn.primary:hover{background:rgba(79,140,255,.26)}
.btn.danger{background:var(--crimson-soft);border-color:rgba(244,63,94,.45);color:var(--crimson)}
.btn.danger:hover{background:rgba(244,63,94,.26)}
.btn.active{background:var(--indigo);border-color:var(--indigo);color:#fff}
:focus-visible{outline:2px solid var(--indigo);outline-offset:2px}

/* Alert Banner */
.incident-banner{
  margin-top:14px;padding:14px 18px;border-radius:var(--radius);
  display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;
  border:1px solid rgba(244,63,94,.45);
  background:linear-gradient(90deg,rgba(244,63,94,.16),rgba(245,158,11,.1));
}
.incident-banner.warn-only{
  border-color:rgba(245,158,11,.45);
  background:linear-gradient(90deg,rgba(245,158,11,.16),rgba(245,158,11,.05));
}
.incident-body{min-width:0;flex:1}
.incident-title{font-weight:700;font-size:13.5px;color:var(--crimson);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.incident-banner.warn-only .incident-title{color:var(--amber)}
.incident-msg{margin:4px 0 0;font-size:12.5px;color:var(--ink);opacity:.92}

/* 5-Card KPI Grid */
.kpi-grid{
  display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px;margin:16px 0 0;padding:0;
}
.kpi{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:16px 18px;box-shadow:var(--shadow);position:relative;overflow:hidden;
  display:flex;flex-direction:column;justify-content:space-between;min-width:0;
}
.kpi::before{
  content:"";position:absolute;top:0;left:0;right:0;height:3px;background:var(--kpi-accent,var(--indigo));
}
.kpi.cost{--kpi-accent:var(--amber)}
.kpi.tokens{--kpi-accent:var(--cyan)}
.kpi.health{--kpi-accent:var(--emerald)}
.kpi.breaker{--kpi-accent:var(--crimson)}
.kpi.breaker.healthy{--kpi-accent:var(--emerald)}
.kpi.breaker.warn{--kpi-accent:var(--amber)}
.kpi-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.kpi dt{font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}
.kpi dd{
  margin:6px 0 4px;font-size:24px;font-weight:700;line-height:1.18;
  font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.kpi-sub{font-size:11.5px;color:var(--muted);line-height:1.45}
.kpi-row{display:flex;justify-content:space-between;align-items:flex-end;gap:10px}
.split-bar{
  height:7px;border-radius:999px;background:var(--track-bg);overflow:hidden;
  display:flex;margin:8px 0 6px;
}
.split-seg{height:100%;min-width:0}
.seg-llm{background:var(--indigo)}
.seg-tool{background:var(--cyan)}
.seg-uncached{background:var(--indigo)}
.seg-cache{background:var(--emerald)}
.seg-out{background:var(--amber)}
.seg-ok{background:var(--emerald)}
.seg-err{background:var(--crimson)}
.seg-blk{background:var(--amber)}
.sparkline{display:block;width:100%;height:24px;margin:4px 0 6px;opacity:.95}
.gauge-wrap{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px}
.gauge-svg{display:block;flex-shrink:0;width:104px;height:62px}
.gauge-text{fill:var(--ink);font-size:13px;font-weight:700}

/* Panel Sections */
.panel{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:20px 22px;margin-top:16px;box-shadow:var(--shadow);min-width:0;
}
.panel-head{
  display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;
  margin-bottom:14px;
}
.panel-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.panel-title h2{font-size:16px}
.panel-sub{font-size:12.5px;color:var(--muted);margin:0}

/* Segmented Controls & Filters */
.segmented{
  display:inline-flex;background:var(--surface-2);border:1px solid var(--border);
  border-radius:9px;padding:3px;gap:3px;
}
.segmented button{
  border:0;background:transparent;padding:5px 11px;border-radius:6px;
  font-size:12px;font-weight:600;color:var(--muted);cursor:pointer;
}
.segmented button.active{background:var(--indigo);color:#fff}
.segmented button:not(.active):hover{color:var(--ink);background:var(--surface-3)}

.toolbar{
  display:flex;flex-wrap:wrap;gap:10px;align-items:end;
  padding:12px 14px;background:var(--surface-2);border:1px solid var(--border);
  border-radius:10px;margin-bottom:14px;
}
.field{display:grid;gap:4px;font-size:11.5px;color:var(--muted);min-width:116px}
.field.search{flex:1;min-width:180px}
.field input,.field select{
  width:100%;padding:7px 10px;border-radius:7px;font-size:13px;
  background:var(--surface);border:1px solid var(--border-strong);color:var(--ink);
}
.legend{
  display:flex;flex-wrap:wrap;gap:14px;align-items:center;font-size:12px;color:var(--muted);
  margin-bottom:12px;
}
.legend-item{display:inline-flex;align-items:center;gap:6px}
.swatch{width:11px;height:11px;border-radius:3px;display:inline-block}
.swatch.root{background:linear-gradient(90deg,#6366f1,#8b5cf6)}
.swatch.turn{background:rgba(168,85,247,.55);border:1px solid var(--violet)}
.swatch.llm{background:linear-gradient(90deg,#3b82f6,#6366f1)}
.swatch.ok{background:linear-gradient(90deg,#10b981,#14b8a6)}
.swatch.error{background:linear-gradient(90deg,#f43f5e,#e11d48)}
.swatch.blocked{background:repeating-linear-gradient(-45deg,#f59e0b 0 4px,#b45309 4px 8px)}

/* Flamegraph & Waterfall Canvas */
.flame-scroll{overflow-x:auto;padding-bottom:6px}
.flame-stage{min-width:100%}
.axis-row{
  display:grid;grid-template-columns:250px minmax(0,1fr);gap:14px;align-items:center;
  padding:6px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--subtle);
}
.axis-ticks{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
.timeline{list-style:none;padding:0;margin:4px 0 0}

.root-row,.turn-row{
  display:grid;grid-template-columns:250px minmax(0,1fr);gap:14px;align-items:center;
  padding:7px 8px;border-radius:7px;margin-top:4px;
}
.root-row{background:var(--surface-2);border:1px solid var(--border)}
.turn-row{
  background:transparent;border:0;width:100%;text-align:left;cursor:pointer;
  border-bottom:1px dashed var(--border);
}
.turn-row:hover{background:var(--surface-2)}
.turn-label{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:650;min-width:0}
.turn-caret{display:inline-block;width:14px;color:var(--muted);font-size:10px;transition:transform .15s}
.turn-row[aria-expanded="false"] .turn-caret{transform:rotate(-90deg)}
.turn-meta{font-size:11px;color:var(--muted);font-weight:450;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.span-button{
  display:grid;grid-template-columns:250px minmax(0,1fr);gap:14px;align-items:center;
  width:100%;text-align:left;padding:7px 8px;border:0;border-bottom:1px solid var(--grid-line);
  background:transparent;border-radius:6px;cursor:pointer;transition:background .12s;
}
.span-button.indented .span-label{padding-left:18px;border-left:2px solid var(--border)}
.span-button:hover{background:var(--surface-2)}
.span-button[aria-expanded="true"]{background:var(--indigo-soft);border-bottom-color:rgba(79,140,255,.45)}
.span-label{min-width:0;display:grid;gap:2px}
.span-name-row{display:flex;align-items:center;gap:6px;min-width:0}
.kind-tag{
  font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;text-transform:uppercase;flex-shrink:0;
}
.kind-tag.llm{background:var(--indigo-soft);color:var(--indigo)}
.kind-tag.tool{background:var(--emerald-soft);color:var(--emerald)}
.kind-tag.tool.error{background:var(--crimson-soft);color:var(--crimson)}
.kind-tag.tool.blocked{background:var(--amber-soft);color:var(--amber)}
.span-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:550}
.span-meta{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}

.track{
  height:26px;position:relative;border-radius:5px;
  background:repeating-linear-gradient(90deg,var(--grid-line) 0 1px,transparent 1px 20%);
  overflow:hidden;
}
.bar{
  position:absolute;top:3px;height:20px;line-height:20px;border-radius:5px;min-width:6px;max-width:100%;
  display:block;padding:0 7px;overflow:hidden;
  font-size:11px;font-weight:600;color:#fff;white-space:nowrap;text-overflow:ellipsis;
  box-shadow:0 2px 8px rgba(0,0,0,.22);
}
.bar.root-bar{background:linear-gradient(90deg,#4f46e5,#7c3aed);top:2px;height:22px;line-height:22px}
.bar.turn-bar{background:var(--violet-soft);border:1px solid rgba(168,85,247,.5);color:var(--ink);box-shadow:none;line-height:18px}
.bar.llm{background:linear-gradient(90deg,#2563eb,#6366f1)}
.bar.tool.ok{background:linear-gradient(90deg,#059669,#10b981)}
.bar.error{background:linear-gradient(90deg,#e11d48,#f43f5e)}
.bar.blocked{
  background:repeating-linear-gradient(-45deg,#d97706 0 5px,#92400e 5px 10px);
  border:1px solid #fbbf24;color:#fff;line-height:18px;text-align:center;
  box-shadow:0 0 12px rgba(245,158,11,.38);
}
.bar.zero{min-width:10px;border-radius:4px}

.pagination{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:12px;font-size:12.5px;color:var(--muted)}
.page-btns{display:flex;gap:8px;align-items:center}

/* Inspector Drawer */
.detail{
  margin-top:16px;padding:18px 20px;border-radius:10px;
  background:var(--surface-2);border:1px solid var(--indigo);
  box-shadow:0 10px 28px rgba(0,0,0,.25);
}
.detail-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
.detail-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.detail-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:12px}
.detail-stat{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 12px}
.detail-stat span{display:block;font-size:11px;color:var(--muted)}
.detail-stat strong{font-size:14px;font-variant-numeric:tabular-nums}
.detail-callout{
  padding:10px 12px;border-radius:8px;margin-bottom:10px;font-size:12.5px;
  background:var(--surface);border:1px solid var(--border);
}
.detail-callout.error-box{border-color:rgba(244,63,94,.45);background:var(--crimson-soft)}
.detail-callout.block-box{border-color:rgba(245,158,11,.5);background:var(--amber-soft)}
.detail-callout-label{font-size:11px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:4px}
.detail pre{
  white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:1.6;
  background:var(--surface);border:1px solid var(--border);border-radius:8px;
  padding:12px 14px;margin:0;max-height:320px;overflow:auto;
}

/* Two-Column Analytics Grid */
.grid-2{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px;margin-top:16px}
.grid-2 > .panel{margin-top:0}
.chart-box{width:100%;min-height:220px;display:flex;flex-direction:column;justify-content:center}
.chart-svg{width:100%;height:auto;display:block}
.chart-label{fill:var(--muted);font-size:11px}
.chart-val{fill:var(--ink);font-size:10.5px;font-weight:600}
.chart-grid{stroke:var(--grid-line);stroke-width:1}
.chart-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:8px}

/* Diagnostics List */
.diag-list{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.diag-item{
  padding:12px 14px;border-radius:9px;background:var(--surface-2);
  border:1px solid var(--border);border-left:4px solid var(--indigo);
}
.diag-item.critical{border-left-color:var(--crimson);background:var(--crimson-soft)}
.diag-item.warn{border-left-color:var(--amber)}
.diag-item.good{border-left-color:var(--emerald)}
.diag-title{font-weight:650;font-size:13px;margin-bottom:3px}
.diag-detail{font-size:12px;color:var(--muted);margin:0}

/* Tables */
.table-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:10px 12px;text-align:right;border-bottom:1px solid var(--border);font-variant-numeric:tabular-nums}
th:first-child,td:first-child{text-align:left}
thead th{
  font-size:11.5px;font-weight:650;text-transform:uppercase;letter-spacing:.03em;
  color:var(--muted);white-space:nowrap;background:var(--surface-2);
}
tbody tr.clickable{cursor:pointer;transition:background .12s}
tbody tr.clickable:hover{background:var(--surface-2)}
.cell-left{text-align:left;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mini-bar-wrap{display:flex;align-items:center;justify-content:flex-end;gap:8px}
.mini-bar{width:64px;height:6px;border-radius:999px;background:var(--track-bg);overflow:hidden;flex-shrink:0}
.mini-bar i{display:block;height:100%;background:linear-gradient(90deg,var(--indigo),var(--cyan));border-radius:999px}
.status-pill{
  display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;
  font-size:11.5px;font-weight:600;white-space:nowrap;
}
.status-pill.ok{background:var(--emerald-soft);color:var(--emerald)}
.status-pill.error{background:var(--crimson-soft);color:var(--crimson)}
.status-pill.blocked{background:var(--amber-soft);color:var(--amber)}

/* Alerts Timeline */
.alerts{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.alert{
  padding:12px 14px;border-radius:9px;background:var(--surface-2);
  border:1px solid var(--border);border-left:4px solid var(--amber);
}
.alert.block{border-left-color:var(--crimson);background:var(--crimson-soft)}
.alert-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.alert strong{font-size:13px;color:var(--amber)}
.alert.block strong{color:var(--crimson)}
.alert time{font-size:11.5px;color:var(--muted)}
.alert p{margin:6px 0 0;font-size:12.5px}

/* Notes & Footer */
.notes{padding-left:18px;margin:8px 0 0;color:var(--muted);font-size:12.5px;display:grid;gap:4px}
footer{
  margin-top:20px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;
  color:var(--subtle);font-size:12px;padding:0 4px;
}

/* Floating Tooltip & Toast */
.tooltip{
  position:fixed;z-index:50;pointer-events:none;max-width:340px;
  background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:10px;
  padding:10px 12px;font-size:12px;line-height:1.5;box-shadow:0 14px 34px rgba(0,0,0,.45);
}
.tooltip-title{font-weight:700;font-size:12.5px;margin-bottom:4px;word-break:break-word}
.tooltip-grid{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;color:#cbd5e1}
.tooltip-grid b{color:#94a3b8;font-weight:500}
.tooltip-note{margin-top:6px;padding-top:6px;border-top:1px solid rgba(148,163,184,.25);color:#fca5a5;word-break:break-word}
.toast{
  position:fixed;right:20px;bottom:20px;z-index:60;
  background:var(--surface);color:var(--ink);border:1px solid var(--indigo);
  border-radius:10px;padding:10px 14px;font-size:12.5px;font-weight:600;
  box-shadow:var(--shadow);
}
[hidden]{display:none!important}

@media(max-width:1120px){
  .kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
  .grid-2{grid-template-columns:1fr}
}
@media(max-width:740px){
  .shell{padding:14px 12px 44px}
  .kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .detail-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .axis-row,.root-row,.turn-row,.span-button{grid-template-columns:minmax(0,1fr);gap:6px}
  .span-button.indented .span-label{padding-left:10px}
}
`;

/**
 * Pure client-side interactivity for the offline cockpit report.
 * Security invariants:
 * - Zero external requests, zero innerHTML with report data.
 * - Never embeds closing script tags or raw HTML strings.
 */
export const COCKPIT_SCRIPT = `(() => {
  'use strict';
  const report = JSON.parse(document.getElementById('report-data').textContent);
  const allSpans = report.spans
    .map((span, index) => ({ span, index }))
    .sort((a, b) => a.span.startedAt - b.span.startedAt || a.index - b.index);

  const byId = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svgEl = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    return node;
  };

  const range = report.summary.observedDurationMs || 0;
  const start = allSpans.length ? allSpans[0].span.startedAt : 0;
  const statusLabel = { ok: '成功', error: '失败', blocked: '拦截' };
  const pageSize = 100;

  let viewMode = 'flame';
  let chartMode = 'duration';
  let zoom = 1;
  let page = 0;
  let selectedIndex = -1;
  let filtered = allSpans;
  const collapsedTurns = new Set();

  const kindSel = byId('kind');
  const statusSel = byId('status');
  const turnSel = byId('turn');
  const sortSel = byId('sort');
  const nameInput = byId('name');
  const timelineList = byId('timeline');
  const logBody = byId('trace-log-body');
  const tooltip = byId('tooltip');
  const toast = byId('toast');
  const stage = byId('flame-stage');

  function fmtMsNum(ms) {
    if (Number.isInteger(ms)) return String(ms);
    const r = Math.round(ms * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  function fmtMs(ms) {
    if (ms >= 10000) return (ms / 1000).toFixed(1) + ' s';
    if (ms >= 1000) return (ms / 1000).toFixed(2) + ' s';
    return fmtMsNum(ms) + ' ms';
  }
  function fmtCost(v) {
    if (v === undefined || v === null) return '—';
    if (v > 0 && v < 0.000001) return '< $0.000001';
    return '$' + v.toFixed(6);
  }
  let toastTimer = 0;
  function showToast(msg) {
    toast.textContent = msg;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2200);
  }
  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(okMsg);
        return;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(okMsg);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  }

  // Populate turn selector
  const uniqueTurns = [...new Set(allSpans.map(x => x.span.turnIndex))].sort((a, b) => a - b);
  for (const t of uniqueTurns) {
    const opt = el('option', '', '第 ' + t + ' 轮 (Turn ' + t + ')');
    opt.value = String(t);
    turnSel.append(opt);
  }

  // Axis ticks
  function updateAxis() {
    const ticks = byId('axis-ticks');
    ticks.replaceChildren();
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = Math.round((range * i) / steps);
      ticks.append(el('span', '', i === 0 ? '0 ms' : fmtMs(val)));
    }
    stage.style.width = (zoom * 100) + '%';
  }

  // Hover tooltip
  function showTip(evt, span) {
    tooltip.replaceChildren();
    tooltip.append(el('div', 'tooltip-title', span.name));
    const grid = el('div', 'tooltip-grid');
    const pairs = [
      ['类型 / 状态', span.kind.toUpperCase() + ' · ' + statusLabel[span.status] + ' (' + span.status + ')'],
      ['轮次', 'Turn ' + span.turnIndex],
      ['耗时', fmtMs(span.durationMs) + ' (起点 +' + fmtMs(span.startedAt - start) + ')'],
    ];
    if (span.usage) {
      pairs.push(['Token', 'In ' + span.usage.inputTokens + ' / Out ' + span.usage.outputTokens + (span.usage.cacheHitTokens ? ' / Cache ' + span.usage.cacheHitTokens : '')]);
    }
    if (span.costUsd !== undefined) {
      pairs.push(['费用', fmtCost(span.costUsd)]);
    }
    for (const [k, v] of pairs) {
      grid.append(el('b', '', k), el('span', '', v));
    }
    tooltip.append(grid);
    if (span.errorMessage) {
      tooltip.append(el('div', 'tooltip-note', span.errorMessage.slice(0, 180)));
    } else if (span.argsPreview) {
      const note = el('div', 'tooltip-note', '参数：' + span.argsPreview.slice(0, 140));
      note.style.color = '#cbd5e1';
      tooltip.append(note);
    }
    tooltip.hidden = false;
    moveTip(evt);
  }
  function moveTip(evt) {
    if (tooltip.hidden) return;
    const pad = 14;
    const rect = tooltip.getBoundingClientRect();
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    if (x + rect.width > window.innerWidth - 10) x = Math.max(10, evt.clientX - rect.width - pad);
    if (y + rect.height > window.innerHeight - 10) y = Math.max(10, evt.clientY - rect.height - pad);
    tooltip.style.left = x + 'px';
    tooltip.style.top = y + 'px';
  }
  function hideTip() { tooltip.hidden = true; }

  // Inspector panel
  function openInspector(item, scroll) {
    const { span, index } = item;
    selectedIndex = index;
    for (const btn of timelineList.querySelectorAll('.span-button')) {
      btn.setAttribute('aria-expanded', btn.dataset.index === String(index) ? 'true' : 'false');
    }
    const detail = byId('detail');
    byId('detail-name').textContent = span.name;
    const badge = byId('detail-badge');
    badge.className = 'status-pill ' + span.status;
    badge.textContent = span.kind.toUpperCase() + ' · ' + statusLabel[span.status] + ' · Turn ' + span.turnIndex;

    const stats = byId('detail-stats');
    stats.replaceChildren();
    const statItems = [
      ['执行耗时', fmtMsNum(span.durationMs) + ' ms'],
      ['相对起点', '+' + fmtMsNum(span.startedAt - start) + ' ms'],
      ['Token 用量', span.usage ? (span.usage.inputTokens + span.usage.outputTokens) + ' (In ' + span.usage.inputTokens + ' / Out ' + span.usage.outputTokens + ')' : '—'],
      ['预估费用', fmtCost(span.costUsd)],
    ];
    for (const [k, v] of statItems) {
      const card = el('div', 'detail-stat');
      card.append(el('span', '', k), el('strong', '', v));
      stats.append(card);
    }

    const callouts = byId('detail-callouts');
    callouts.replaceChildren();
    if (span.argsPreview) {
      const box = el('div', 'detail-callout');
      box.append(el('div', 'detail-callout-label', '脱敏参数摘要 (argsPreview)'), el('div', 'mono', span.argsPreview));
      callouts.append(box);
    }
    if (span.errorMessage) {
      const box = el('div', 'detail-callout ' + (span.status === 'blocked' ? 'block-box' : 'error-box'));
      box.append(el('div', 'detail-callout-label', span.status === 'blocked' ? '熔断阻断原因' : '错误信息'), el('div', 'mono', span.errorMessage));
      callouts.append(box);
    }

    byId('detail-text').textContent = JSON.stringify({ ...span, relativeStartMs: span.startedAt - start }, null, 2);
    detail.hidden = false;
    if (scroll) {
      detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      byId('detail-text').focus({ preventScroll: true });
    }
  }

  function makeSpanRow(item, indented) {
    const { span, index } = item;
    const li = el('li');
    const button = el('button', 'span-button' + (indented ? ' indented' : ''));
    button.type = 'button';
    button.dataset.index = String(index);
    button.setAttribute('aria-expanded', selectedIndex === index ? 'true' : 'false');
    button.setAttribute('aria-controls', 'detail');
    const desc = span.kind.toUpperCase() + ' · ' + statusLabel[span.status] + ' · ' + fmtMs(span.durationMs) + ' · 第 ' + span.turnIndex + ' 轮';
    button.setAttribute('aria-label', span.name + '，' + desc + '，查看详情');

    const label = el('span', 'span-label');
    const nameRow = el('span', 'span-name-row');
    nameRow.append(
      el('span', 'kind-tag ' + span.kind + ' ' + span.status, span.kind),
      el('span', 'span-name', span.name),
    );
    const meta = el('span', 'span-meta', desc + (span.costUsd !== undefined ? ' · ' + fmtCost(span.costUsd) : ''));
    label.append(nameRow, meta);

    const track = el('span', 'track');
    track.setAttribute('aria-hidden', 'true');
    const leftPct = range ? ((span.startedAt - start) / range) * 100 : 0;
    const widthPct = range ? (span.durationMs / range) * 100 : 0;
    const bar = el('span', 'bar ' + span.kind + ' ' + span.status + (span.durationMs === 0 ? ' zero' : ''));
    if (span.status === 'blocked') {
      const clampedLeft = Math.max(0, Math.min(100, leftPct));
      bar.style.left = 'min(' + clampedLeft.toFixed(2) + '%, calc(100% - 112px))';
      bar.style.width = '112px';
      bar.textContent = 'BLOCKED · 0ms';
    } else {
      const clampedLeft = Math.max(0, Math.min(99, leftPct));
      const clampedWidth = Math.max(0, Math.min(100 - clampedLeft, widthPct));
      bar.style.left = clampedLeft.toFixed(2) + '%';
      bar.style.width = clampedWidth.toFixed(2) + '%';
      const visualPct = clampedWidth * zoom;
      if (visualPct >= 17) {
        bar.textContent = span.name + ' (' + fmtMs(span.durationMs) + ')';
      } else if (visualPct >= 7) {
        bar.textContent = fmtMs(span.durationMs);
      }
    }
    track.append(bar);
    button.append(label, track);

    button.addEventListener('mouseenter', evt => showTip(evt, span));
    button.addEventListener('mousemove', moveTip);
    button.addEventListener('mouseleave', hideTip);
    button.addEventListener('click', () => openInspector(item, true));
    li.append(button);
    return li;
  }

  function renderTimeline() {
    timelineList.replaceChildren();
    updateAxis();

    const empty = byId('empty');
    if (filtered.length === 0) {
      empty.hidden = false;
      empty.textContent = allSpans.length ? '没有符合条件的调用，请清除或修改筛选。' : '暂无记录。';
      byId('count').textContent = '0 / ' + allSpans.length + ' 条';
      byId('prev').disabled = true;
      byId('next').disabled = true;
      return;
    }
    empty.hidden = true;

    const from = page * pageSize;
    const slice = filtered.slice(from, from + pageSize);

    if (viewMode === 'flame' && sortSel.value === 'time') {
      // Session root bar
      const rootLi = el('li', 'root-row');
      const rootLabel = el('span', 'turn-label');
      rootLabel.append(el('span', 'badge indigo', 'SESSION'), el('span', 'span-name', report.sessionId));
      const rootTrack = el('span', 'track');
      const rootBar = el('span', 'bar root-bar', 'Agent_Session_Run (' + fmtMs(range) + ' · ' + filtered.length + ' spans)');
      rootBar.style.left = '0%';
      rootBar.style.width = '100%';
      rootTrack.append(rootBar);
      rootLi.append(rootLabel, rootTrack);
      timelineList.append(rootLi);

      // Group by turnIndex preserving chronological order
      const groups = new Map();
      for (const item of slice) {
        const t = item.span.turnIndex;
        if (!groups.has(t)) groups.set(t, []);
        groups.get(t).push(item);
      }
      for (const [turnIdx, items] of groups) {
        const tStart = Math.min(...items.map(x => x.span.startedAt));
        const tEnd = Math.max(...items.map(x => x.span.startedAt + x.span.durationMs));
        const tDur = tEnd - tStart;
        const tCost = items.reduce((sum, x) => sum + (x.span.costUsd || 0), 0);
        const isCollapsed = collapsedTurns.has(turnIdx);

        const turnLi = el('li');
        const turnBtn = el('button', 'turn-row');
        turnBtn.type = 'button';
        turnBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        const tLeft = el('span', 'turn-label');
        tLeft.append(
          el('span', 'turn-caret', '▼'),
          el('span', '', 'Turn ' + turnIdx),
          el('span', 'turn-meta', items.length + ' calls' + (tCost > 0 ? ' · ' + fmtCost(tCost) : '')),
        );
        const tTrack = el('span', 'track');
        const lPct = range ? ((tStart - start) / range) * 100 : 0;
        const wPct = range ? (tDur / range) * 100 : 100;
        const clL = Math.max(0, Math.min(96, lPct));
        const clW = Math.max(3, Math.min(100 - clL, wPct));
        const tBar = el('span', 'bar turn-bar', clW * zoom >= 12 ? ('Turn ' + turnIdx + ' · ' + fmtMs(tDur)) : ('T' + turnIdx));
        tBar.style.left = clL.toFixed(2) + '%';
        tBar.style.width = clW.toFixed(2) + '%';
        tTrack.append(tBar);
        turnBtn.append(tLeft, tTrack);
        turnBtn.addEventListener('click', () => {
          if (collapsedTurns.has(turnIdx)) collapsedTurns.delete(turnIdx);
          else collapsedTurns.add(turnIdx);
          renderTimeline();
        });
        turnLi.append(turnBtn);
        timelineList.append(turnLi);

        if (!isCollapsed) {
          for (const item of items) timelineList.append(makeSpanRow(item, true));
        }
      }
    } else {
      for (const item of slice) timelineList.append(makeSpanRow(item, false));
    }

    byId('count').textContent = (from + 1) + '–' + Math.min(from + pageSize, filtered.length) + ' / ' + filtered.length + ' 条（快照共 ' + allSpans.length + ' 条）';
    byId('prev').disabled = page === 0;
    byId('next').disabled = from + pageSize >= filtered.length;
  }

  // Lifecycle Trace Log Table
  function renderLogTable() {
    logBody.replaceChildren();
    const emptyLog = byId('log-empty');
    if (filtered.length === 0) {
      emptyLog.hidden = false;
      return;
    }
    emptyLog.hidden = true;
    for (const item of filtered.slice(0, 200)) {
      const { span } = item;
      const tr = el('tr', 'clickable');
      const rel = '+' + fmtMs(span.startedAt - start);
      const tok = span.usage
        ? span.usage.inputTokens + ' / ' + span.usage.outputTokens + (span.usage.cacheHitTokens ? ' (' + span.usage.cacheHitTokens + 'c)' : '')
        : '—';
      const summary = span.errorMessage || span.argsPreview || '—';

      const cTurn = el('td', '', 'Turn ' + span.turnIndex);
      const cRel = el('td', 'mono', rel);
      const cKind = el('td');
      cKind.append(el('span', 'kind-tag ' + span.kind + ' ' + span.status, span.kind));
      const cName = el('td', 'cell-left', span.name);
      const cDur = el('td', 'mono', fmtMsNum(span.durationMs) + ' ms');
      const cTok = el('td', 'mono', tok);
      const cCost = el('td', 'mono', fmtCost(span.costUsd));
      const cStatus = el('td');
      cStatus.append(el('span', 'status-pill ' + span.status, statusLabel[span.status] + ' ' + span.status));
      const cNote = el('td', 'cell-left', summary);

      tr.append(cTurn, cRel, cKind, cName, cDur, cTok, cCost, cStatus, cNote);
      tr.addEventListener('click', () => openInspector(item, true));
      logBody.append(tr);
    }
  }

  // Interactive Turn Charts (Inline SVG)
  function renderCharts() {
    const box = byId('chart-box');
    const legend = byId('chart-legend');
    box.replaceChildren();
    legend.replaceChildren();

    const byTurn = new Map();
    for (const { span } of allSpans) {
      const cur = byTurn.get(span.turnIndex) || { turn: span.turnIndex, llmMs: 0, toolMs: 0, inputTok: 0, outputTok: 0, cacheTok: 0, cost: 0 };
      if (span.kind === 'llm') {
        cur.llmMs += span.durationMs;
        if (span.usage) {
          cur.inputTok += span.usage.inputTokens;
          cur.outputTok += span.usage.outputTokens;
          cur.cacheTok += span.usage.cacheHitTokens || 0;
        }
      } else if (span.status !== 'blocked') {
        cur.toolMs += span.durationMs;
      }
      cur.cost += span.costUsd || 0;
      byTurn.set(span.turnIndex, cur);
    }
    const turns = [...byTurn.values()].sort((a, b) => a.turn - b.turn);
    if (turns.length === 0) {
      box.append(el('p', 'panel-sub', '暂无足够轮次数据绘制图表。'));
      return;
    }

    const W = 560, H = 215, padL = 52, padR = 18, padT = 20, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const svg = svgEl('svg', { class: 'chart-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': chartMode === 'duration' ? '每轮耗时分布图' : '每轮 Token 消耗趋势图' });

    if (chartMode === 'duration') {
      const maxMs = Math.max(...turns.map(t => t.llmMs + t.toolMs), 1);
      for (let g = 0; g <= 4; g++) {
        const y = padT + (plotH * g) / 4;
        svg.append(svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y, class: 'chart-grid' }));
        const lbl = svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', class: 'chart-label' });
        lbl.textContent = fmtMs(maxMs * (1 - g / 4));
        svg.append(lbl);
      }
      const step = plotW / turns.length;
      const barW = Math.min(44, Math.max(14, step * 0.54));
      turns.forEach((t, i) => {
        const cx = padL + step * i + step / 2;
        const x = cx - barW / 2;
        const llmH = (t.llmMs / maxMs) * plotH;
        const toolH = (t.toolMs / maxMs) * plotH;
        const yTool = padT + plotH - toolH;
        const yLlm = yTool - llmH;
        if (toolH > 0) {
          svg.append(svgEl('rect', { x, y: yTool, width: barW, height: toolH, rx: 3, fill: 'var(--cyan)' }));
        }
        if (llmH > 0) {
          svg.append(svgEl('rect', { x, y: yLlm, width: barW, height: llmH, rx: 3, fill: 'var(--indigo)' }));
        }
        const total = t.llmMs + t.toolMs;
        const val = svgEl('text', { x: cx, y: Math.max(padT - 4, yLlm - 5), 'text-anchor': 'middle', class: 'chart-val' });
        val.textContent = fmtMs(total);
        svg.append(val);
        const xLbl = svgEl('text', { x: cx, y: H - 12, 'text-anchor': 'middle', class: 'chart-label' });
        xLbl.textContent = 'T' + t.turn;
        svg.append(xLbl);
      });
      const l1 = el('span', 'legend-item'); l1.append(el('i', 'swatch llm'), document.createTextNode('LLM 推理耗时'));
      const l2 = el('span', 'legend-item'); const sw = el('i', 'swatch'); sw.style.background = 'var(--cyan)'; l2.append(sw, document.createTextNode('Tool 执行耗时'));
      legend.append(l1, l2);
    } else {
      const totals = turns.map(t => t.inputTok + t.outputTok);
      const maxTok = Math.max(...totals, 1);
      for (let g = 0; g <= 4; g++) {
        const y = padT + (plotH * g) / 4;
        svg.append(svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y, class: 'chart-grid' }));
        const lbl = svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', class: 'chart-label' });
        lbl.textContent = String(Math.round(maxTok * (1 - g / 4)));
        svg.append(lbl);
      }
      const step = turns.length > 1 ? plotW / (turns.length - 1) : 0;
      const ptsTotal = [];
      const ptsCache = [];
      turns.forEach((t, i) => {
        const x = turns.length > 1 ? padL + step * i : padL + plotW / 2;
        const yTot = padT + plotH - ((t.inputTok + t.outputTok) / maxTok) * plotH;
        const yCache = padT + plotH - (t.cacheTok / maxTok) * plotH;
        ptsTotal.push([x, yTot, t.inputTok + t.outputTok, t.turn]);
        ptsCache.push([x, yCache, t.cacheTok]);
      });
      if (ptsTotal.length > 1) {
        const dTot = ptsTotal.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
        const area = dTot + ' L' + ptsTotal[ptsTotal.length - 1][0].toFixed(1) + ',' + (padT + plotH) + ' L' + ptsTotal[0][0].toFixed(1) + ',' + (padT + plotH) + ' Z';
        svg.append(svgEl('path', { d: area, fill: 'var(--indigo-soft)' }));
        svg.append(svgEl('path', { d: dTot, fill: 'none', stroke: 'var(--indigo)', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        const dCache = ptsCache.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
        svg.append(svgEl('path', { d: dCache, fill: 'none', stroke: 'var(--emerald)', 'stroke-width': 2, 'stroke-dasharray': '5 4' }));
      }
      ptsTotal.forEach((p, i) => {
        svg.append(svgEl('circle', { cx: p[0], cy: p[1], r: 4, fill: 'var(--indigo)', stroke: 'var(--surface)', 'stroke-width': 1.5 }));
        const vLbl = svgEl('text', { x: p[0], y: Math.max(padT - 4, p[1] - 8), 'text-anchor': 'middle', class: 'chart-val' });
        vLbl.textContent = String(p[2]);
        svg.append(vLbl);
        svg.append(svgEl('circle', { cx: ptsCache[i][0], cy: ptsCache[i][1], r: 3, fill: 'var(--emerald)' }));
        const xLbl = svgEl('text', { x: p[0], y: H - 12, 'text-anchor': 'middle', class: 'chart-label' });
        xLbl.textContent = 'T' + p[3];
        svg.append(xLbl);
      });
      const l1 = el('span', 'legend-item'); l1.append(el('i', 'swatch llm'), document.createTextNode('单轮总 Token (Input + Output)'));
      const l2 = el('span', 'legend-item'); l2.append(el('i', 'swatch ok'), document.createTextNode('缓存命中 Token (Cache Hit)'));
      legend.append(l1, l2);
    }
    box.append(svg);
  }

  function applyFilter() {
    const query = nameInput.value.trim().toLocaleLowerCase('zh-CN');
    filtered = allSpans.filter(({ span }) => {
      if (kindSel.value && span.kind !== kindSel.value) return false;
      if (statusSel.value && span.status !== statusSel.value) return false;
      if (turnSel.value !== '' && String(span.turnIndex) !== turnSel.value) return false;
      if (query) {
        const hay = (span.name + ' ' + (span.argsPreview || '') + ' ' + (span.errorMessage || '')).toLocaleLowerCase('zh-CN');
        if (!hay.includes(query)) return false;
      }
      return true;
    });
    if (sortSel.value === 'duration') {
      filtered = [...filtered].sort((a, b) => b.span.durationMs - a.span.durationMs || a.index - b.index);
    } else if (sortSel.value === 'cost') {
      filtered = [...filtered].sort((a, b) => (b.span.costUsd || 0) - (a.span.costUsd || 0) || a.index - b.index);
    }
    page = 0;
    renderTimeline();
    renderLogTable();
  }

  // Event wiring
  kindSel.addEventListener('change', applyFilter);
  statusSel.addEventListener('change', applyFilter);
  turnSel.addEventListener('change', applyFilter);
  sortSel.addEventListener('change', applyFilter);
  nameInput.addEventListener('input', applyFilter);

  byId('clear').addEventListener('click', () => {
    kindSel.value = '';
    statusSel.value = '';
    turnSel.value = '';
    sortSel.value = 'time';
    nameInput.value = '';
    collapsedTurns.clear();
    applyFilter();
  });

  byId('prev').addEventListener('click', () => { if (page > 0) { page--; renderTimeline(); } });
  byId('next').addEventListener('click', () => { if ((page + 1) * pageSize < filtered.length) { page++; renderTimeline(); } });

  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.view;
      for (const b of document.querySelectorAll('[data-view]')) b.classList.toggle('active', b === btn);
      renderTimeline();
    });
  }
  for (const btn of document.querySelectorAll('[data-zoom]')) {
    btn.addEventListener('click', () => {
      zoom = Number(btn.dataset.zoom) || 1;
      for (const b of document.querySelectorAll('[data-zoom]')) b.classList.toggle('active', b === btn);
      renderTimeline();
    });
  }
  for (const btn of document.querySelectorAll('[data-chart]')) {
    btn.addEventListener('click', () => {
      chartMode = btn.dataset.chart;
      for (const b of document.querySelectorAll('[data-chart]')) b.classList.toggle('active', b === btn);
      renderCharts();
    });
  }

  const jumpBlocked = byId('jump-blocked');
  if (jumpBlocked) {
    jumpBlocked.addEventListener('click', () => {
      kindSel.value = '';
      statusSel.value = 'blocked';
      turnSel.value = '';
      sortSel.value = 'time';
      nameInput.value = '';
      applyFilter();
      byId('timeline-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (filtered.length > 0) openInspector(filtered[0], false);
    });
  }

  byId('detail-close').addEventListener('click', () => {
    selectedIndex = -1;
    byId('detail').hidden = true;
    for (const btn of timelineList.querySelectorAll('.span-button')) btn.setAttribute('aria-expanded', 'false');
  });
  byId('detail-copy').addEventListener('click', () => {
    copyText(byId('detail-text').textContent || '', '已复制选中调用的 JSON 详情');
  });

  byId('theme-toggle').addEventListener('click', () => {
    const root = document.documentElement;
    const isLight = root.getAttribute('data-theme') === 'light';
    root.setAttribute('data-theme', isLight ? 'dark' : 'light');
    byId('theme-toggle').textContent = isLight ? '切换浅色主题' : '切换暗色驾驶舱';
  });

  byId('copy-json').addEventListener('click', () => {
    copyText(JSON.stringify(report, null, 2), '已复制完整 JSON 轨迹');
  });
  byId('copy-md').addEventListener('click', () => {
    const s = report.summary;
    const md = [
      '# dsh-profiler 会话摘要 (' + report.sessionId + ')',
      '- 导出时间：' + report.exportedAt,
      '- 调用数：' + s.spanCount + '（工具成功 ' + s.successfulToolCount + ' / 执行 ' + s.executedToolCount + ' / 拦截 ' + s.blockedToolCount + '）',
      '- 已知总 Token：' + s.totalTokens + '（输入 ' + s.inputTokens + ' / 输出 ' + s.outputTokens + ' / 缓存 ' + s.cacheHitTokens + '）',
      '- 已知费用小计：' + fmtCost(s.knownCostUsd),
      '- 累计耗时：' + s.cumulativeDurationMs + ' ms（观测跨度 ' + (s.observedDurationMs === null ? 'N/A' : s.observedDurationMs + ' ms') + '）',
    ].join('\\n');
    copyText(md, '已复制 Markdown 摘要');
  });
  byId('download-json').addEventListener('click', () => {
    try {
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dsh-profiler-' + report.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json';
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('已导出 JSON 文件');
    } catch {
      showToast('当前环境不允许下载，请使用复制 JSON');
    }
  });

  applyFilter();
  renderCharts();
})();`;
