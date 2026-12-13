# 成员 4 验证记录

## D1：2026-12-10

验证范围：个人分支上的 Markdown/JSON 纯报告器。全部数据为确定性 fixture，无真实 DSH 会话。

| 检查 | 实际结果 |
|---|---|
| `npm run build` | 退出 0；编译出 JS 与声明文件 |
| `npm run check` | 退出 0；生产源码类型检查、11 项 Node 测试通过，0 跳过 |
| `node --import tsx --test tests/member4.markdown.test.ts` | 退出 0；8 项 Markdown 专项通过 |
| `tsc -p .member4-local/tsconfig.tests.json` | 退出 0；本地配置继承严格设置，覆盖本人源码和测试，不修改公共 tsconfig |
| 构建产物 smoke | 直接导入 dist 中两个类，渲染 normal/empty/incomplete/hostile 四组数据；验证 JSON 版本、1650 Token、合成秘密未泄露；退出 0 |
| `git diff --check` | 退出 0 |

M01/M02/M03、J01/J03、D01/D02/D03/D04 的 D1 范围已通过。J02 已核对 MD/JSON 共用摘要；第三种 HTML 格式留到 D2，不能称三格式一致性已验收。

手算 normal：费用 $0.003，input/output/cache/total 为 1500/150/200/1650；累计调用 2300 ms，观测跨度 2100 ms；LLM/Tool 累计 1400/900 ms；工具执行成功率 75%，工具拦截 1 次，阻断告警 1 次。未知值与截断明确提示；blocked 不计工具执行成功率分母。

安全验证：显式字段投影排除额外 rawArgs/rawRequest/argsHash；所有自由文本调用注入清洗器；清洗器异常固定错误并拒绝导出；Markdown 转义特殊符号。测试只证明清洗端口覆盖和合成输入行为，不证明任意秘密均可识别。JSON 是数据文件，不应未经 HTML 安全编码直接嵌入 script 标签。

自查修复：首轮测试发现 Markdown 将金额小数点编码为实体，导致 3 项可读格式断言失败；已保留数字小数点并重跑到 11/11 通过。这是 Codex 测试发现，不是用户报告。

## D2：2026-12-11

`npm run build`、`npm run check`、本地严格测试类型检查均退出 0；15 项 Node 测试通过，0 跳过。新增 4 项 HTML 测试覆盖共同数据表示、不变性、确定性、脚本闭合注入、未知/微小费用、非法值与脱敏失败。三个格式共用 prepare，HTML 嵌入数据与同一规范化表示相等，J02 的三格式范围已验证。

构建产物生成 normal/empty/incomplete/hostile/large 五份 HTML。真实 Chrome 158.0.8127.108 在 Playwright 离线上下文中通过 file URL 打开，无服务器、外链字体或 CDN。实际操作验证：

- 1280×900、390×844：页面宽度不溢出；已查看桌面整页、移动时间线和恶意文本详情截图。
- 7 条正常记录；费用 $0.003000、1650 Token、75% 成功率；1000 ms 起始的两条并行记录坐标相同，第一条宽度为 1000/2100；零耗时详情保留 0。
- 类型、状态、名称组合筛选与无结果提示；清除后恢复，KPI 不随筛选变动。
- Tab 从清除按钮进入第一条记录，Enter 打开 L1，Space 打开 T2；详情以 textContent 显示并可聚焦。
- hostile 负载未产生 img 或额外 script 节点、未触发对话框；详情保留已清洗文本，合成秘密不在页面文本内。
- 空会话、未知费用显示正确；1,000 条数据仅渲染每页 100 条，下一页为 101–200，搜索可找到第 1000 条；本机一次导航并就绪用时 31 ms，仅为模拟样例观测值。
- pageerror、dialog、外部请求监听均为空。H01–H06 对上述样本通过，不代表所有可能攻击或真实宿主数据均已覆盖。

收尾自查补充：100 条列表时，详情容器位于列表之后，仅 focus({preventScroll:true}) 会使新内容仍在屏幕下方。已在打开时将详情滚入视口，再保留键盘焦点；浏览器增加详情顶部进入 844 高视口的断言。修复后离线浏览器检查、15 项测试、build/check 与测试类型检查均再次通过。

验证脚本位于本地忽略目录 `.member4-local/browser-check.mjs`；运行 `node .member4-local/browser-check.mjs`。依赖使用本机已有 Playwright/Chrome，不修改团队 package。截图和 browser-verification.json 在本机 outputs/member4-day2，样例明确为模拟数据。首次浏览器启动缺少 Playwright bundled browser，改用已安装 Chrome；CSSOM 小数序列化使用 0.0001 百分点（远小于像素）的坐标误差断言。移动端长图截图出现工具拼接重复，改为实际视口截图核查，未将截图异常误记为产品错误。

## D3：摘要和导出业务

D3 首个增量：`npm run build`、`npm run check`、本地测试严格类型检查、`git diff --check` 均退出 0；20 项测试通过。5 项 summary 测试验证：仅读取当前会话一次、不改变冻结快照、空会话、无有效上下文不读取、跨会话快照拒绝、存储失败不泄密、并发异步读取隔离、脱敏/时钟失败不返回部分报告。以上是业务端口替身验证，未运行真实工具注册。

导出增量：build/check、测试严格类型检查及 diff --check 通过，共 27 项 Node 测试。新增 7 项导出测试验证三格式真实文件和 UTF-8 字节数、每次只读一次快照、非法路径/格式提前拒绝、撞名不覆盖、两次并发仅一次成功、缺父目录/父路径是文件、根和父目录符号链接、最终目标符号链接、合法嵌套路径、混入其他会话与清洗失败不写文件。T02/T03/T04 的本地业务范围通过，尚非真实宿主工具调用。

EACCES、ENOSPC（实际临时文件先写入 partial 再模拟失败）、link 失败通过文件端口注入验证，确认普通失败无目标文件及临时残留。未声称真实磁盘耗尽/真实无写权限。单独注入 unlink 失败，确认返回失败且真实存在完整目标及残留临时文件；这是 OS 拒绝清理时的明确限制，详见 contracts，不记为已清理成功。

## D3：reset、宿主接口与生命周期

本轮 `npm run build`、`npm run check`、`tsc -p .member4-local/tsconfig.tests.json` 全部退出 0；38 项测试通过，0 跳过。新增 11 项测试（tests/member4.lifecycle.test.ts）覆盖：

- 缺少协调器/会话、授权拒绝、授权异常、协调器异常、等待协调器完成后才报告成功；授权期间上下文变化不串会话。
- 契约替身中单会话 store/循环/去重重置、预算保留、旧 epoch 回填拒绝、重复 reset 幂等及其他会话保留。仅证明工具调用契约，不证明真实采集器已支持该行为。
- 三工具通过模拟注册器执行成功、output/schema 和可信会话来源、非法/多余参数拒绝、抛错 getter 不泄密、业务失败转换为失败异常。
- 重复注册拒绝、不同实例冲突不删除已有工具；显式卸载幂等、旧引用停用、不删除无关工具。
- 第一/第二/第三工具注册失败和 effect 安装失败回滚；注销异常仍尝试其他句柄，准确报告失败并拒绝危险重注册。
- 宿主模拟卸载期间等待授权的 reset 被取消；调用方取消不产生 reset/写入副作用；等待导出快照时卸载阻止后续写入。

实际读取已安装 DSH 0.2.1-rc.3 / Cordis 4.0.5 的工具注册、派发、内置工具与生命周期源码；版本/路径/校验值见 contracts.md。没有启动真实插件，也没有将源码核对当成真实 DSH 验收。未改动宿主或共享入口。

## D4：main 整合与正式依赖验证

2026-12-13 上海 04:04 实际触发，未声称 09:00 已运行。fetch 成功，main 仍 b98dd21；个人分支普通 merge 为 e8c3f77，无冲突。先运行合并后基线 check：45 项通过（既有成员 4 的 38 项 + main 核心 7 项）。

随后报告类型替换为共享类型别名，增加正式脱敏适配与 3 项 shared 测试。build、check、成员 4 严格测试类型检查、diff --check 退出 0；全仓 48 项通过，其中成员 4 专项 41 项，0 跳过。真实 SessionSnapshot 类型 fixture 验证累计 100000 Token 不污染保留记录 1650 Token；sk/Bearer/password 合成秘密在三格式被正式清洗，数字指标保留，argsHash/outputTokensEstimate 不导出。ProfilerTools 能消费共享 reader，但未配置协调器仍 RESET_NOT_READY。

首轮新增测试有 1 项失败：构造共享 fixture 时对象展开保留了旧 coverage，错误期待 null。修正测试为显式投影共享字段后重新运行到 48/48。此为测试样本错误，无生产回归。

直接导入 dist 中四个类，使用正式 sanitizeReportText 对 normal/empty/incomplete/hostile/large 生成 15 份 md/json/html 样例；工具 summary 成功、无协调器 reset 明确拒绝。只有 fixture 通过 tsx 加载，报告器和工具均为构建 JS。

`node .member4-local/browser-check-day4.mjs` 退出 0：Chrome 158.0.8127.108、offline、1280/390 宽度，重验 D2 的坐标、筛选、键盘、详情滚动、空态/未知、注入文本、1,000 条分页和全量搜索。外部请求/错误/弹窗均为空；大样例一次导航就绪 28 ms，仅为本机模拟观测。查看窄屏和恶意详情截图；详情显示清洗后的字面文本。输出在 outputs/member4-day4，browser-verification.json 保存结果，输入依然非真实会话。

## 2026-12-13 最终验证（主干 74a5e00）

- 将 Git 索引导出到独立空目录，`npm ci`（含 prepare 构建）与 `npm run check` 成功，57 项测试通过，失败与跳过均为 0。`node --import tsx --test tests/member4.*.test.ts` 通过 43 项。
- `tests/member4.runtime.test.ts` 通过团队 `apply`、真实采集器、TraceStore、守卫和 MockCordisContext 验证三个工具、跨会话隔离、授权重置及卸载。未在真实 DSH 客户端加载。
- `npm run check` 的类型检查仅覆盖生产源码。额外对测试执行严格类型检查时，已有 `tests/helpers/MockCordisContext.ts:28` 报 TS2394。单独运行 `npx tsc --strict --noEmit --target ES2022 --module NodeNext --skipLibCheck tests/helpers/MockCordisContext.ts` 亦复现。该文件及 `src/types.ts` 与主干无差异。建议成员 5 将 `on` 实现参数扩展为三种具体监听器和通用 Listener 的联合类型，在存储时按事件名区分处理。

状态：LOCAL_READY。见 [最终交接](handoff.md)。
