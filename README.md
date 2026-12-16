# `dsh-profiler` — DeepSeek Harness Agent 成本监控、执行剖析与死循环熔断插件

仓库地址：https://github.com/Wuyh11/lab2-dsh-plugin

## 五轮会话演示

一次全量测试失败后，Agent 连续三次请求执行同一条定向测试。第三次请求在进入工具前被拒绝。打开[离线时间线](examples/sample-report.html)查看每次调用的耗时，或直接阅读 [Markdown 诊断报告](examples/sample-report.md)。GitHub 将 HTML 显示为源码，下载后在浏览器打开即可交互。

使用 Node.js ≥ 20.6 和 npm，在仓库根目录运行。

```sh
npm ci
npm run check
node --import tsx examples/run-demo.ts
```

[演示脚本](examples/run-demo.ts) 使用 [MockCordisContext](tests/helpers/MockCordisContext.ts)，读取本地 `package.json`，模拟模型响应、测试报错和耗时。采集器、计价、拦截和报告导出均调用本仓库实现。无需联网调用模型或配置密钥。重复运行会更新 `examples/sample-report.md` 和 `examples/sample-report.html`，导出时间及记录 ID 会改变。

| 轮次 | 工具请求 | 守卫与记录 |
|---|---|---|
| 1 | `read_file` | 成功，确认文件属于 dsh-profiler，检查敏感字段未进入报告 |
| 2 | `run_tests`，参数为 `npm test` | 模拟全量测试失败 |
| 3、4 | `run_tests`，参数改为 `npm test -- demo.spec.ts` | 两次定向重试均失败 |
| 5 | 同参数的第 3 次定向重试 | `loop-guard` 返回 `deny`，记录一条 0 ms 的 `blocked`，回调未执行 |

**怎样读报告。** 离线 HTML 报告已升级为**深色可观测性驾驶舱**（支持一键切换浅色主题、离线复制 Markdown/JSON 及导出 JSON，零外部资源与严格 CSP）：五轮共 5 次模型响应、4 次已执行工具调用和 1 次拦截，工具成功率 1/4；6,852 个 Token 中输入 6,550（含缓存命中 2,048，命中率 31.3%）、输出 302，按示例单价估算约 `$0.001691`。顶部展示 5 张 KPI 卡片（含费用趋势微折线图与 180° 熔断状态弧形表盘）及熔断告警横幅；主区域提供「按 Turn 分层火焰图 / 平铺瀑布」切换、`1x / 2x / 4x` 时间轴缩放、悬停 Tooltip、自动诊断摘要、每轮耗时/Token SVG 趋势图与全链路明细表。火焰图按真实 `turnIndex` 与开始时间对齐，不臆测未采集的父子嵌套关系。

![五轮会话的深色驾驶舱总览、KPI 指标与分层火焰图](doc/images/timeline.png)

报告器按原始索引显示轮次（0–4），上表和终端从 1 开始计数。因此时间线的“第 4 轮”对应表中的第 5 轮。

点击顶部告警横幅中的「定位 1 条被拦截调用」（或在“调用状态”中选“拦截 blocked”），火焰图自动聚焦至被拦截的 `run_tests` 琥珀斜纹标记，并展开结构化调用详情抽屉（展示耗时、相对起点、熔断阻断原因与脱敏 JSON 载荷）。清除筛选即可回到完整列表。

![按 blocked 筛选，展开被拦截的 run_tests 调用详情](doc/images/blocked.png)

## 真实 `@deepseek-ai/dsh@0.3.0-rc.2` 实机联调截图

已在 **Node.js `v24.24.0` + `@deepseek-ai/dsh@0.3.0-rc.2`** 环境中完成真实宿主安装与联调：
- 执行 `dsh plugin --profile web add ./lab2-dsh-plugin` 安装并启动 `dsh web`，在真实 **DeepSeek HARNESS Plugins** 面板中可见 `dsh-profiler` 已安装并启用：

![dsh web 真实 Plugins 界面已安装并启用 dsh-profiler](doc/images/dsh-web-installed.png)

- 在真实 `@deepseek-ai/cordis` + `@deepseek-ai/dsh-tools` + `@deepseek-ai/dsh-tool-registry-native` + `@deepseek-ai/dsh-llm` 容器中实测：3 个原生工具自动注册、真实 `llm/stream` 缓存分离口径精确计费、原生工具自动归属至当前活跃 LLM 轮次（`Turn 0–3`）、第 3 次重复 `web_search_api` 调用在派发前被 `loop-guard` 拦截，由原生 `profiler_export` 导出的深色驾驶舱 HTML 报告在浏览器中渲染如下：

![真实 dsh 运行时通过原生 profiler_export 导出的深色驾驶舱火焰图与死循环阻断详情](doc/images/dsh-live-report.png)

## 安装到 DeepSeek Harness

**验证范围**　已在 `@deepseek-ai/dsh@0.3.0-rc.2`（Node.js `v24.24.0`）上验证 `dsh plugin add` 安装、`cordis.patch.yml` 挂载、`dsh web` 启动、`llm/stream` 计费、`tools/pre-execute` 拦截及原生 `profiler_summary` / `profiler_export` 工具自动注册。若需在真实宿主中启用导出写盘，在 `cordis.patch.yml` 的 `config` 中配置 `reportDir`；重置授权策略可按[接入说明](doc/member4/handoff.md)自定义注入。

1. 在仓库根目录执行 `npm ci` 和 `npm run build`，确认 `dist/index.js` 已生成。需要已安装的 `dsh` CLI。
2. 在独立测试 profile 中安装本地目录并检查最终配置。以下命令从本仓库根目录执行，安装时切到父目录。若目录已更名，请同步调整路径。

```sh
(cd .. && dsh plugin --profile lab2-demo add ./lab2-dsh-plugin)
dsh --profile lab2-demo --dump-config
dsh --profile lab2-demo
```

3. 在配置输出中检查 `dsh-profiler` 图层、插件 ID 和下表参数。用非敏感测试会话验证读文件、预算与重复调用。宿主注册工具后，用 `profiler_summary` 查看摘要，用 `profiler_export` 传入 `{"format":"html","path":"trace.html"}` 导出新文件。`profiler_reset` 需要宿主授权，Demo 默认拒绝重置。
4. 退出测试会话后，使用 `dsh plugin --profile lab2-demo remove dsh-profiler` 移除。若已向 npm 发布并核实包名，可使用 `dsh plugin add dsh-profiler` 安装发布版。安装与 profile 规则见 [DSH 官方打包说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)。

开发时也可跳过 bundle 安装。构建后在仓库根目录另存以下内容为 `local.patch.yml`，运行 `dsh --profile lab2-local --patch ./local.patch.yml --dump-config` 核对，去掉 `--dump-config` 启动。不要在已安装相同插件的 profile 中重复挂载。

```yaml
- insert:
    - id: dsh-profiler
      name: ./dist/index.js
      config:
        enabled: true
        loopGuard: { maxConsecutiveRepeats: 3, action: deny }
```

### 配置参考

[cordis.patch.yml](cordis.patch.yml) 的 `insert` 追加插件，`id` 是配置项标识，`name` 指向包，业务参数位于 `config`。以下默认值按 [resolveConfig](src/config.ts) 和 [PricingCalculator](src/engine/PricingCalculator.ts) 核对。

| 字段 | 默认值 | 生效条件 |
|---|---|---|
| `enabled` | `true` | `false` 时不注册监听器或工具 |
| `budget.warnUsd` | 0.5 | 非负且不超过硬上限。每个会话达到软阈值后提示一次 |
| `budget.maxUsd` | 2.0 | 正数。累计已知费用达到上限时拦截下一次普通工具请求 |
| `budget.maxTokens` | 未设置 | 可选正整数。累计输入和输出之和达到上限即拦截 |
| `loopGuard.maxConsecutiveRepeats` | 3 | 正整数。相同工具及参数计入本次请求，重复错误只统计已完成的失败 |
| `loopGuard.action` | `deny` | 可改为 `warn`，只告警并继续 |
| `contextWarningRatio` | 0.8 | 取值大于 0 且不超过 1，最近一次输入 Token 占比达到阈值时提示 |
| `contextWindowTokens` | 128000 | 正整数，按使用的模型调整 |
| `maxSpansPerSession` | 2000 | 每会话的调用、告警列表分别保留最近 N 条。累计预算不会因旧记录淘汰而减少 |
| `pricing.<model>.inputPerMillion` | 见配置源码 | 每百万未命中缓存的输入 Token 的美元单价 |
| `pricing.<model>.outputPerMillion` | 见配置源码 | 每百万输出 Token 的美元单价 |
| `pricing.<model>.cacheHitPerMillion` | 省略时用输入价 | 每百万命中缓存输入的美元单价。覆盖某个模型时需同时提供输入价和输出价 |

价格是项目内的示例配置。未知模型没有可用单价时，报告单列未知费用，预算估算可能偏低。诊断工具在硬限制后仍可用。报告统计基于当前保留的记录，长会话可能与累计预算不同。分享前请复核路径、工具参数摘要及错误消息，勿提交凭据和 `.env`。

## 发布前检查

- [x] 已在 `@deepseek-ai/dsh@0.3.0-rc.2`（Node.js `v24.24.0`）完成安装、启动、`llm/stream` 与 `dsh-tools` 事件字段、原生轮次归属、原生工具导出和卸载验证（见上方实测截图与 `doc/ai-log.md`）。
- [x] 已运行 `npm run check`（72/72 通过）、`npm run build`、演示脚本与 `npm pack --dry-run`，核对包内包含 `dist/index.js`、声明文件与 `cordis.patch.yml`。示例和截图在源码仓库内查看。
- [ ] 与维护者确认开源许可证、仓库可见性、包名和发布权限。建议设置 GitHub Topics 为 `dsh-plugin`、`deepseek-harness`、`cordis`、`observability`、`profiler`。
- [ ] 按 [awesome-dsh-plugin 贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md) 在列表仓库只新增 `data/plugins/Wuyh11__lab2-dsh-plugin.yml`。核对仓库年龄、条目是否重复和 CI 结果，不手改生成的 README。

```yaml
url: https://github.com/Wuyh11/lab2-dsh-plugin
name: Wuyh11/lab2-dsh-plugin
category: usage
description:
  en: Tracks token usage, estimated costs and tool latency per session and blocks repeated tool calls at a configurable threshold.
  zh: 按会话跟踪 Token 用量、预估费用和工具耗时，并按设定阈值拦截重复调用。
```

---

## 开发协作与任务记录

以下为分工时的接口草案和计划。运行配置以文首说明和 [src/config.ts](src/config.ts) 为准。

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
  readonly contextWindowTokens: number; // 运行时默认 128000，按模型调整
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
