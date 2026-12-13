# 成员 4 接口与待交接项

## 核对依据

D1 基线 main 376dab7 尚无共享实现，当时仅只读查看成员 1 PR #1 的 b27c4f9。

D2 已 fetch 并核对 origin/main `b98dd2191ad76056cdefb7eeb4ae6f5d279c593e`：PR #1/#2 已合入，包含共享类型、配置、redactSensitive、入口和 estimateTextTokens。D4 已用普通 merge 整合到个人分支（e8c3f77），无冲突、没有改写已推送历史；下文 D1–D3 描述保留当时状态。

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

结果是本模块业务联合类型：成功 `{ ok: true, markdown, exportedAt }`，失败 `{ ok: false, code, message }`。它不是已经验证的 DSH 工具返回 schema；D3 后续实现的注册适配将成功值转为 string、失败转为安全异常，详情见下文。真实宿主加载仍未验收。

## D3 文件导出边界

第四构造参数可注入 ReportFileWriter。`exportReport(context, {format, path?})` 只接受 md/json/html，生成完整内容后调用 writer，成功返回相对路径、格式、UTF-8 字节数、固定时钟导出时间。未配置 writer 明确返回 EXPORT_NOT_READY。默认名称使用随机 UUID，不包含会话 ID。路径参数必须为匹配扩展名的相对文件名，不支持绝对路径、反斜线、冒号、控制字符、空路径段或点路径段。

`LocalReportFileWriter(root)` 仅用于明确的本机导出根，根及中间目录必须已存在；不自动建目录、不改变 cwd。宿主应配置专用 reports 目录，远程工作区必须注入批准的远程文件服务，不能使用本机 writer。根和相对父路径上的符号链接被拒绝；按 realpath/relative 确认目录范围，最终文件独占发布。

写入先在目标父目录创建随机 0600 临时文件，完整写入关闭后用 hard link 原子发布，已有文件/符号链接/目录不会被覆盖。成功或失败后删除自己的临时文件。文件系统不支持 hard link 时明确失败，无不安全覆盖退路。不保证突然断电后的持久性；若操作系统拒绝临时清理，返回失败但可能已有完整目标及残留临时文件，不能声称回滚成功。并发普通导出已验证；不宣称防御本地恶意进程在检查后替换父目录的竞态，可信根应限制其他写入者。

## 成员 2 存储接口核对（D3）

已只读读取 origin/member2 `b33e5f1e352bbec98e3a7da2342daa6982fb90ea` 的 TraceStore：getSessionSnapshot 同步复制 spans/usage/alerts；累积计数覆盖全历史，数组只保留最近记录，无 droppedSpans 元数据。报告继续只汇总保留 spans，不混用累计字段。代码注释明确 cache 已包含于 input，支持当前统计口径。该分支尚未合入本个人分支。

其 resetSession 仅删除 store 的 session，未包含守卫状态或 generation/epoch；不能直接充当本任务的统一 resetter。正式接入口仍需团队提供协调器。main 本轮 fetch 仍为 b98dd21，未见新合并的存储实现。

## D3 真实宿主代码核对与注册适配

2026-12-12 只读检查本机已安装 DeepSeek Harness 的 app.asar；没有修改应用、插件配置或调用用户会话。版本 `0.2.1-rc.3`，构建 `be72761ee1a6736ebcdf4f3739363b083ae53c98`，Cordis `4.0.5`。归档内 `dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js` 的 SHA-256 为 `1e53932e7c4213ea24a7d87f06960b7a7702cb21f8a5741c97242b4a470a442a`。

已核对的实际接口：

- `tools.register(definition)` 返回精确注销函数，并自动归入 Cordis 作用域生命周期；同层重复名称抛错。
- definition 必须有 `output: {schema, render}`。本模块选择规范化 string 输出：summary 为 Markdown，export/reset 为 JSON 字符串；render 返回 text 内容块。
- 原始 register 接受 JSON Schema；`defineTool` 才额外包装参数验证。本模块无新增宿主依赖，直接给原始 schema 并在 execute 内验证参数。summary/reset 仅接受空对象；export 只接受 format/path。未知字段（包括 sessionId、confirm）被拒绝。
- 可信会话是 `exec.agent.session.id`，不是旧 Mock 的 `context.sessionId`；不存在 agent 时明确 INVALID_SESSION。执行信号为 `exec.signal`。
- 宿主 `dispatchToolBody` 捕获 execute 抛错并产生失败结果。因此业务错误在适配层抛固定安全错误，不能将 `{ok:false}` 当宿主成功值返回。
- 参考内置 `dsh-tool-todo/lib/index.js` 的 output.render/exec.agent.session 用法，以及 Cordis fiber.effect 生命周期实现。

`ProfilerTools.register(host)` 提供上述版本的结构适配边界，**仅通过源码核对和模拟注册器测试，未在真实 DSH 加载执行，也未经过宿主官方声明文件的类型检查**。团队 `CordisLikeContext` 缺少上述 output/agent/signal，不应强制类型转换后冒充兼容；成员 1 需要更新真实入口装配或提供明确桥接。

注册 3 个工具只发生一次，返回可重复调用的异步 dispose。任一注册或生命周期 gate 安装失败，逆序回滚已获注销句柄；每个清理都尝试，即使其他句柄失败。REGISTER_FAILED 表示回滚成功，ROLLBACK_FAILED/CLEANUP_FAILED 表示清理未确认完成，不掩盖错误；此时保留实例注册锁，拒绝再次注册。不会按名称批量清理其他插件工具。宿主自身若吞掉 disposer 异常，本层无法恢复其隐藏结果。

register 已由真实 host 持有清理作用域；额外 `host.effect` 只设置停用标记与取消信号，不重复注册。显式 dispose 和宿主卸载都会禁用旧 execute 引用；等待授权的 reset 和等待读取的 export 在产生副作用之前重新检查信号。已经开始的 IO/协调器事务不能保证撤销；协调器负责响应 signal、完成原子事务，writer 不提供中断已发布文件的承诺。此时工具可能报告失败而副作用已经发生，调用者必须核对状态后重试。

## D3 统一 reset 与授权边界

第五构造参数 `ProfilerResetDependencies` 包含 `coordinator.resetSession(sessionId, signal?)` 和可信 `authorize(context): boolean | Promise<boolean>`。缺少依赖返回 RESET_NOT_READY；授权严格等于 true 才可调用协调器，拒绝返回 RESET_DENIED；授权/协调器异常返回 RESET_FAILED，不回传原始异常。调用前固定会话和取消信号，授权期间会话变化不会改写目标。一次调用最多调用一次协调器，等待其完成后才确认成功。

该结构接口的语义要求是：协调当前会话的 store、循环状态、告警去重，并处理在途事件（generation/epoch 或串行化）；保留预算账本或执行另行明确批准的预算重置。单独的 TraceStore.resetSession 即使结构类型相容也不满足此契约。测试中的 epoch、预算账本保留是**所需接口行为的替身示例**，不是已实现的真实采集器协调。

本轮发现成员 3 分支 `origin/codex/member3-profiler-engine`，SHA `e449cb9f82a8041cc71afabb573f49a65e4aa913`。其 PreExecuteMiddleware.resetSession 已依次清 store/budget/context/loops；诊断三工具排除于其预执行守卫检查。仍不能直接接入为最终协调器：

1. 清 store 会重置累计预算，需可信用户授权及团队明确预算策略；不能默认 authorize 总为 true。
2. 未实现采集器在途事件隔离；旧调用结束后可能重新写入已重置会话。
3. 跨模块中途异常的原子性/恢复语义尚未确认；需要验证重复 reset 和并发事件。
4. 采集器是否排除 profiler_* 自身尚需确认，避免 reset 结束立即记录自身 span。

### 给成员 1 的装配顺序（待真实集成，非当前入口已完成）

```ts
// 仅示意依赖装配；confirmedHost/coordinator/policy 由宿主与模块负责人提供。
const sanitizeText = (text: string): string => {
  const result = redactSensitive(text);
  if (typeof result !== 'string') throw new Error('Invalid sanitizer result');
  return result;
};
const profilerTools = new ProfilerTools(
  snapshotReader,
  sanitizeText,
  () => new Date(),
  approvedWriter, // 本机专用已存在目录可用 LocalReportFileWriter；远程使用批准服务
  { coordinator: confirmedCoordinator, authorize: trustedResetPolicy },
);
const registration = await profilerTools.register(confirmedHost);
if (!registration.ok) {
  // 只记录安全 code；ROLLBACK_FAILED 需检查残留注册。
  recordSafeFailure(registration.code);
}
// host 已自动拥有工具注销句柄；手动关闭可 await registration.dispose() 并检查 ok。
```

最小交接测试：启动会话 A 的长调用，等待授权后 reset A；再让旧调用结束，A 仍为空、守卫状态按策略重置、预算政策不被无授权绕过；会话 B 完全不变。随后真实调用三个工具，卸载插件并确认工具/监听清空。当前未执行这个真实跨模块测试。

## D4 共享类型与正式脱敏器整合

ReportSpan 改为团队 TraceSpan 的 Pick 字段白名单，ReportAlert 直接引用 AlertEvent，ReporterSnapshot 基于 SessionSnapshot 的 sessionId/spans/alerts 加可选覆盖信息；没有双重类型断言或虚构共享模块。运行时依旧显式字段投影，不导出 argsHash/outputTokensEstimate，不复制全历史累计统计。

MarkdownReporter.ts 新增 `sanitizeReportText`，调用真实 `redactSensitive` 并验证结果是字符串；三种 reporter 和 ProfilerTools 可显式注入此函数。原有测试清洗器继续用于边界故障测试，新增 shared 专项验证正式清洗器的 sk/Bearer/password 已知模式、Token 数字不被误删、共享快照直接消费。正式清洗器不是任意秘密识别保证；已经被上游截断或不受支持的模式需要脱敏负责人处理。

D4 构建产物和浏览器样例已切换正式清洗器，输入仍是合成 fixture。main 的 apply 仍是接收 modules 的骨架，没有自动构造成员 2/3/4 模块；package 根入口也未导出四个类。因此仅安装当前 bundle 不会自动启用本模块。组长须在 src/index.ts 内装配并按需导出，不可将现有 Mock 工具定义强转为已验证的真实 DSH 定义。

成员 2/3 分支本轮无变化，没有擅自合入未合 main 的队友功能。预算策略、在途隔离、采集排除诊断工具及真实宿主装配仍是最小外部依赖。
