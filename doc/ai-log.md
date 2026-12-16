# AI 协作检查与修正记录（`dsh-profiler`）

> 每当人工检查发现并修正 AI 建议或代码中的问题时，按以下模板追加一条记录。

<!-- 模板：
### [YYYY-MM-DD] <简短标题>（记录人：<姓名>）
- **AI 原先的建议/实现**：...
- **人工检查发现的问题**：...
- **修正方案与验证结果**：...
-->

## 2026-12-15 · 成员 6 自动复核

以下是 Codex 运行和自查的结果，单独保留，不计入人工发现的 AI 错误。

**检查对象**　[演示脚本](../examples/run-demo.ts)、[循环检测](../src/engine/LoopDetector.ts)、[报告工具](../src/tools/ProfilerTools.ts)。

**发现与处理**　守卫在执行前计入本次同参数请求，第三次定向重试会被拒绝。演示将全量测试和三次定向重试区分开，断言仅三次测试回调真正执行。`TraceStore` 按 `turnIndex + 1` 计算轮数，因此演示数据按 0 至 4 编号，终端按 1 至 5 展示，并断言 `turnCount === 5`。

**验证证据**　`npm run check` 通过 57 项，构建成功。演示验证了 6,852 个 Token、一次拦截、敏感标记未出现在报告中以及卸载后监听器和工具清零。Edge 离线检查时间线的 10 条记录、仅拦截筛选、展开与清除筛选，390 像素宽度下页面无水平溢出。

**额外检查**　默认 `tsconfig.json` 仅覆盖 `src`。将示例及依赖纳入严格检查后，`tests/helpers/MockCordisContext.ts` 的 `on` 重载出现 TS2394。已在隔离副本验证把三类具体监听器加入 `Listener` 联合类型后可通过。测试替身归成员 5 维护，本分支未修改该文件。

## 人工复核汇总

### [2026-12-16] 真实 `@deepseek-ai/dsh@0.3.0-rc.2` 宿主联调发现并修正 4 处协议偏差（记录人：成员 1 / Wuyh11）
- **AI 原先的建议/实现**：前期基于模拟接口设计插件入口时，AI 在 `src/index.ts` 中写出了 `export const inject = { optional: ['tools', 'logger'] }`，监听了自定义的 `llm/response` 事件，假设 `tools/pre-execute` / `tools/execute` 传入 `{ tool, args, sessionId }` 且工具失败会抛异常，并假设 LLM `inputTokens` 已包含缓存命中数。
- **人工检查发现的问题**：在本机安装 Node 24 与真实 `@deepseek-ai/dsh@0.3.0-rc.2` 实机联调并核对 `dsh-tools` / `dsh-llm` / `cordis` 类型定义后发现：
  1. Cordis v4 将 `inject: { optional: [...] }` 解析为“必选服务 `optional`”，导致 `apply()` 在真实宿主中根本不会被调用；
  2. 真实 `dsh-tools` 的 `ToolExecution` 字段为 `name` / `arguments` / `agent.session.id`，且失败返回规范化 `{ isError: true, error }` 而非抛异常；
  3. 真实 `dsh-llm` 暴露的是 `'llm/stream'` 瀑布流，且 `TokenUsage.inputTokens` 与 `cacheReadTokens` 为分离口径；
  4. `cordis.patch.yml` 初始模板未使用真实 `- insert:` 列表语法。
- **修正方案与验证结果**：移除错误的顶层 `inject` 导出并改用 `ctx.inject(['tools'], ...)` 延迟注册原生工具；新增 `src/dsh-adapter.ts` 完成真实事件/失败结果/`llm/stream` 分离缓存口径转换，并在 `src/config.ts` 补齐 `dsh` 默认模型 `deepseek-flash` 单价。修正后 `npm run check`（71/71 通过）、`npm run build`、`dsh plugin --profile headless add` 以及基于真实 `@deepseek-ai/cordis` + `dsh-tools` + `dsh-llm` 的端到端联调脚本全部通过。

### [2026-12-16] 离线火焰图驾驶舱升级、实机渲染排版修正与原生工具轮次归属修复（记录人：成员 1 / Wuyh11）
- **AI 原先的建议/实现**：初版 `HtmlFlamegraphReporter` 仅输出浅色扁平列表与基础表格；此外 `createDefaultRuntime` 中 `onPreExecute` / `onToolExecute` 未在 `exec.turnIndex` 缺失时推断轮次，导致真实 `@deepseek-ai/dsh-tools` 触发的所有工具调用均落在第 `0` 轮。
- **人工检查发现的问题**：
  1. 人工验收指出初版报告视觉粗糙、诊断与交互功能偏单一，需要向深色专业监控驾驶舱看齐；
  2. 在真实 `dsh` 联调生成的分层火焰图实测中发现，真实宿主工具事件不携带 `turnIndex`，导致 `Turn 1–3` 的工具条全部错误归入 `Turn 0`；
  3. 浏览器 `1440×960` 实机截图复核中发现 4 处细节缺陷：费用卡片中 `$0.001691` / `$0.002692` 因与微折线图并排而折行、原始浮点数毫秒出现 15 位小数尾数、窄时间条文字被硬裁切、末尾 `0 ms` 拦截标记贴边不可见。
- **修正方案与验证结果**：
  1. 新增 `src/reporters/htmlCockpitAssets.ts` 并重构 `src/reporters/HtmlFlamegraphReporter.ts`，实现暗/亮主题切换、熔断告警横幅（一键定位拦截）、5 张 KPI 卡片（含内联 SVG 费用微折线图与 180° 熔断弧形表盘）、按 Turn 分层火焰图 + 平铺瀑布切换、`1x/2x/4x` 缩放、悬停 Tooltip、结构化详情抽屉、每轮 SVG 趋势图、自动诊断洞察与可点击全链路日志表（保持零外部资源与严格 CSP）；
  2. 在 `src/index.ts` 的 `createDefaultRuntime` 中加入 `withInferredTurn`，当原生宿主省略 `turnIndex` 时自动归属至当前活跃 LLM 轮次；
  3. 修复全部 4 处实机排版细节并补充驾驶舱单元测试（`tests/reporters.test.ts`）。`npm run check`（72/72 通过）、`npm run build`、真实 `@deepseek-ai/dsh@0.3.0-rc.2` 导出及浏览器 0 报错截图复核全部通过。
