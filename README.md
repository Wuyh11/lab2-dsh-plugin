# `dsh-profiler` — DeepSeek Harness Agent 成本监控、执行剖析与死循环熔断插件

仓库地址：https://github.com/Wuyh11/lab2-dsh-plugin

> **团队协作说明**：本仓库面向 6 人使用 AI Agent 并行开发 `dsh-profiler`。请每位同学开工前先让 Agent 阅读 [AGENTS.md](./AGENTS.md) 与下方属于自己的**任务卡**，严格遵守统一的数据模型契约、目录边界与脱敏安全红线。

---

## 一、项目目标与整体架构

为微内核插件式 Agent 平台 **DeepSeek Harness (`dsh`)**（基于 **Cordis** 插件框架）开发开源 LLMOps 可观测性与安全插件 **`dsh-profiler`**，以零侵入内核的方式解决三大痛点：
1. **黑盒烧钱**：实时追踪每轮 LLM 调用的 Input / Output / Cache Token 与估算美元成本，掌握上下文窗口占用率。
2. **性能瓶颈不透明**：采集每个 Tool Call 与 LLM 推理的耗时与成败，导出自包含 HTML 时间线/火焰图。
3. **死循环与失控风险**：通过 `tools/pre-execute` 拦截器自动识别“工具连续重复报错/死循环”及“预算超限”，及时熔断保护用户钱包。

### 架构与数据流

```text
DSH Host (Cordis Context)
   ├── tools/pre-execute ──▶ src/engine/LoopDetector & BudgetGuard (成员 3：事前拦截熔断)
   ├── tools/execute     ──▶ src/collectors/ToolCollector          (成员 2：包裹计时与状态采集)
   ├── llm / session evt ──▶ src/collectors/LlmCollector           (成员 2：Token/延迟采集)
   │                                │ (自动脱敏敏感字段)
   │                                ▼
   │                         src/store/TraceStore                  (成员 2：按 sessionId 隔离存储)
   │                                │
   │                                ▼
   └── profiler commands ◀── src/tools/ProfilerTools + src/reporters/* (成员 4：MD/JSON/HTML 火焰图)
   ▲
   └── src/index.ts + cordis.patch.yml (成员 1：Cordis apply(ctx) 注册与 ctx.effect 可逆清理)
```

---

## 二、共享核心类型契约（由成员 1 定义在 `src/types.ts`，全员严格遵守）

```ts
export type SpanKind = 'llm' | 'tool';
export type SpanStatus = 'ok' | 'error' | 'blocked';

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheHitTokens?: number;
}

export interface TraceSpan {
  readonly spanId: string;
  readonly sessionId: string;
  readonly turnIndex: number;
  readonly kind: SpanKind;
  readonly name: string;          // 模型名（如 deepseek-chat）或工具名（如 shell_exec）
  readonly startedAt: number;     // epoch ms
  readonly durationMs: number;
  readonly status: SpanStatus;
  readonly usage?: TokenUsage;
  readonly costUsd?: number;
  readonly argsHash?: string;     // 归一化参数哈希，供死循环检测
  readonly argsPreview?: string;  // 脱敏后的短摘要，绝不含密钥
  readonly errorMessage?: string;
}

export interface AlertEvent {
  readonly timestamp: number;
  readonly sessionId: string;
  readonly level: 'warn' | 'block';
  readonly rule: 'loop-guard' | 'budget-limit' | 'context-bloat';
  readonly message: string;
}

export interface ProfilerConfig {
  readonly enabled: boolean;
  readonly budget: { readonly warnUsd: number; readonly maxUsd: number; readonly maxTokens?: number };
  readonly loopGuard: { readonly maxConsecutiveRepeats: number; readonly action: 'warn' | 'deny' };
  readonly contextWarningRatio: number; // 默认 0.8
  readonly contextWindowTokens: number; // 默认 65536 或按模型映射
  readonly pricing?: Record<string, { inputPerMillion: number; outputPerMillion: number; cacheHitPerMillion?: number }>;
}
```

---

## 三、开发顺序与依赖关系

- **第 1 批（Day 1 先合并到 `main`）**：**成员 1** 完成核心类型与入口并合并到 `main`（固化 `src/types.ts`、`src/config.ts`、`src/redact.ts` 脱敏工具与 Cordis 最小接口抽象 `CordisLikeContext`）。
- **第 2 批（成员 1 合并后，以下 4 人完全并行，零文件冲突）**：
  - **成员 2**（采集器与 TraceStore）
  - **成员 3**（定价引擎与 3 类熔断守卫）
  - **成员 4**（多格式报告器与诊断工具）
  - **成员 5**（Mock Cordis 与全链路测试）
- **第 3 批（联调后收尾）**：**成员 6** 制作真实 Demo 场景、截图/GIF、完善开源文档与发布清单。

---

## 四、6 人详细任务卡（Agent-Ready Specs）

### 成员 1：插件架构、类型契约、敏感脱敏与 Cordis 入口（第 1 批）
- **允许创建/修改的文件**：`src/types.ts`、`src/config.ts`、`src/redact.ts`、`src/index.ts`、`cordis.patch.yml`、`package.json`
- **具体要做什么**：
  1. 在 `src/types.ts` 定义第二节全部核心类型，以及轻量 `CordisLikeContext` 接口（兼容真实 `@deepseek-ai/cordis` 的 `on`、`effect`、工具注册等签名，同时不强绑宿主运行时方便单测）。
  2. 在 `src/config.ts` 实现默认配置与配置校验/合并（`resolveConfig(partial?: Partial<ProfilerConfig>)`），内置 DeepSeek 主流模型默认单价与上下文窗口配置。
  3. 在 `src/redact.ts` 实现公共脱敏函数 `redactSensitive(input: unknown): unknown` 与 `hashArgs(args: unknown): string`：自动屏蔽所有包含 `key`/`token`/`secret`/`password`/`authorization`/`cookie` 的字段及类似 `sk-...` 的密钥模式。
  4. 在 `src/index.ts` 导出 `name = 'dsh-profiler'` 与 `apply(ctx, rawConfig)`：组装成员 2/3/4 的模块，所有监听与工具通过 `ctx.effect()` 注册，确保插件卸载时清理干净；外层包防御性 `try/catch` 保证插件异常永不拖垮主会话。
  5. 核对 `package.json` 的 `dsh.bundle.patch` 与 `cordis.patch.yml` 符合 `dsh plugin add` 规范。
- **验收标准**：`npm run build` 0 错误；`redactSensitive` 可正确遮蔽嵌套对象与字符串中的 `sk-` 密钥。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，新建独立分支完成成员 1 的任务：实现 `src/types.ts`、`src/config.ts`、`src/redact.ts` 和 `src/index.ts` 骨架，保证类型严格（无 `any`）且兼容 Mock Cordis `Context`。

---

### 成员 2：生命周期采集器与按 Session 隔离的 TraceStore（第 2 批并行）
- **依赖**：成员 1 合并 `src/types.ts` / `src/redact.ts`
- **允许创建/修改的文件**：`src/store/TraceStore.ts`、`src/collectors/ToolCollector.ts`、`src/collectors/LlmCollector.ts`
- **具体要做什么**：
  1. 实现 `TraceStore`：
     - 按 `sessionId` 隔离维护 `TraceSpan[]`、`AlertEvent[]` 和累计指标（总 Input/Output/Cache Token、总费用、总耗时、Tool 调用次数与失败率、各工具耗时排行）；
     - 提供 `recordSpan(span)`、`recordAlert(alert)`、`getSessionSnapshot(sessionId)`、`resetSession(sessionId)`、`listSessions()`；
     - 支持内存上限保护（如单会话最多保留 N 条 span，防止长时间运行内存泄漏）。
  2. 实现 `ToolCollector`：
     - 挂载 `tools/execute`（或包裹工具执行），精确计时 `durationMs`，捕获成功/异常状态（异常采集完必须重新抛出不影响原始语义！）；
     - 记录参数前强制经过成员 1 的 `redactSensitive` 与 `hashArgs`。
  3. 实现 `LlmCollector`：
     - 监听 LLM 请求/响应或会话完成事件，提取模型名、Token 用量、延迟，调用定价器计算成本后写入 `TraceStore`。
- **验收标准**：所有采集逻辑在异常输入（缺失 usage、未知 sessionId）下不崩溃；多会话数据严格隔离互不串味。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，基于最新 `main` 新建独立分支完成成员 2 的任务：实现 `src/store/TraceStore.ts`、`src/collectors/ToolCollector.ts` 和 `src/collectors/LlmCollector.ts`，确保所有工具参数入库前必经 `redactSensitive` 脱敏。

---

### 成员 3：成本核算引擎与 3 类异常熔断守卫（第 2 批并行）
- **依赖**：成员 1 合并 `src/types.ts` / `src/config.ts`
- **允许创建/修改的文件**：`src/engine/PricingCalculator.ts`、`src/engine/LoopDetector.ts`、`src/engine/BudgetGuard.ts`、`src/engine/ContextMonitor.ts`、`src/engine/PreExecuteMiddleware.ts`
- **具体要做什么**：
  1. `PricingCalculator`：根据模型名和 `TokenUsage`（区分 `inputTokens`、`cacheHitTokens`、`outputTokens`）精确计算单次费用（USD），未知模型安全降级为 `0` 并在结果中标记未知单价。
  2. `LoopDetector`（死循环检测）：
     - 检测同一 `sessionId` 内同一工具连续 `>= maxConsecutiveRepeats` 次出现**相同 `(toolName, argsHash)`** 或**连续相同错误摘要**；
     - 触发后生成 `AlertEvent`，根据配置返回告警或阻断建议（提示 Agent 切换策略或请求人工介入）。
  3. `BudgetGuard`（预算熔断）：
     - 累计费用达到 `warnUsd` 时触发一次 `warn` 告警（不重复刷屏）；
     - 达到 `maxUsd`（或 `maxTokens`）时触发 `block` 熔断，阻断后续高成本工具执行并返回明确原因。
  4. `ContextMonitor`（上下文膨胀预警）：
     - 当最新一轮 `inputTokens / contextWindowTokens >= contextWarningRatio` 时产出 `context-bloat` 告警，提示压缩上下文。
  5. `PreExecuteMiddleware`：将上述规则组装为 `tools/pre-execute` 中间件，返回标准 `{ kind: 'deny', reason }` 或放行调用 `next()`。
- **验收标准**：每个检测器均为纯类、无全局可变状态、边界值（恰好等于阈值 / 刚好低于阈值 / 重置后恢复）行为确定。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，基于最新 `main` 新建独立分支完成成员 3 的任务：实现 `src/engine/` 下的定价计算器、死循环检测、预算熔断、上下文预警及 `PreExecuteMiddleware`，确保状态封装在实例字段内且无 `any`。

---

### 成员 4：多格式诊断报告生成器与 Profiler 命令工具（第 2 批并行）
- **依赖**：成员 1 合并 `src/types.ts`
- **允许创建/修改的文件**：`src/reporters/MarkdownReporter.ts`、`src/reporters/JsonReporter.ts`、`src/reporters/HtmlFlamegraphReporter.ts`、`src/tools/ProfilerTools.ts`
- **具体要做什么**：
  1. `MarkdownReporter`：输出清晰的 Markdown 诊断摘要——总费用、总 Token、总耗时、LLM vs Tool 耗时占比、Top-5 最慢工具表格、所有触发的告警与熔断记录。
  2. `JsonReporter`：输出结构化 JSON Trace（带 schema version、导出时间、脱敏校验保证）。
  3. `HtmlFlamegraphReporter`：生成**单文件自包含 HTML（零外部 CDN 依赖，离线直接双击浏览器打开）**，包含：
     - 顶部汇总 KPI 卡片（总费用、总 Token、工具成功率、拦截次数）；
     - 按时间轴/轮次排列的 **交互式瀑布时间线 / 火焰图**（区分 LLM 推理块与 Tool 执行块，不同颜色标注 `ok`/`error`/`blocked`，悬停显示详情）；
     - 底部告警日志区（注意对所有文本做 HTML 转义防止 XSS！）。
  4. `ProfilerTools`：注册 3 个便捷诊断工具/命令：`profiler_summary`（返回当前会话 Markdown 摘要）、`profiler_export`（导出 `md`/`json`/`html` 到指定路径，并校验路径安全）、`profiler_reset`（清空当前会话计数与熔断状态）。
- **验收标准**：生成的 HTML 在浏览器中零外链可正常渲染且无 XSS 隐患；空会话导出也能优雅展示“暂无记录”。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，基于最新 `main` 新建独立分支完成成员 4 的任务：实现 `src/reporters/`（Markdown、JSON、零外部依赖自包含 HTML 火焰图，注意 HTML 转义防 XSS）和 `src/tools/ProfilerTools.ts`。

---

### 成员 5：Mock Cordis 测试套件与全链路质量保障（第 2 批并行）
- **允许创建/修改的文件**：`tests/helpers/MockCordisContext.ts`、`tests/redact.test.ts`、`tests/engine.test.ts`、`tests/store-collectors.test.ts`、`tests/reporters.test.ts`、`tests/integration.test.ts`
- **具体要做什么**：
  1. 编写 `MockCordisContext` 测试替身：完整模拟 Cordis 的事件注册、中间件瀑布流 `tools/pre-execute`（支持 `deny` 短路）、`tools/execute` 包裹、以及 `dispose()` 触发 `ctx.effect()` 卸载清理。
  2. 编写完整单测与端到端集成测试，至少覆盖：
     - 敏感字段与 `sk-` 密钥脱敏；
     - DeepSeek 模型定价与缓存命中计费精度；
     - 连续 3 次同参数/同报错工具调用触发死循环 `deny` 拦截；
     - 预算软告警（不刷屏）+ 硬熔断阻断；
     - 上下文窗口超过 80% 触发膨胀告警；
     - 多会话并行完全隔离 + `profiler_reset` 恢复；
     - 插件卸载（`dispose`）后监听器清零、不再拦截；
     - HTML 报告转义防 XSS（如工具错误信息含 `<script>` 标签时安全转义）。
- **验收标准**：`npm run check` 0 错误、全部测试通过。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，基于最新 `main` 新建独立分支完成成员 5 的任务：实现 `MockCordisContext` 和完整单测/集成测试，覆盖脱敏、计费、3 类熔断规则、多会话隔离、可逆卸载和 HTML XSS 转义。

---

### 成员 6：端到端 Demo 演示、开源文档与插件市场发布准备（第 3 批收尾）
- **允许创建/修改的文件**：`examples/run-demo.ts`、`examples/sample-report.html`、`examples/sample-report.md`、`doc/images/*`、`doc/ai-log.md`、`README.md`（收尾阶段补充最终安装、配置示例与截图展示）
- **具体要做什么**：
  1. 编写可直接一键运行的演示脚本 `examples/run-demo.ts`：模拟一个多轮 Agent 编码会话——正常读文件 → 跑测试报错 → Agent 连续 3 次用同一参数重试 → **`dsh-profiler` 自动识别死循环并熔断** → 导出 `examples/sample-report.md` 与 `examples/sample-report.html`。
  2. 用浏览器打开生成的 HTML 火焰图报告并截取清晰效果图放入 `doc/images/`。
  3. 完善面向开源社区的文档：安装方式（`dsh plugin add` / 本地开发挂载）、`cordis.patch.yml` 全量配置项说明表、设计架构与效果截图。
  4. 整理 GitHub 仓库 Topic（`dsh-plugin`、`deepseek-harness` 等）与提交至 `awesome-dsh-plugin` 插件市场的说明清单；汇总全员 `doc/ai-log.md`。
- **验收标准**：`node --import tsx examples/run-demo.ts` 一键跑通并产出完整报告，截图清晰，文档可直接用于开源发布与课堂展示。
- **给 Agent 的启动指令**：
  > 请先阅读 `AGENTS.md` 和 `README.md`，基于最新 `main` 新建独立分支完成成员 6 的任务：编写 `examples/run-demo.ts` 模拟完整死循环熔断与报告导出场景，生成示例报告并完善开源安装/配置文档。

---

## 五、快速命令与协作规范

```bash
npm install       # 安装依赖
npm run check     # tsc --noEmit && npm test（每次提 PR 前必跑）
npm run build     # 编译到 dist/
```

- 每次改动前必读 [AGENTS.md](./AGENTS.md)（Claude Code 自动读取 [CLAUDE.md](./CLAUDE.md)）。
- 人工发现并修正 AI 问题后，必须追加记录到 [doc/ai-log.md](./doc/ai-log.md)。
