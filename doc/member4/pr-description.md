新增 Markdown 摘要、版本化 JSON Trace 和离线交互式 HTML 火焰图，统一使用团队快照类型、字段白名单和正式脱敏器。提供 `profiler_summary`、`profiler_export`、`profiler_reset`，支持限定目录导出、授权重置、在途工具保护及卸载。

- 干净目录 `npm ci`、构建和 `npm run check` 通过，57 项测试通过，含 43 项成员 4 专项。团队 `apply`、采集器、存储、守卫与 MockCordisContext 已联调。
- Chrome 离线验证覆盖 1280/390 宽度、空态、异常文本、键盘、筛选及 1000 条记录；无外部请求、脚本错误或弹窗。
- 默认入口接线由成员 1 完成，需提供可信导出目录和重置授权。真实 DSH 客户端尚未验收。额外严格检查测试代码时，共享 `tests/helpers/MockCordisContext.ts:28` 存在可独立复现的 TS2394；仓库标准检查通过。
- 接入示例和验证记录见 `doc/member4/handoff.md`、`doc/member4/verification.md`。
