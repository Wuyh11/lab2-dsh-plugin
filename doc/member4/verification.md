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

## 未执行

- 真实共享类型、正式脱敏器与 DSH 宿主接入；当前 main 仍为骨架，PR #1 仅只读核对。
- HTML 报告、浏览器布局/交互/XSS/1,000 条规模验证：D2。
- 工具 summary/export/reset、文件 IO 与生命周期：D3。
- 干净检出复现、团队最新实现联调和最终交接：D4。

整体状态仍为 IN_PROGRESS，不能认定 LOCAL_READY 或 DONE。
