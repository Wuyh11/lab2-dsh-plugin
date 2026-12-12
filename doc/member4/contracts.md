# 成员 4 接口与待交接项

## 核对依据

D1 基线 main 376dab7 尚无共享实现，当时仅只读查看成员 1 PR #1 的 b27c4f9。

D2 已 fetch 并核对 origin/main `b98dd2191ad76056cdefb7eeb4ae6f5d279c593e`：PR #1/#2 已合入，包含共享类型、配置、redactSensitive、入口和 estimateTextTokens；本分支尚未合并。此前“未合并”描述仅代表 D1 历史。

## D1 的局部输入边界

报告消费最小结构化快照：sessionId、spans、alerts，以及可选 coverage（retainedSpans/droppedSpans）。字段形状对应 README/PR #1，局部类型位于 MarkdownReporter.ts；共享类型合并后使用结构兼容/类型别名核对，不写 src/types.ts、不伪造运行时。

报告统计仅覆盖输入快照保留的 spans，不使用 PR 中未说明口径的全历史累计字段。PR #1 的 SessionSnapshot 没有 droppedSpans，缺少覆盖元数据时显示覆盖范围未提供，不能称全历史总量。

D2 查看已合并类型：SessionSnapshot 的 sessionId/spans/alerts 与当前局部边界形状一致。TraceSpan 还含 argsHash/outputTokensEstimate，当前报告有意不导出未列入 schema 的字段，不把估算输出 Token 混为真实 usage。正式类型静态适配及入口集成仍留到后续，不将只读核对视为已接入。

三个报告器将复用同一个规范化与汇总入口。受四生产文件边界限制，D1 在 MarkdownReporter.prepare 中完成；JsonReporter 通过组合调用它。若后续批准 ReportSummaryBuilder，可再提取，不能复制三套公式。

## 脱敏端口

构造时必须传入 (text: string) => string 清洗器；无默认 pass-through。参数摘要、错误、会话/模型/工具名及告警文本均经该端口。只导出定义过的字段，不盲目序列化原始对象。清洗器失败时以固定错误拒绝导出，不返回原文。

D1 使用测试专用清洗器验证调用覆盖和失败行为；不能声称已经对接成员 1 的真实 redactSensitive，也不能声称识别任意秘密。共享脱敏函数到位后由入口适配字符串端口。不要对整个统计对象做 key 名含 token 的脱敏，否则会误删 Token 指标。

D2 已确认 main 提供 `redactSensitive(input: unknown): unknown`。适配字符串端口时必须验证返回类型为 string，异常/非字符串拒绝导出。当前三种报告仍通过构造注入，浏览器样例继续使用测试清洗器。main 的抽象 CordisLikeContext 不单独构成真实宿主 API 验证证据。

## 需要成员 1/2/3 明确的接口

1. 核心类型与真实宿主版本；当前 PR 的抽象接口与真实 DSH 兼容性仍需验证。
2. getSessionSnapshot 的一致性、retained/dropped 覆盖信息及累计指标范围。
3. costUsd 未知值：缺失表示未知；未知模型返回 0 无法与免费调用区分，需明确标记。inputTokens 是否包含 cacheHitTokens；D1 fixture 按包含口径。
4. 一个统一 resetter，协调存储、循环计数、告警去重、预算策略及在途采集，不能只清 store。
5. 可信 sessionId 来源、工具 register/disposer、诊断工具被拦截时的策略与用户授权的 reset 语义。

这些事项只记录交接，没有自动给队友发送评论/Issue。接口未就绪期间独立报告开发继续。

## D3 summary 业务边界

`ProfilerTools(reader, sanitizeText, now?)` 接收 `getSessionSnapshot(sessionId)` 端口。`summary({ sessionId })` 的上下文必须由可信宿主提供，不接受模型参数指定会话。调用前捕获 sessionId；异步读取后验证快照属于同一会话，再同步渲染。reader 负责提供一致性快照。

结果是本模块业务联合类型：成功 `{ ok: true, markdown, exportedAt }`，失败 `{ ok: false, code, message }`。它不是已经验证的 DSH 工具返回 schema；宿主适配时须转换为实际协议。注册、文件导出和统一 reset 尚未实现，不把 summary 业务方法称为已注册工具。
