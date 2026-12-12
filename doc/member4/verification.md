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

## 未执行

D3 首个增量：`npm run build`、`npm run check`、本地测试严格类型检查、`git diff --check` 均退出 0；20 项测试通过。5 项 summary 测试验证：仅读取当前会话一次、不改变冻结快照、空会话、无有效上下文不读取、跨会话快照拒绝、存储失败不泄密、并发异步读取隔离、脱敏/时钟失败不返回部分报告。以上是业务端口替身验证，未运行真实工具注册。

- 真实共享类型、正式脱敏器与 DSH 宿主接入；D2 main 已合入共享实现并只读核对，未整合到个人分支，故本分支 check 不涵盖最新 main 的核心测试。
- summary 的真实宿主注册，export/reset、文件 IO 与生命周期：D3 后续。
- 干净检出复现、团队最新实现联调和最终交接：D4。

整体状态仍为 IN_PROGRESS，不能认定 LOCAL_READY 或 DONE。
