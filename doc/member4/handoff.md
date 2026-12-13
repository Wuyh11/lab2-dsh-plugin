# 成员 4 交接：报告器和工具

`MarkdownReporter`、`JsonReporter`、`HtmlFlamegraphReporter` 基于同一次快照的保留记录，重算费用、Token、成功率和耗时。未知用量和单价单独提示；统计不等于存储已淘汰记录之前的全历史总数。`ProfilerTools` 提供以下两种宿主接口，选择一种注册。

## 团队入口（成员 1）

在现有 `apply` 调用侧使用下列装配。`reportRoot` 是已存在、可信、非符号链接的绝对目录；`authorizeReset` 必须来自宿主审批，明确允许清空当前会话的预算和守卫记录。默认入口未提供这两个依赖，安装 bundle 不会自动启用工具。

```ts
import { apply, createDefaultRuntime, resolveConfig } from './index.js';
import { LocalReportFileWriter, withProfilerTools } from './tools/ProfilerTools.js';

const config = resolveConfig(rawConfig);
const runtime = withProfilerTools(
  createDefaultRuntime(config), new LocalReportFileWriter(reportRoot), authorizeReset,
);
const handle = apply(ctx, config, runtime);
// 卸载时调用 handle.dispose()，或由 ctx.effect 随上下文释放。
```

测试入口：`node --import tsx --test tests/member4.runtime.test.ts`。会话由上下文提供，工具参数不能传入 sessionId。

| 工具 | 参数示例 | 预期 |
| --- | --- | --- |
| `profiler_summary` | `{}` | 当前会话 Markdown，空会话也可读 |
| `profiler_export` | `{"format":"html","path":"trace.html"}` | 写入新文件；也支持 md、json，省略 path 时生成文件名 |
| `profiler_reset` | `{}` | 经授权后清空当前会话存储、预算、循环及上下文守卫，其他会话保留 |

诊断调用不记录自身。存在未结束的普通工具调用时，重置失败，待调用结束后可重试。当前团队只有 `llm/response` 完成事件；若真实宿主允许推理期间重置，应在授权回调中等待会话空闲或拒绝，避免旧请求晚到。不要仅调用 `store.resetSession`。

## 原生 DSH 接口

`new ProfilerTools(reader, sanitizeReportText, undefined, writer, resetDependencies).register(host)` 返回异步注册结果。成功后保存并调用结果的 `dispose()`。原生路径使用 `exec.agent.session.id`、`exec.signal` 和输出 schema；需由宿主提供能隔离在途事件的协调器。已验证团队接口和原生形状的测试替身，尚未在真实 DSH 客户端安装验收。
