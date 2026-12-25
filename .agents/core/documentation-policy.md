# 文档归属规则

更新时间：2026-12-25

本项目把文档分为三类职责：

- `.agents/`：长期有效、面向 AI 与开发者的执行规则、架构边界、验证规范与 Git 规范。
- `docs/`：**产品规划与迁移文档**（如 `docs/roadmap.md`、`docs/migration_plan.md`，已在 `README.md` 中直接引用），**不是**单纯的临时垃圾桶；新增阶段性草稿放 `docs/temporary/`，已吸收的历史材料归档至 `docs/archive/`。
- `README.md`、`README.zh-CN.md`、`CHANGELOG.md`：面向插件用户的中英文说明与变更记录。

## 目录边界

### `.agents/`

- `core/`：`project-overview.md`、`decision-gates.md`、`documentation-policy.md`（本文件）、`verification.md`。
- `standards/`：`git-contribution-hygiene.md`。
- 以“执行时需要知道什么”为中心，结论优先，不堆积对话过程记录。
- 新规则建议与沉淀统一按 `.agents/core/decision-gates.md` 执行。

### `docs/`

- 保留并维护现有正式规划文件：`docs/roadmap.md`（开发路线图与进度）、`docs/migration_plan.md`（历史迁移计划）。
- 未收口的临时排障草稿或一次性方案放 `docs/temporary/`；任务结束后吸收稳定结论到 `.agents/`，原始材料归入 `docs/archive/`。
- `.agents/` 不把 `docs/temporary/` 或 `docs/archive/` 当作默认执行依据。

## 写作默认动作

1. 长期执行规则和架构约束直接写 `.agents/`。
2. 对外功能、安装、模型清单变更同步更新 `README.md` 与 `README.zh-CN.md`。
3. 阶段性计划或进度项按现有习惯更新 `docs/roadmap.md` 或放 `docs/temporary/`。
