# `dsh-profiler` — DeepSeek Harness Agent 成本监控、执行剖析与死循环熔断插件

仓库地址：https://github.com/Wuyh11/lab2-dsh-plugin

## 一、项目目标

针对微内核插件式 Agent 平台 **DeepSeek Harness (`dsh`)**（基于 **Cordis** 插件框架），开发一个开源的 LLMOps / 可观测性插件 **`dsh-profiler`**，解决 Agent 运行长任务时的三大真实痛点：
1. **黑盒烧钱**：不清楚每轮对话、每个工具调用消耗了多少 Token 和费用，也不清楚上下文窗口被谁撑爆；
2. **性能瓶颈不透明**：无法直观定位是模型推理慢，还是某个工具调用卡住；
3. **死循环失控**：Agent 经常陷入“调用工具报错 → 重试 → 同样报错”的死循环，白白耗尽 Token 预算。

通过 `dsh` 的 Cordis 生命周期 Hook 与 `dsh.bundle` 机制，`dsh-profiler` 以**零侵入宿主内核**的方式，为 `dsh` 补齐 **全链路执行剖析 + 实时成本核算 + 异常自动熔断 + 可视化报告导出** 能力。

## 二、要做什么

### 1. Cordis 插件接入与 `dsh.bundle` 打包规范
- 按 `dsh` 规范导出 `name = 'dsh-profiler'` 与 `apply(ctx, config)`，通过 `ctx.effect()` 保证插件卸载时所有监听与状态自动清理（可逆副作用）。
- 在 `package.json` 声明 `dsh.bundle` 与 `cordis.patch.yml`，支持通过 `dsh plugin add` 方式安装启用。

### 2. 全链路采集器（Collectors）
- 挂载到 `dsh` 的模型调用与工具执行生命周期（如 `tools/execute`、LLM/Session 事件）：
  - 记录每次 LLM 请求的 Input / Output / Cache Hit Token、延迟与估算费用；
  - 记录每次 Tool Call 的工具名、参数哈希/摘要、起止时间、耗时、成功/失败状态与错误摘要；
  - 按 `sessionId` 隔离存储结构化 `TraceSpan` 与轮次汇总指标。

### 3. 成本核算与异常熔断守卫（Engine & Guard）
- 内置可配置模型定价表（默认覆盖 DeepSeek-Chat / DeepSeek-Reasoner 等主流模型，支持用户自定义单价）。
- 通过 `tools/pre-execute` 拦截器实现 **3 类自动检测与熔断**：
  1. **工具死循环检测**：同一工具连续 N 次相同报错或重复相似参数调用时自动拦截，返回清晰提示迫使 Agent 换思路或交由人工处理；
  2. **预算超限熔断**：支持单会话 Token / 费用软告警与硬熔断阈值；
  3. **上下文膨胀预警**：上下文占用率超过阈值（如 80%）时发出压缩/清理提示。

### 4. 诊断报告导出与交互命令（Reporters & Tools）
- 提供诊断汇总与导出能力：
  - **Markdown 诊断报告**：轮次成本明细、Top 耗时工具、异常告警记录；
  - **独立 HTML 火焰图 / 时间线视图**：可视化展示每轮 LLM 推理与各 Tool 执行的时间占比和成本分布；
  - **JSON Trace 导出**：便于后续二次分析或回归对比。
- 暴露便捷命令/工具（如查看当前会话统计、导出报告、重置计数器）。

### 5. 测试、演示与开源发布
- 核心引擎、熔断规则、采集器与报告器完全解耦于 `dsh` 运行时，支持使用 Mock `Context` 独立运行单元测试。
- 构造典型 Demo（例如模拟工具连续报错死循环 → `dsh-profiler` 自动拦截并导出火焰图与成本报告），产出截图/录屏与完整开源 `README.md`，准备发布到 `dsh` 插件市场（添加 `dsh-plugin` GitHub topic）。

## 三、6 人分工方案

| 成员 | 角色 | 主责目录 / 模块 | 具体任务与交付物 |
|---|---|---|---|
| **成员 1** | 架构设计与 Cordis 入口 | `src/index.ts`、`src/types.ts`、`src/config.ts`、`cordis.patch.yml` | 调研 `dsh` 真实 Hook/Service API；定义核心数据模型（`TraceSpan`、`SessionProfile`、`ProfilerConfig`）；实现 Cordis `apply(ctx)` 入口、可逆卸载与 `dsh.bundle` 打包配置 |
| **成员 2** | 生命周期采集与存储 | `src/collectors/`、`src/store/` | 实现 LLM 请求与 `tools/execute` 采集器；实现按 `sessionId` 隔离的 Trace 内存存储与窗口统计计算 |
| **成员 3** | 成本核算与异常熔断引擎 | `src/engine/`（pricing / loop-detector / budget-guard） | 实现模型定价与费用计算器；实现死循环检测、Token/费用预算熔断、上下文膨胀告警，并接入 `tools/pre-execute` 守卫 |
| **成员 4** | 报告导出与诊断工具 | `src/reporters/`、`src/tools/` | 实现 Markdown 汇总报告、JSON Trace 导出与自包含 HTML 时间线/火焰图生成器；注册 `profiler` 诊断命令/工具 |
| **成员 5** | 测试与质量保障 | `tests/` | 构建 Mock Cordis `Context` 测试替身；编写单测与集成测试（覆盖费用计算、死循环熔断、预算阻断、多会话隔离、可逆卸载、恶意/异常输入容错） |
| **成员 6** | Demo 演示与开源发布 | `examples/`、`docs/`、`doc/ai-log.md` | 搭建端到端 Demo 场景并录制效果截图/GIF；完善开源安装与使用文档、`dsh` 插件市场发布元数据，汇总全员 `doc/ai-log.md` |

## 四、协作规范

- 开发前请先阅读仓库根目录的 [AGENTS.md](./AGENTS.md)（Claude Code 通过 [CLAUDE.md](./CLAUDE.md) 自动加载）。
- **安全红线**：严禁硬编码或提交 `DEEPSEEK_API_KEY`、任何凭证或 `.env` 文件；采集到的 Tool 参数在写入导出报告前须对敏感字段做脱敏处理。
- 所有修改走特性分支（`feat/`、`fix/`、`docs/`），禁止直推 `main`；人工修正 AI 问题请记录在 `doc/ai-log.md`。
