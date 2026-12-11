import { MarkdownReporter } from './MarkdownReporter.js';
import type { ReporterRenderOptions, ReporterSnapshot, ReportTextSanitizer } from './MarkdownReporter.js';

/** Offline waterfall report. No inferred parent/child relationships or runtime host dependency. */
export class HtmlFlamegraphReporter {
  private readonly preparer: MarkdownReporter;

  constructor(sanitizeText: ReportTextSanitizer) {
    this.preparer = new MarkdownReporter(sanitizeText);
  }

  render(snapshot: ReporterSnapshot, options: ReporterRenderOptions): string {
    const report = this.preparer.prepare(snapshot, options);
    const s = report.summary;
    const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const percent = (value: number | null): string => value === null ? 'N/A' : `${(value * 100).toFixed(1)}%`;
    const cost = s.pricedSpanCount === 0 && s.unknownLlmCostCount > 0 ? '未知'
      : s.knownCostUsd > 0 && s.knownCostUsd < 0.000001 ? '< $0.000001' : `$${s.knownCostUsd.toFixed(6)}`;
    // A JSON script element still uses HTML raw-text parsing: neutralize closing tags and separators.
    const data = JSON.stringify(report).replace(/[<>&\u2028\u2029]/g,
      char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
    const toolRows = s.topTools.map(tool => `<tr><th scope="row">${escape(tool.name)}</th><td>${tool.executedCount}</td><td>${tool.errorCount}</td><td>${tool.blockedCount}</td><td>${tool.totalDurationMs}</td><td>${tool.maxDurationMs}</td></tr>`).join('');
    const alertRows = report.alerts.map(alert => `<li class="alert ${alert.level}"><strong>${alert.level === 'block' ? '阻断' : '警告'} · ${alert.rule}</strong><time>${new Date(alert.timestamp).toISOString()}</time><p>${escape(alert.message)}</p></li>`).join('');
    return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>执行时间线 · ${escape(report.sessionId)}</title>
<style>
:root{color-scheme:light;--ink:#16324a;--muted:#52677b;--paper:#f2f6fa;--line:#d4dfeb;--blue:#245bc2;--ok:#18765b;--error:#b83242;--blocked:#8a5809}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 "Avenir Next","PingFang SC","Microsoft YaHei",sans-serif}main{max-width:1200px;margin:auto;padding:36px 28px 64px}h1{font-size:32px;letter-spacing:-1px;margin:0}h2{font-size:22px;margin:0 0 16px}h3{font-size:17px;margin:0 0 8px}p{margin:8px 0;overflow-wrap:anywhere}header{padding-bottom:24px;border-bottom:3px solid var(--blue)}.meta{color:var(--muted);font-size:14px}.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:24px 0;gap:12px}.metric{background:white;padding:20px;border-top:3px solid var(--blue);border-radius:0 0 8px 8px}.metric dt{color:var(--muted);font-size:14px}.metric dd{margin:8px 0 0;font-size:28px;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.metric small{display:block;margin-top:12px;color:var(--muted)}section{background:white;padding:24px;margin-top:20px;border:1px solid var(--line);border-radius:8px;min-width:0}.durations{display:flex;flex-wrap:wrap;gap:12px 32px}.durations p{margin:0}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px 12px;text-align:right;border-bottom:1px solid var(--line)}th:first-child{text-align:left;max-width:250px;overflow-wrap:anywhere}thead th{white-space:nowrap;color:var(--muted)}.filters{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin:20px 0}.filters label{display:grid;gap:4px;font-size:14px}.search{flex:1;min-width:140px}input,select,button{font:inherit;color:inherit}input,select{width:100%;min-width:0;padding:8px 10px;background:white;border:1px solid #8c9fb1;border-radius:5px}button{cursor:pointer;border:1px solid #8c9fb1;background:white;border-radius:5px;padding:8px 14px}button:hover{background:#edf3fc}button:disabled{cursor:default;opacity:.5}:focus-visible{outline:3px solid var(--blue);outline-offset:3px}.axis{display:flex;justify-content:space-between;margin-left:220px;font-size:12px;color:var(--muted)}.timeline{list-style:none;padding:0;margin:8px 0}.span-button{display:grid;grid-template-columns:200px minmax(0,1fr);gap:20px;align-items:center;width:100%;text-align:left;padding:12px 0;border:0;border-bottom:1px solid var(--line);border-radius:0}.span-label{min-width:0;display:grid;gap:2px}.span-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}.span-meta{font-size:12px;color:var(--muted)}.track{height:24px;position:relative;background:repeating-linear-gradient(90deg,#e5edf5 0,#e5edf5 1px,transparent 1px,transparent 25%);margin-right:6px}.bar{position:absolute;top:2px;height:20px;background:var(--ok);border-radius:3px;min-width:4px;max-width:100%}.bar.llm{border-top:4px solid var(--blue)}.bar.error{background:var(--error)}.bar.blocked{background:var(--blocked)}.bar.zero{transform:translateX(-2px);border-radius:0}.span-button[aria-expanded="true"]{background:#eaf1fc}.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:13px}.legend i{display:inline-block;width:10px;height:10px;margin-right:5px;background:var(--ok)}.legend .error{background:var(--error)}.legend .blocked{background:var(--blocked)}.pagination{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.detail{margin-top:20px;border-left:3px solid var(--blue);padding:16px;background:var(--paper)}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.65 ui-monospace,monospace;margin-bottom:0}.alerts{list-style:none;padding:0;margin:0}.alert{padding:16px 0;border-bottom:1px solid var(--line)}.alert strong{color:var(--blocked)}.alert.block strong{color:var(--error)}time{display:block;color:var(--muted);font-size:12px}.notes{padding-left:20px}.notes li{overflow-wrap:anywhere}footer{margin-top:24px;color:var(--muted);font-size:13px}[hidden]{display:none!important}
@media(max-width:600px){main{padding:20px 14px 40px}h1{font-size:28px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.metric{padding:14px}.metric dd{font-size:23px}section{padding:16px}.span-button{grid-template-columns:minmax(0,1fr);gap:6px}.axis{margin-left:0}.filters label{flex:1;min-width:110px}.filters .search{flex-basis:100%}}
</style></head>
<body><main>
<header><h1>会话执行时间线</h1><p class="meta">会话：${escape(report.sessionId)}</p><p class="meta">导出时间：${report.exportedAt}</p><p>统计仅覆盖本次快照保留的 ${s.spanCount} 条调用。${report.coverage ? `已丢弃 ${report.coverage.droppedSpans} 条。` : '上游未提供覆盖元数据。'}</p></header>
<dl class="metrics">
<div class="metric"><dt>已知费用小计 · USD</dt><dd id="cost">${escape(cost)}</dd><small>${s.unknownLlmCostCount} 次 LLM 费用未知</small></div>
<div class="metric"><dt>已知总 Token</dt><dd id="tokens">${s.totalTokens}</dd><small>输入 ${s.inputTokens} / 输出 ${s.outputTokens}</small></div>
<div class="metric"><dt>工具执行成功率</dt><dd id="success">${percent(s.toolSuccessRate)}</dd><small>成功 ${s.successfulToolCount} / 已执行 ${s.executedToolCount}</small></div>
<div class="metric"><dt>工具拦截次数</dt><dd id="blocked">${s.blockedToolCount}</dd><small>另有 ${s.blockAlertCount} 条阻断告警</small></div>
</dl>
<section aria-labelledby="duration-heading"><h2 id="duration-heading">耗时概览</h2><div class="durations"><p>累计调用 <strong>${s.cumulativeDurationMs} ms</strong></p><p>观测跨度 <strong>${s.observedDurationMs === null ? 'N/A' : `${s.observedDurationMs} ms`}</strong></p><p>LLM ${s.llmDurationMs} ms（${percent(s.llmDurationRatio)}）</p><p>Tool ${s.toolDurationMs} ms（${percent(s.toolDurationRatio)}）</p></div><p class="meta">比例以累计调用耗时为分母。并行调用保持重叠；观测跨度不等于完整会话时长。</p></section>
<section aria-labelledby="timeline-heading"><h2 id="timeline-heading">执行时间线</h2><p class="meta">按开始时间排列，同一时刻保留原顺序。筛选只影响列表，顶部统计保持完整快照。每页最多 100 条。</p>
<div class="legend"><span><i></i>ok 成功</span><span><i class="error"></i>error 失败</span><span><i class="blocked"></i>blocked 拦截</span><span>蓝色顶边：LLM；纯色条：Tool</span></div>
<div class="filters"><label>调用类型<select id="kind"><option value="">全部类型</option><option value="llm">LLM</option><option value="tool">Tool</option></select></label><label>调用状态<select id="status"><option value="">全部状态</option><option value="ok">成功 ok</option><option value="error">失败 error</option><option value="blocked">拦截 blocked</option></select></label><label class="search">名称搜索<input id="name" type="search" placeholder="按名称筛选" autocomplete="off"></label><button id="clear" type="button">清除筛选</button></div>
<div class="axis"><span>0 ms</span><span id="range"></span></div><ol id="timeline" class="timeline"></ol><p id="empty" hidden></p><div class="pagination"><button id="prev" type="button">上一页</button><span id="count" role="status" aria-live="polite"></span><button id="next" type="button">下一页</button></div><noscript><p>请启用浏览器 JavaScript 查看时间线与筛选；汇总和告警仍可阅读。</p></noscript>
<div id="detail" class="detail" hidden><h3>调用详情</h3><p class="meta">全部字段均来自当前导出的已清洗记录；时间戳单位为 epoch ms。</p><pre id="detail-text" tabindex="0" aria-label="选中调用详情"></pre></div></section>
<section aria-labelledby="tools-heading"><h2 id="tools-heading">Top-5 慢工具</h2><p class="meta">按累计执行耗时降序。blocked 不计执行次数和执行耗时。</p>${toolRows ? `<div class="table-wrap"><table><thead><tr><th>工具</th><th>执行</th><th>失败</th><th>拦截</th><th>累计 ms</th><th>最长 ms</th></tr></thead><tbody>${toolRows}</tbody></table></div>` : '<p>暂无工具记录。</p>'}</section>
<section aria-labelledby="alerts-heading"><h2 id="alerts-heading">告警与熔断记录</h2>${alertRows ? `<ul class="alerts">${alertRows}</ul>` : '<p>暂无告警。</p>'}</section>
<section aria-labelledby="notes-heading"><h2 id="notes-heading">数据说明</h2><ul class="notes">${report.warnings.map(w => `<li>${escape(w)}</li>`).join('')}<li>缓存 Token ${s.cacheHitTokens} 是输入 Token 的子集，不重复计入总数。</li><li>费用由上游估算；普通工具没有 costUsd 不算未知模型费用。</li><li>零耗时调用显示最小标记，详情仍为 0 ms。无父子关系数据，不推断嵌套调用树。</li><li>所有文本已调用注入的清洗器，实际脱敏覆盖范围取决于团队策略。</li></ul></section>
<footer>离线报告 · 无外部资源 · schema ${report.schemaVersion}</footer>
</main><script type="application/json" id="report-data">${data}</script>
<script>
(() => {
  'use strict';
  const report = JSON.parse(document.getElementById('report-data').textContent);
  const spans = report.spans.map((span, index) => ({span, index})).sort((a,b) => a.span.startedAt-b.span.startedAt || a.index-b.index);
  const byId = id => document.getElementById(id);
  const kind = byId('kind'), status = byId('status'), name = byId('name'), list = byId('timeline');
  const range = report.summary.observedDurationMs || 0;
  const start = spans.length ? spans[0].span.startedAt : 0;
  let page = 0, filtered = spans;
  const pageSize = 100;
  byId('range').textContent = range + ' ms';
  const label = {ok:'成功',error:'失败',blocked:'拦截'};
  function render() {
    list.replaceChildren();
    byId('detail').hidden = true;
    byId('detail-text').textContent = '';
    const from = page * pageSize;
    for (const {span, index} of filtered.slice(from, from + pageSize)) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'span-button'; button.dataset.index = String(index);
      button.setAttribute('aria-expanded','false'); button.setAttribute('aria-controls','detail');
      const description = span.kind.toUpperCase() + ' · ' + label[span.status] + ' · ' + span.durationMs + ' ms · 第 ' + span.turnIndex + ' 轮';
      button.title = span.name + '\\n' + description;
      button.setAttribute('aria-label',span.name + '，' + description + '，查看详情');
      const caption = document.createElement('span'); caption.className = 'span-label';
      const title = document.createElement('span'); title.className = 'span-name'; title.textContent = span.name;
      const meta = document.createElement('span'); meta.className = 'span-meta'; meta.textContent = description;
      caption.append(title,meta);
      const track = document.createElement('span'); track.className = 'track'; track.setAttribute('aria-hidden','true');
      const bar = document.createElement('span'); bar.className = 'bar ' + span.kind + ' ' + span.status + (span.durationMs === 0 ? ' zero' : '');
      bar.style.left = (range ? (span.startedAt-start)/range*100 : 0) + '%';
      bar.style.width = (range ? span.durationMs/range*100 : 0) + '%';
      track.append(bar); button.append(caption,track); row.append(button); list.append(row);
      button.addEventListener('click', () => {
        for (const item of list.querySelectorAll('button')) item.setAttribute('aria-expanded','false');
        button.setAttribute('aria-expanded','true');
        byId('detail-text').textContent = JSON.stringify({...span,relativeStartMs:span.startedAt-start},null,2);
        byId('detail').hidden = false;
        byId('detail').scrollIntoView({block:'start'});
        byId('detail-text').focus({preventScroll:true});
      });
    }
    byId('empty').hidden = filtered.length !== 0;
    byId('empty').textContent = spans.length ? '没有符合条件的调用，请清除或修改筛选。' : '暂无记录。';
    byId('count').textContent = filtered.length ? (from+1) + '–' + Math.min(from+pageSize,filtered.length) + ' / ' + filtered.length + ' 条（快照共 ' + spans.length + ' 条）' : '0 / ' + spans.length + ' 条';
    byId('prev').disabled = page === 0;
    byId('next').disabled = from+pageSize >= filtered.length;
  }
  function filter() {
    const query = name.value.toLocaleLowerCase('zh-CN');
    filtered = spans.filter(({span}) => (!kind.value || kind.value === span.kind) && (!status.value || status.value === span.status) && span.name.toLocaleLowerCase('zh-CN').includes(query));
    page = 0; render();
  }
  kind.addEventListener('change',filter); status.addEventListener('change',filter); name.addEventListener('input',filter);
  byId('clear').addEventListener('click',() => {kind.value='';status.value='';name.value='';filter();});
  byId('prev').addEventListener('click',() => {if(page>0){page--;render();}});
  byId('next').addEventListener('click',() => {if((page+1)*pageSize<filtered.length){page++;render();}});
  render();
})();
</script></body></html>\n`;
  }
}
