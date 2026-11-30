# AGENTS.md

- **修改 UI/样式前必读 `DESIGN.md`**，按其 Token、数值、类名、动效与手势规则执行；完成后按第 7 节自检。
- **版本与数据冻结红线**：禁止修改 `package.json`、`version.json`、`build.gradle`、`public/data/brawl_meta.json`。
- 用户可见文案不展示算法、网络链路与技术参数；只回答数据日期、能否更新、去哪里下载/反馈。
- **强制引用**：凡新增或修改 `src/components/`、`src/index.css`，或涉及任何界面样式与交互的任务，执行前必须先读取 `DESIGN.md`，并严格复用其中 §5 组件映射表登记的组件与类名、§3 的 `--m3-*` 令牌；不得自造同类控件。
