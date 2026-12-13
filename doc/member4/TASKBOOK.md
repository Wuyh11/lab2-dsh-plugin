# dsh-profiler 成员 4：四天定时开发执行任务书

编制日期：2026-12-10｜执行时区：Asia/Shanghai｜版本：1.1（按用户要求今天启动）

## 0. 交给 Codex 前的说明

本文件是成员 4 的完整执行规格。将配套文件放入本项目专用工作目录，在该项目聊天发送《首次启动提示词.md》。先手动验证环境和第一项任务，再在同一聊天配置定时继续执行。

本次交付的是任务书与提示词，没有启动定时任务，没有修改 GitHub 仓库，没有替成员 4 写实现。真正执行时，接收任务的 Codex 应完成下述开发、测试、分阶段提交和功能分支推送。不要把“定时任务已创建”与“开发已完成”混为一谈。

### 0.1 唯一目标仓库

- 工作仓库：`https://github.com/Wuyh11/lab2-dsh-plugin`。
- 工作角色：README 中“成员 4：多格式诊断报告生成器与 Profiler 命令工具”。
- 不修改 Part 1：`Wuyh11/lab2-vscode-svg`。
- 不修改 Part 2：`Wuyh11/lab2-cli-plugin`。
- 不负责其他五位成员的采集器、存储、计费、规则引擎、插件入口、市场发布或整组最终 tag。

核对基线为远程 main 的 `376dab7f1a60e9699c439809b66d72dadac2dfcd`。本次核对时，仓库只有骨架、README、AGENTS 和配置：`src/types.ts`、TraceStore、守卫和工具宿主接入均未实现。执行时必须重新读取最新 main，不能拿这个旧基线覆盖后续同学的提交。

### 0.2 要求来源及解释

1. 原始课程文件：TypeScript、面向对象、AI 协作和第三部分 DSH 插件实践。
2. 目标仓库 README：成员 4 的具体功能和六人边界。
3. 目标仓库 AGENTS.md：严格类型、脱敏、可逆卸载、分支开发等工程约定。
4. 本任务书：细化个人执行计划、测试要求和未明确语义，不擅自把本计划中的假设说成宿主既有 API。

课程文件中 CLI 的 ShapeProvider、AttributeHandler、A/B 装配、metrics 与 p2 验收属于整组相关部分，不扩大为成员 4 的 DSH 工作。三仓库交付与课程“同一个仓库”表述的协调由组长确认，成员 4 不自动搬仓库、移动 tag 或整合另外两个项目。

## 1. 四天结束时必须交付什么

原任务卡中的四个核心文件必须存在并实现：

| 文件 | 必需能力 |
|---|---|
| `src/reporters/MarkdownReporter.ts` | 费用、Token、耗时、LLM/Tool 分布、Top-5 慢工具、告警与熔断记录 |
| `src/reporters/JsonReporter.ts` | 带 schemaVersion、导出时间、脱敏 Trace 和统计口径的 JSON |
| `src/reporters/HtmlFlamegraphReporter.ts` | 单 HTML 离线报告：KPI、可交互时间线、状态区分、详情与告警 |
| `src/tools/ProfilerTools.ts` | 注册 summary/export/reset 三个工具，当前会话隔离、安全导出、清理卸载 |

还应交付成员 4 自己的测试、验证证据、接口说明和交接文档。最终形成可正常推送的个人功能分支，由组长审核合并。不能直接提交 main、不能覆盖他人分支、不能为个人模块打 p2/final。

交付状态分两级：

- `LOCAL_READY`：三种报告与工具逻辑在确定性测试替身中可用，但真实接口或入口集成仍有外部缺项。只可称“本模块可联调”。
- `DONE`：真实共享类型、存储与统一 reset 已对接；真实 DSH 或团队固定真实接口环境下三个工具可调用且可卸载；本任务全部必需验收通过，功能分支已推送并核对。

到第四天仍存在他人接口阻塞时，如实交付 LOCAL_READY 和最小阻塞清单，不用模拟测试代替真实联调结果，不擅自接管其他成员任务。

## 2. 四天日程及调度规则

### 2.1 默认日历

用户已确定今天开始：**D1 为 2026-12-10，D2 为 12-11，D3 为 12-12，D4 为 12-13**，时区 Asia/Shanghai。**收到启动提示词后立即执行首轮，不等明天。** 后续在尚未过去的 **09:00、14:00、20:00** 时点继续。十二张任务卡是逻辑工作单元，不代表还有十二个未来定时触发。

这是用户确定的开发排期，不是课程截止日期；不自动将起始日改为明天，也不延至 12 月 14 日。修改排期时已是北京时间 12 月 10 日下午，今天 09:00 和 14:00 已过去：首轮立即执行，下一固定时点为今晚 20:00。首轮先完成 D1-R1，再在预算内推进 D1-R2/R3；今晚接着做。未完成部分在 D2 优先恢复，不制造过去的触发、不虚报已运行。若接收任务书时今天 20:00 也已过去，仍立即开始首轮，其余只排未来时点，最终交接日保持 12 月 13 日。若收到任务时整个四天窗口已经过期，则报告过期，不自行创建过去的日程。

每轮通常以一个可验证增量为目标，建议 40–60 分钟工作预算；这是规划预算，不保证调度器硬性超时。复杂任务拆分到同日下一轮，不运行终端 sleep 等待明天，也不故意拖延已完成工作。当天剩余时段用于回归、交接与修复，不凑空提交。

同日有三轮任务，但不要求每天恰好三个 commit：提交按真实逻辑增量发生，运行次数与提交次数无一一对应关系。

| 日程 | 09:00 | 14:00 | 20:00 | 当日验收门槛 |
|---|---|---|---|---|
| D1 | 仓库与接口核对、工作分支、契约和 fixtures | MarkdownReporter | JsonReporter、脱敏与一致性 | MD/JSON 在固定快照下可用，接口差异记录清楚 |
| D2 | HTML 静态布局与时间坐标 | 时间线交互和键盘操作 | 注入测试、空态、大样本、视觉验收 | 单 HTML 离线可用，交互与数据口径正确 |
| D3 | summary、工具注册与会话隔离 | export 与路径/文件失败处理 | reset、并发边界、注销与真实接口适配 | 三工具逻辑通过，完成可用依赖的接入 |
| D4 | 对接最新团队实现、联调与回归 | 浏览器验收、故障复测、干净构建 | 最终文档、功能分支推送核验和交接 | DONE 或带明确阻塞的 LOCAL_READY，结束调度 |

同一阶段未验收，下一轮先修复；独立任务可继续，例如存储未就绪时仍开发 HTML，但不能跳过失败的 reset 验收。完成较早可提前收尾；不为满足“四天”伪造跨日记录。

### 2.2 调度落实方式

优先在本项目现有聊天创建一个定时继续执行任务，提示词使用配套《每轮定时提示词.md》。如果客户端支持每天多个固定时点，使用上述三个时点；如果只能用分别配置的任务，可设置三个时点任务，但必须共享同一进度文件与互斥规则，不并发写入。

仅在所用客户端确实不支持该精确节奏时，报告实际可用节奏；可采用同聊天每小时唤醒、由进度文件领取尚未完成的当日计划项的退路，不另建系统 cron 或后台长驻循环。先查重，已有同目的调度则更新，不重复创建。

先手动完成环境检查和一个真实小增量，再启用调度。使用客户端原生调度工具，不手写伪造自动任务标记。不报告未经工具确认的“创建成功”。本地运行需要项目持续可访问、电脑开机、应用运行与网络可用；离线时段不保证执行或补跑。

### 2.3 四天后的停止

- D4 最后一轮结束后，停止主动功能开发并暂停/结束本任务调度，给出最终交接。
- DONE 时可提前停止。
- LOCAL_READY 或 BLOCKED 时也在四天结束后交付，不无限自动续期。继续修复或延长由用户另行指定。
- 到期未执行到的任务列为未完成，不声称已经运行。
- 不变的非行动状态不反复通知；完成节点、推送失败、真实阻塞、最终交付需要通知。

## 3. 权限、文件归属和协作边界

### 3.1 Git 操作范围

用户将本任务书用于执行后，允许 Codex 在成员 4 专用 checkout 上创建或复用个人分支，开发、测试、分阶段 commit，并向本项目的该功能分支常规 push。建议分支名 `feat/member4-reporters-tools`；若它已被其他执行者使用，选择带短后缀的新成员 4 分支并落盘，不覆盖。

不在 main 提交，不 force push，不重写已推送历史，不自动 merge 到 main，不修改权限、不添加协作者、不建 release、不打 tag。最终生成可直接粘贴的 PR 描述；本任务默认不自动发 GitHub 评论、Issue 或 PR，以免把内部接口建议作为消息发给其他成员。

有写权限就直接推送已核对的个人分支；认证失效时让用户通过正常登录完成，不让用户在聊天里粘贴 token。不擅自 fork、替换 origin 或另建远程仓库绕过权限问题。

### 3.2 生产代码边界

默认生产代码只改原任务卡列出的四个文件。可以在这些文件内定义成员 4 局部使用的类型和小型纯函数，核心模块行为仍通过封装类实现，不能把所有逻辑写成公共数据袋与自由函数集合。

需要单独抽出统计、文件导出适配器或契约时，先列出理由与归属，尽量使用团队已批准的公共接口。新增 `src/reporters/ReportContracts.ts`、`ReportSummaryBuilder.ts` 或 `src/tools/ReportFileWriter.ts` 等生产文件应由组长明确认领后纳入成员 4 范围；在未确认前先在原四文件内实现，不因纯拆文件需求阻塞开发。

不得修改：`src/types.ts`、`src/config.ts`、`src/redact.ts`、`src/index.ts`、`src/store/**`、`src/collectors/**`、`src/engine/**`、`cordis.patch.yml`、公共 package/tsconfig。公共接口不适用时记录一份具体补丁建议交给组长，不为了通过编译偷改接口。

### 3.3 自己的验证与文档目录

本任务书明确增加成员 4 独占的以下辅助范围，避免与成员 5/6 已认领文件冲突：

```text
tests/member4.markdown.test.ts
tests/member4.json.test.ts
tests/member4.html.test.ts
tests/member4.tools.test.ts
tests/member4.fixtures.ts
doc/member4/TASKBOOK.md
doc/member4/plan.md
doc/member4/progress.md
doc/member4/contracts.md
doc/member4/verification.md
doc/member4/handoff.md
doc/member4/pr-description.md
doc/member4/runs/
```

不要改成员 5 的 `tests/reporters.test.ts`、`tests/integration.test.ts` 和 MockCordisContext；不要改成员 6 的 examples、README、doc/images 和 doc/ai-log。可生成截图、示例报告到成员 4 本地交付输出目录，再由成员 6 选择归入整组演示。

当前 npm test 只匹配 `tests/*.test.ts`，成员 4 测试因此放在 tests 根下；不要默默放进 tests/member4/ 子目录导致 CI 不执行。公共脚本变更通过交接提出。

提交图像和导出样例之前清查内容；大规模压力样本、临时浏览器资产、运行锁与机器专属路径只放 Git 忽略的本地 scratch。不给整组 `.gitignore` 做无关改动，可以用本地 `.git/info/exclude` 管理本轮临时目录。

## 4. 执行前第一小时必须完成的检查

1. 确认 checkout 的 origin 正是目标仓库，记录根路径、当前分支、基线 hash、Node/npm 版本、仓库身份认证情况。
2. 读取 AGENTS、README 成员 4 卡片和最新 src/types、TraceStore、统一 reset 接口及入口装配；不存在就明确写不存在。
3. 检查实际 DSH/Cordis 版本和工具注册接口依据。只读团队锁定的宿主版本源码或类型，不根据 README 的概念名字自创兼容性。
4. 检查 Git 工作区。发现未知未提交变更不 reset/clean/stash 覆盖；切换到独立工作目录或保留现场并说明。若已有适用成员 4 checkout，复用，不反复 clone。
5. 安装依赖：有锁文件优先 npm ci；无锁文件按团队方式安装并记录，未经成员 1 协调不提交自己生成的公共锁文件或修改依赖。
6. 运行当前基线 build/check，记录已有失败。当前没有 src 或 tests 的骨架可能无法通过，不能把它算作本次新增回归，也不能把其失败当成“全部模块无法工作”而停止独立报告逻辑。
7. 创建个人分支和成员 4 状态文件。集中列出真正影响联调的最小接口问题；等待期间继续 fixtures 与报告开发，不反复要求用户确认常规事项。

## 5. 共享接口契约：先写清楚，不能凭空假定

### 5.1 报告输入

沿用仓库定义的 TraceSpan/AlertEvent。成员 4 需要一份只读、会话隔离的快照。建议形状如下，名称可按团队实际类型调整：

```ts
interface ReporterSnapshot {
  readonly sessionId: string;
  readonly spans: readonly TraceSpan[];
  readonly alerts: readonly AlertEvent[];
  // 可选：上游提供才显示；不得根据猜测伪造。
  readonly coverage?: {
    readonly retainedSpans: number;
    readonly droppedSpans: number;
  };
}

interface ReporterRenderOptions {
  readonly exportedAt: string; // 注入 ISO 时间，测试固定
}
```

这是本任务建议契约，不能宣称当前仓库已提供。报告器只读快照，不读取全局 store，不启动采集，不修改输入。跨 await 的导出先获取一致性快照；不能 MD 一半读到 reset 前、另一半读到 reset 后。

成员 2 如果提供同等结构，可通过结构类型兼容直接消费，不造第二套 TraceSpan。缺少成员 1 核心类型时，先将类型样本放 scratch/fixtures，用于设计与预览；不往 src/types.ts 写临时类型，不留伪造运行时模块。可在报告模块内用最小局部输入接口取得可测试进展，但必须记录临时边界，D4 对接真实共享类型，禁止 any/ts-ignore/双重断言硬压不兼容。

### 5.2 工具依赖端口

建议用构造注入和局部接口表达需求，实际名称由团队契约确定：

```ts
interface SessionReader {
  getSessionSnapshot(sessionId: string): ReporterSnapshot | Promise<ReporterSnapshot>;
}

interface SessionResetter {
  resetSession(sessionId: string): Promise<void>;
}
```

ProfilerTools 还需：当前调用的可信 sessionId、工具注册及注销能力、写文件能力/导出根目录、经过核实的脱敏能力、可注入时钟。不能因为 src/types.ts 里缺少这些就手写一个“CordisLikeContext”并宣称已完成真实 DSH 适配。

业务工具方法与宿主 glue 分开：summary/export/reset 逻辑可在测试替身上独立执行；register 方法仅负责真实工具 schema、上下文到 sessionId 的映射和 disposer。共享入口 src/index.ts 的装配改动由成员 1 完成，交接给他具体构造参数、注册调用和清理方式。

### 5.3 必须尽早交接的五个问题

| 接口归属 | 需要确认的事 | 未就绪时的做法 |
|---|---|---|
| 成员 1 | shared types、DSH 版本、工具注册与异常返回格式、实例清理方式 | 局部业务接口＋测试替身；不声称真实注册完成 |
| 成员 2 | 快照类型、累计值与截断范围、缺失 usage、并发快照语义 | 先以 spans 统计并明确“保留记录范围” |
| 成员 3 | 费用未知标记、缓存包含关系、告警身份、reset 需要清除的规则状态 | 显示未知，不自己再做定价或规则引擎 |
| 成员 1/2/3 | 一个统一 reset 如何覆盖 store、循环计数、预算告警与上下文状态 | 注入统一 resetter；缺失则该功能联调阻塞，不假装只清 store 就完成 |
| 成员 1/3 | 预算拦截后 summary/export/reset 如何仍可用，reset 是否允许降低预算计数 | 提出诊断工具策略与可信用户重置约束，由守卫负责人接入 |

reset 可能使模型规避预算限制：不能把“任意模型可以调用 reset 并清空预算”当作理所当然。至少让团队决定可信用户授权或会话重置策略。成员 4 按统一策略调用，不在报告层自行清空安全控制状态。

文档讨论与补丁建议写 doc/member4/contracts.md。默认不使用工具向同学发消息；用户明确要求发送后再执行。

## 6. 统一统计口径：三种报告必须一致

### 6.1 费用

- 只汇总上游提供的 costUsd，不在 Reporter 重新查询价格或重新计费。
- 费用未知计数默认针对 LLM 调用；普通工具没有 costUsd 不因此被统计为一条未知模型费用。若工具另有收费，由上游显式提供数值/计费状态后纳入，并说明范围，不能凭工具名字猜测。
- costUsd 缺失时是未知，不按免费处理。输出已知费用小计和未知费用调用数；全未知时显示“未知”，已知的 0 与未知区分。
- 当前 README 让定价器对未知模型返回 0，但 TraceSpan 没有未知价格标记，这是需要交接的真实缺口。与成员 3 约定缺省 costUsd 或额外明确状态后再声明报告能识别未知费用；不要仅根据值为 0 推断它未知。
- 全程用数值保留精度，显示时统一 USD 精度和舍入。小于显示精度的正数展示 `< $0.000001` 等明确形式，不让用户误认为零费用。

### 6.2 Token

- 只统计 kind=llm 且提供 usage 的记录，缺失 usage 数量单独展示。
- 先确定 inputTokens 是否已包含 cacheHitTokens。常见口径为 input 包含 cache，不能再将 cache 加进总 Token；在收到团队正式定义前记录这一待确认项。
- 报告显示 input/output/cache 三项及其包含关系，total 使用已确认的口径。
- 不能从累计 input Token 推断当前上下文占用；本角色只展示上游已经产生的 context-bloat 告警。

### 6.3 耗时与成功率

- 累计调用耗时：所有有效 span durationMs 之和。
- 观测时间跨度：max(startedAt+durationMs)−min(startedAt)。不是完整会话墙钟时长，空记录为无可用跨度。
- 并行调用累计耗时可以超过观测跨度，不能把它们混成一个“总耗时”。LLM/Tool 占比以累计调用耗时为分母，并标明这一口径。
- 工具执行成功率：ok/(ok+error)，blocked 单独计数；分母为 0 显示 N/A，不用 100% 或 NaN。
- Top-5 慢工具默认按工具名聚合累计执行耗时降序，展示调用次数与最大单次耗时；平局用稳定的名字比较规则。blocked 不算执行时长。
- 拦截次数以 blocked tool span 为准；AlertEvent 的 block 数单独列为“阻断告警数”。两者可能不一一对应，不能相加或假定每个告警都是拦截。

### 6.4 数据范围与异常

- 会话 snapshot 有丢弃记录时，不把保留 spans 的合计叫全历史总量；展示 retained/dropped 和统计覆盖范围。
- 若上游另给累计指标，报告可使用，但必须标明全历史指标与保留时间线的区别，三种格式一致。
- 不默默去重不同 span，也不自行合并相似事件。重复 spanId、跨会话混入、非法时间/数值是输入契约问题，返回清楚诊断，不能生成看似正确的总计。
- valid 的零耗时、零费用、空会话合法。负值、非有限数及无效日期不让 CSS/JSON 出现 NaN/Infinity；明确拒绝或带 warnings 排除，策略须统一且有测试。
- 默认维持稳定顺序，时间排序同值时按原序；固定 exportedAt 后同输入应产生相同内容。

## 7. 三个 Reporter 的实现要求

### 7.1 MarkdownReporter

核心接口建议：`new MarkdownReporter(...).render(snapshot, options): string`。参数与实际公共契约协调，报告类不写文件。

输出内容顺序：标题与会话、导出时间和数据范围 → KPI → LLM/Tool 累计耗时分布 → Top-5 工具 → 告警/熔断明细 → 未知/缺失数据说明。

所有自由文本按输出上下文处理：表格里的竖线和换行要转义或规范化；不要把 errorMessage 作为可执行 HTML 直接插入；对原始 HTML 标签进行编码。带反引号的名称不能破坏行内代码或围栏。纯报告不自动创建可点击的危险 URL。

空会话明确展示“暂无记录”；无告警展示“暂无告警”；缺失费用和 usage 有具体提示，不抛错。不要输出机器私密绝对路径、原始请求正文或未脱敏参数。

### 7.2 JsonReporter

采用版本化封装，至少包含 schemaVersion、exportedAt、sessionId、summary、spans、alerts 与 warnings。schemaVersion 首版可为 `1.0.0`，文档明确单位和枚举。

生成对象后 JSON.stringify，不能手工拼 JSON；JSON.parse 可成功读回。稳定字段顺序和数组排序策略写明，固定导出时间可确定性测试。原 Trace 数据只读，不能为脱敏修改 store 中的原对象。

导出只允许预先定义的字段。argsPreview、errorMessage、alert.message、sessionId/name 等展示字符串都需经过团队脱敏策略；不能只检查 argsPreview。敏感信息检测失败时返回安全错误或删除不安全字段并写清 warnings，不能以“脱敏器异常”为由直接回退到原始 JSON。

上游正常脱敏＋导出前防御检查是两道边界，但不宣称通用正则能保证识别任意秘密。测试用无效的合成密钥标记，不使用真实凭据。

### 7.3 HtmlFlamegraphReporter

最终必须是一个 UTF-8 HTML 文件：内联 CSS/JS，不依赖 CDN、远程字体、图片、API 请求或本地 node_modules。浏览器直接打开可用，关闭网络后仍可交互。不要为了做报告搭建 React 服务、Vite 项目或安装大图表库。

HTML 包含：

1. 顶部会话信息、导出时间、数据范围和四项 KPI：费用估算、Token、工具执行成功率、拦截次数。
2. 耗时概览和 Top-5 工具。
3. 以相对时间显示的交互式瀑布时间线：区分 LLM/Tool，状态 ok/error/blocked 有颜色和文字双重标识。
4. 可筛选 kind/status/name，点击条目查看详情，提供清除筛选与空结果状态；筛选默认只影响列表/时间线，汇总 KPI 保持完整快照，文字标明。
5. 告警列表和数据口径说明。

基础 TraceSpan 没有 parentSpanId，不伪造嵌套调用树。保留原文件类名 HtmlFlamegraphReporter 以符合任务卡，但界面名称使用“执行时间线”；只有团队之后提供可信父子关系才增加真正的嵌套火焰图。

时间线坐标：最早 startedAt 为 t0，条目 x=(startedAt−t0)/range，宽度基于 durationMs；零耗时显示可选中的最小标记但详情仍显示 0 ms。并行跨度放到独立行或合理泳道，不能把重叠调用首尾拼接成假的串行耗时。长名称省略但详情完整，时间轴不挤压正文。

交互要求：悬停能看基本详情；键盘 Tab 能定位条目，Enter/Space 可打开详情；按钮、筛选和详情具有可读 label 与焦点样式。不要仅靠 hover 或颜色传达错误。

### 7.4 HTML 注入边界

- 文本、属性、内联数据分别按各自上下文编码，禁止把 HTML 转义当作通用脚本转义。
- 最稳妥的交互是静态生成安全 DOM，JS 用 textContent 更新；不得将自由文本赋给 innerHTML。
- 若使用 `<script type="application/json">`，序列化后仍需处理 `<` 等字符，保证包含 `</script>` 的名称不能提前结束脚本元素。读取时用 JSON.parse(textContent)。
- 原始字符串不拼接到 JS 代码、事件属性、CSS 选择器、style 或 href；id 使用内部安全序号，不使用工具原名作为 HTML id。
- 测试覆盖 `<script>`、`</script><img ...>`、引号、反引号、`&`、Unicode 分隔符、带 HTML 的告警和名称。打开报告后确认没有注入执行或外部请求。

### 7.5 样式与数据量

按诊断工具设计：清楚的数字、统一单位、可读的密集表格、足够对比度、窄屏仍能查看。无需堆砌装饰或复杂动画。

用 1280px 和约 390px 宽度检查。时间线区域可以横向滚动，正文不能整页溢出。至少用 1,000 条合成 span 做可用性验证；达到渲染上限时分页/分批并明确显示总条数及当前范围，不悄悄只留前 N 条。搜索过滤和导出不改变原始快照。

## 8. ProfilerTools 的业务与宿主契约

### 8.1 注册与生命周期

三个工具稳定命名：`profiler_summary`、`profiler_export`、`profiler_reset`。schema、description、参数校验和结果形状匹配团队锁定的真实 DSH 版本。

注册返回的清理函数必须归入宿主生命周期；不能因重复 activate 累积监听或重复注册。若第三个工具注册失败，回滚此前已注册工具。清理应可重复调用且不会清掉其他插件工具。不要盲目将已自动归入 ctx 生命周期的注册再包装成多次注册。

对业务预期错误返回宿主规定的工具错误结果；不把异常吞掉后伪造成功。未知 sessionId/上下文缺失不默认选择第一个会话。错误输出不得携带原始敏感输入。

### 8.2 profiler_summary

- 读取可信调用上下文中的当前 sessionId；不允许普通参数任意指定别人的 sessionId。
- 获取一致性快照，生成 Markdown，返回给当前调用者。
- 空会话也能返回“暂无记录”；失败不清空数据、不改变告警/预算状态。
- 不能为 summary 额外调用 LLM，不能自己重新产生 Token 成本。
- 该诊断工具是否被采集、是否排除循环检测由成员 1/3 统一规定；本模块不私自绕开全局策略。

### 8.3 profiler_export

参数建议：`format: 'md' | 'json' | 'html'`、`path?: string`；最终以批准 schema 为准。格式扩展名一致；未指定时，在当前可信工作区下的专用 reports 目录生成安全文件名。用户可指定根目录内相对路径，不能将任意宿主路径视为允许输出。

先渲染完整报告，再执行文件写入，最后返回成功回执：format、相对路径、UTF-8 字节数、导出时间。磁盘上的文件成功写入后才能返回成功。获取同一快照后该次渲染不得再次查询状态造成前后不一致。

路径策略至少包含：

- 路径根来自宿主可信工作区或明确配置，不从模型输入推导；远程工作区只能经团队批准的文件服务访问，不能误写到本地同名目录。
- 使用 path.relative 等语义检查包含关系，不用 startsWith 误认 `reports-other` 为 `reports` 子目录。
- 拒绝绝对越界、`..` 越界、NUL、URL/file URI、空目录目标、与 format 不符的扩展名；默认不覆盖已有文件，给出重命名提示。
- 检查实际父目录与已有路径中的符号链接，拒绝跳到导出根外；平台处理差异与威胁模型写清。不宣称简单字符串校验可防本地恶意进程竞态。
- 采用独占创建或适当原子写入，失败不截断原文件；清理自己创建的临时文件。不得 chmod、改变 cwd、覆盖源码或把任意路径自动建为目录。
- 默认导出位置要避开会被提交的源码目录。测试用临时目录，不能往用户真实 Downloads/桌面测试。

覆盖目录不存在、无写权限/模拟 EACCES、父目录是文件、目标已存在、符号链接越界、磁盘写失败、两次导出撞名。实际权限测试若因执行用户权限无法复现，使用文件端口替身注入错误并保留真实临时目录成功测试，不伪报真实 EACCES 已测。

文件 IO 可通过构造注入的函数/接口或同文件内的封装 writer 完成，方便测试。四文件范围内实现即可，不强行创建大 IO 抽象框架。

### 8.4 profiler_reset

- 重置当前会话存储与规则状态，不能影响其他会话。
- 必须调用统一的 SessionResetter；不通过清空数组、删除私有字段或自行重建守卫达到表面效果。
- 统一 resetter 未接入时返回明确的尚未就绪/失败结果，不仅清 store 后回成功。
- 成功后 summary 为空，已重置的重复失败计数与告警去重状态符合团队 reset 策略；预算账本是否保留依照团队明确契约。
- 对正在运行的调用与 reset 的竞争，需要由统一协调器约定：序列化或 generation/epoch 隔离。报告层不能独自解决采集器回填旧数据。交接一条明确的在途事件测试。
- 重复 reset 的业务结果幂等；失败时返回真实结果，不能声称已经恢复全部状态。跨 store/guards 原子性由统一 resetter 保证，测试替身必须能验证调用一次及失败传播。
- 明确诊断工具自身是否计入 reset 后统计，避免 reset 返回时又产生一个 span 导致“为空”测试永远失效。由采集/守卫负责人定义统一排除或口径。

## 9. 测试要求与固定样本

所有成员都测试自己的模块；成员 5 做整组集成，不能以“测试归成员 5”为由不验证成员 4。当前测试框架是 Node test + tsx，不额外引入 Vitest/Jest。

### 9.1 四组基础 fixture

1. `empty`：一个有效 sessionId，spans/alerts 为空。
2. `normal`：两个 LLM span、多个工具（ok/error/blocked）、至少一对时间重叠、零耗时项、warn/block 告警；固定时间、费用与 usage，手算并写明预期指标。
3. `incomplete-and-truncated`：部分 usage/cost 缺失、上游标明记录截断，验证未知与范围说明。
4. `hostile-text`：中文、长名称、换行、表格竖线、反引号、引号、合成密钥、HTML/闭合 script 负载；不使用任何真实私密数据。

所有 fixtures 直接实现明确类型，不使用 any。deepFreeze 或前后快照验证 renderer 不改变输入。时钟固定，字节结果稳定。

### 9.1.1 normal 样本的建议数值

以固定 epoch 时间为 t0，表中 start 为相对毫秒。Token 样本暂按 input 已包含 cache 的口径定义，正式对接时核对团队契约。

| span | kind/name | start | durationMs | status | usage / cost |
|---|---|---|---|---|---|
| L1 | llm/model-a | 0 | 1000 | ok | input=1000, output=100, cache=200, costUsd=0.002 |
| T1 | tool/read_file | 1000 | 300 | ok | 无 usage，无额外计费 |
| T2 | tool/run_tests | 1000 | 500 | error | 无 usage，无额外计费 |
| T3 | tool/run_tests | 1500 | 0 | blocked | 无 usage，无额外计费 |
| L2 | llm/model-a | 1600 | 400 | ok | input=500, output=50, cache=0, costUsd=0.001 |
| T4 | tool/read_file | 2000 | 100 | ok | 无 usage，无额外计费 |
| T5 | tool/stat | 2100 | 0 | ok | 无 usage，无额外计费 |

另有两个告警：一次 warn 和一次 block，固定有效时间。手算预期：7 条 span；已知模型费用 $0.003；input=1500，output=150，cache=200，total=1650；累计调用耗时 2300 ms，其中 LLM 1400 ms、Tool 900 ms；观测跨度 2100 ms；工具执行成功率 3/4=75%；blocked tool=1；block 告警=1。工具耗时排行是 run_tests 500 ms、read_file 400 ms、stat 0 ms，blocked 调用不计执行次数和执行耗时。

该样本故意有并行工具与空隙，不能把 2300 ms 显示为观测跨度。另加费用全未知、无已执行工具、完全同时间戳等边界样本，验证统计不是只针对这一张表硬编码。

### 9.2 最低验收矩阵

| 编号 | 验证项 | 预期 |
|---|---|---|
| M01 | Markdown 正常报告 | 费用、Token、两个耗时口径、Top-5、告警都正确 |
| M02 | 空会话 | MD/JSON/HTML 都可用，不含 NaN/Infinity |
| M03 | Markdown 特殊文本 | 表格/代码/HTML 不破坏结构或执行 |
| J01 | JSON parse 与版本字段 | 字段、单位和导出时间符合契约 |
| J02 | 三格式一致 | 固定输入的摘要数值一致，不做重复计费 |
| J03 | 敏感字符串 | 三格式均不出现合成秘密，输入保持不变 |
| D01 | 未知费用/usage | 有未知计数或明确未知状态，不变成免费 |
| D02 | 并发 span | 累计耗时与观测跨度分开，时间线保留重叠 |
| D03 | blocked | 不进入执行成功率分母，拦截/阻断告警不混算 |
| D04 | 截断数据 | 范围说明真实，不把保留样本合计当全历史 |
| H01 | 离线 HTML | 不请求外部资源，样式和交互正常 |
| H02 | 时间线 | 位置/宽度/排序正确，零耗时可选择 |
| H03 | 筛选和详情 | kind/status/name 过滤可用，清空后恢复 |
| H04 | 键盘与窄屏 | Tab/Enter 可操作，正文无整体溢出 |
| H05 | XSS | DOM 无注入执行；闭合 script 文本安全 |
| H06 | 1,000 span | 无明显卡死，分页/截断有明确提示 |
| T01 | summary | 只读当前会话，失败不改状态 |
| T02 | export 成功 | 三种文件实际存在、可读取、字节数正确 |
| T03 | export 拒绝 | 越界/链接/撞名/错误格式不产生错误文件 |
| T04 | export IO 失败 | 无成功回执、不破坏原文件、不留无主临时文件 |
| T05 | reset | 统一 resetter 一次调用，跨会话隔离，失败不报成功 |
| T06 | 卸载 | 三工具解除注册，重复 dispose 安全，其他工具不受影响 |
| T07 | 部分注册失败 | 已注册项回滚，无泄漏 |
| I01 | 真实接口 | 当前共享类型及真实注册 API 接通，无伪造兼容层 |
| I02 | 真实宿主调用 | summary/export/reset 可触发，卸载后不可用 |

M/J/D/T 用 Node 测试；H 中交互、布局与注入执行需要真正浏览器检查，不能仅搜索 HTML 字符串就写“浏览器测试通过”。没有浏览器能力时记录待验收并继续其余项目。可用工具存在时直接执行，不要求用户重复上传截图代替可自动检查的工作。

### 9.3 实际命令

成员 4 专项（适用于当前仓库脚本）：

```bash
node --import tsx --test tests/member4.markdown.test.ts tests/member4.json.test.ts tests/member4.html.test.ts tests/member4.tools.test.ts
npm run build
npm run check
git diff --check
```

TS 当前只 include src，node test 使用 tsx 转译不等于 tests 已做完整 TS 静态检查。不要声称 check 覆盖所有测试文件的类型；如需测试类型检查，交接成员 1 配置统一 test tsconfig，或使用本地非提交的检查配置明确覆盖自己的测试。

源文件 NodeNext 相对导入沿用团队约定，避免运行 tsx 正常但编译产物的扩展名无法加载。D4 要执行一次构建产物的最小导入/渲染验证，不能只在源码转译器里测试。

全仓 check 因其他成员代码失败时，记录基线与受影响位置，自己的测试继续；不跳过断言、不删别人的测试、不用 ts-ignore 压错。模块通过、全仓失败、真实宿主未测三种状态分开报告。

## 10. 十二轮逐项执行卡

### D1-R1：环境与接口基线

- 执行第 4 节检查，创建/复用成员 4 分支。
- 将 TASKBOOK、plan、progress、contracts 写入成员 4 文档目录，记录实际四天日期和下一次计划时段。
- 查清 TraceSpan、snapshot、reset、注册/注销接口；列出“存在/缺失/待确认”，不要把缺失项写成已完成。
- 编写四组 fixtures 的设计与最小 fixture 文件，明确正常样本手算数值。
- 完成标准：有真实基线证据和可推进的独立接口；未得到共享类型仍不修改其归属文件。
- 建议提交：`docs(member4): define report contracts and four-day delivery plan`。

### D1-R2：MarkdownReporter

- 定义一致的统计辅助逻辑，优先保持在允许文件内，其他报告器复用其明确接口，不复制三套计算公式。
- 实现 Markdown 正常/空态/未知值/Top-5/告警输出。
- 完成 M01/M02/M03、D01/D02/D03/D04 的相关断言，验证不修改快照。
- 完成标准：正常样本各数值与手算一致，含特殊文本仍可读，失败不泄露原始输入。
- 建议提交：`feat(member4): add deterministic Markdown session reports`。

### D1-R3：JsonReporter 与输出安全

- 实现 schemaVersion、exportedAt、summary/spans/alerts/warnings。
- 接入团队脱敏接口；未提供时保持明确注入依赖，以测试替身开发；不能把永久 pass-through 作为默认脱敏。
- 完成 J01/J02/J03，比较 MD 与 JSON 同一 fixture 的统计。
- 记录 D1 gate；剩余接口问题交接文档中保持可执行的请求形状。
- 建议提交：`feat(member4): add versioned and sanitized JSON exports`。

### D2-R1：HTML 布局与时间线基础

- 创建离线 HTML 文档结构、KPI、耗时分布、工具表、告警列表。
- 实现 t0/range 坐标、重叠展示、零耗时标记；固定样本可视化对应实际时间。
- 不在无 parentSpanId 时伪造火焰调用层级，不引入远程依赖。
- 完成标准：浏览器打开可见完整数据、样式和正确的时间位置；记录首轮截图和可复现生成方式。
- 建议提交：`feat(member4): render standalone HTML execution timelines`。

### D2-R2：交互与可访问性

- 加入 kind/status/name 筛选，点击/键盘详情，清空筛选和无结果状态。
- 统一状态颜色和文本标识，检查长名称、中文、时间标签。
- 对 1280 与 390 宽度进行浏览器检查，避免整页水平溢出。
- 完成标准：H02/H03/H04 有实际点击、键盘和截图证据；核心数据不依赖悬停才能获得。
- 建议提交：`feat(member4): add timeline filters and accessible span details`。

### D2-R3：HTML 安全与规模验收

- hostile fixture 覆盖标签闭合、自由文本、JSON script 数据和告警列表。
- 验证不发网络请求、没有脚本注入；报告中所有可见与导出的文本走同一脱敏边界。
- 1,000 span 检查，明确渲染范围；空快照和全零耗时不崩溃。
- D2 gate：离线 HTML 可以交给成员 6 预览，注明样例为模拟数据。
- 建议提交：`test(member4): harden report injection handling and offline rendering`。

### D3-R1：summary 与工具生命周期

- 基于已验证宿主 API 实现 register/dispose；共享接口仍缺时实现业务方法并列出接入缺口。
- summary 绑定当前会话、读取一致快照、返回 Markdown。
- 测试成功、空会话、缺失会话、错误与部分注册回滚；检查不影响其他会话和插件工具。
- 完成标准：T01/T06/T07 通过；真实注册未测时明确标注。
- 建议提交：`feat(member4): expose session summaries through profiler tools`。

### D3-R2：export 与文件处理

- md/json/html 统一导出，固定根目录、文件名策略、扩展名和安全错误回执。
- 实现目录包含/符号链接策略、独占写入、冲突拒绝与失败清理。
- 完成 T02/T03/T04，真实临时目录测试与模拟 IO 失败都要有。
- 完成标准：报告能从磁盘重新读取并验证，不改 cwd、不写出允许根、不覆盖已有内容。
- 建议提交：`feat(member4): add bounded report exports with safe file writes`。

### D3-R3：reset 与跨模块交接

- 接入统一 resetter，验证只作用于当前会话、失败传播、幂等结果和在途事件约定。
- 与预算/循环守卫契约对齐，确认被拦截时诊断工具仍可用、reset 不成为任意预算绕过入口。
- 为成员 1 给出具体装配示例和 disposer 归属，为成员 5 给出测试调用方式。
- D3 gate：三工具业务完成，接口缺项集中记录；不能以 mock 里的空数组冒充真实 reset。
- 建议提交：`feat(member4): coordinate session reset and tool cleanup`。

### D4-R1：同步团队接口并联调

- fetch 最新 main；在安全条件下将已确认团队进展整合进个人分支。不自动 rebase 已推送历史；必要时 merge main，冲突在本人文件内解决，其他归属不明冲突交接。
- 去掉临时类型样本对生产逻辑的依赖，确认真实 shared types、snapshot 与 resetter 相容。
- 由成员 1 接入口装配；成员 4只给受控接口，不擅改 src/index.ts。已有入口已合并时实际调用三个工具并测试卸载。
- 完成 I01/I02 或如实写 LOCAL_READY 阻塞。
- 建议提交：`fix(member4): align reporting tools with integrated host contracts`，仅确有代码调整才提交。

### D4-R2：最终回归与视觉复核

- 跑专项、build、check、diff --check；测试构建产物；在干净临时 checkout 重现可运行范围。
- 重测所有安全和失败路径，浏览器查看正常、空态、恶意文本、窄屏、长列表。
- 记录命令、退出码、基线与实际结果；截图注明模拟/真实。
- 列出全部已通过、未执行、失败项目；修关键问题后只针对变更重跑相关项，再执行最终回归。
- 建议提交：`test(member4): verify report formats and profiler tool integration`。

### D4-R3：交付与停止

- 完成 verification/handoff/pr-description，说明四核心文件、接口依赖、命令示例、浏览器证据、未解决事项。
- 提交最终成员 4 文档及修正；推送功能分支，查询远程分支 hash 与本地 HEAD 一致。
- 检查最终 diff 路径，确认无其他成员生产文件或公共脚本越界改动。
- 报告 DONE 或 LOCAL_READY/BLOCKED，附分支链接和最终 hash；不发未经授权的组内消息，不自行合 main 或打 tag。
- 停止该四天调度。若客户端不支持自停，将状态设到期后立即退出并提醒一次用户手动停用。
- 建议提交：`docs(member4): deliver report tooling verification and handoff`。

## 11. 每轮自动执行的固定算法

1. 读取本任务书、最新 AGENTS、成员 4 进度和契约，核对当前日期、D1–D4 和终止条件。
2. 在 Git 忽略的本地状态目录原子获取运行锁，记录本执行者及开始时间；已有活跃执行者则退出。遗留锁须确认执行者已经结束后才能清除，不能仅凭年龄删锁。
3. 核对分支、origin、工作区与上一轮检查点。保留未知改动，不能运行破坏性的 reset/clean。
4. 识别今天最早未通过的计划项，先修既有失败；被外部依赖卡住则推进独立任务并集中记录缺项。
5. 确定本轮具体行为与测试，再实现。持续工作时定期报告有意义的新进展，不反复播报“仍在运行”。
6. 跑相关专项与类型检查，审查 diff、文件归属、脱敏、统计口径及错误传播。全仓失败如实区分来源。
7. 有实质进展才更新运行记录和进度；未完成就保存下一步，不改成通过。不要为时间戳更新制造 commit。
8. 明确 stage 本人文件，再按逻辑提交；通过验证的增量正常推送个人分支。环境失败则保留本地提交并记录未上传。
9. 查询远程 hash 校验推送。运行回执在聊天或本地状态记录，避免为记录本次提交 hash 反复产生新提交。
10. 释放锁。阶段完成、阻塞、推送失败或最终完成时通知；同一未变化状态保持安静。

调度是继续工作机制，不是保证每天到时所有依赖自动就绪。不要为了“按期完成”隐藏错误或越权修改队友接口。

## 12. 进度文件与证据模板

`doc/member4/progress.md`：

```markdown
# 成员 4 进度
状态：IN_PROGRESS / LOCAL_READY / DONE / BLOCKED / WINDOW_ENDED
项目根目录：本地记录，提交版不暴露不必要的机器私密路径
工作分支：feat/member4-reporters-tools
起始日：YYYY-MM-DD，Asia/Shanghai
结束日：YYYY-MM-DD，20:00 最终轮
当前计划项：D2-R2
已通过门槛：D1
下一步：……
共享接口：types 已就绪；snapshot 已就绪；统一 reset 待成员 1/3
最近检查：实际命令、时间、退出码、摘要
真实 DSH 验收：未执行 / 通过 / 失败
推送：已同步 / 待推送 / 失败原因
阻塞：原因、影响项、需要提供的具体接口
```

每次有实质结果的 `doc/member4/runs/YYYY-MM-DD-Rn.md`：目标、改动、检查、结果、遗留、下一步。记录提交前基线 hash；本次最终 hash 放下一轮或最终聊天，避免自引用。

`verification.md` 必须区分：

- 通过：实际运行的命令/操作、结果与证据。
- 失败：复现与当前影响。
- 未执行：原因与剩余步骤。
- 模拟：fixtures/Mock 环境验证，不能升级为真实 DSH 证据。

AI 过程记录只写真实发生的问题。Codex 自查就写自查，不冒充人工发现。若用户实际指出问题，保存事实，交接成员 6 汇入整组 ai-log；AGENTS 规则确需修订时提交明确建议，不默认抢改共享文件。

## 13. 最终交接清单

- [ ] 四个核心类满足成员 4 原任务卡。
- [ ] MD/JSON/HTML 一致的费用、Token、耗时及未知值语义。
- [ ] 单 HTML 无外链、离线可用，真实浏览器检查了交互和注入边界。
- [ ] 空会话、中文、长文本、异常输入与 1,000 span 已验证。
- [ ] summary/export/reset 均有清楚 schema、结果和失败行为。
- [ ] 导出限定根目录，不覆盖原文件，IO 失败不返回成功。
- [ ] reset 与统一协调器及安全策略对接，未偷偷只清空 store。
- [ ] 多会话隔离、注册回滚、可逆卸载通过。
- [ ] 没有 any、ts-ignore、test.skip、硬编码凭据或全局可变会话状态。
- [ ] 本人测试、build/check、构建产物验证分别有实际结果。
- [ ] 无其他成员文件越界，临时文件不进提交。
- [ ] 功能分支已推送、远程 hash 已核验。
- [ ] handoff 与可粘贴 PR 描述完整；组长可据此接入与审核。
- [ ] DONE 或 LOCAL_READY 状态真实；四天任务停止。

最终给用户的简短回执应包含：成果、分支链接、最终 hash、通过与未通过检查、真实宿主接入状态、需要队友接的最小事项，以及调度是否已经停止。不能只说“全部完成”。

## 14. 必须删减范围时的顺序

优先保证正确统计、脱敏、三格式导出、summary/export/reset 真实语义。先删动画、主题切换、复杂缩放、真正嵌套火焰图、多会话比较等增强，不删错误测试或改成永远返回成功。HTML 最小交互仍需保留筛选和详情。

四天内宿主依赖无法完成：交付可测试报告器与工具业务逻辑、明确接口和样例，标记 LOCAL_READY；由组长决定继续联调。不能自动把整个团队项目接过来或以个人模块进展代替整组完成。
