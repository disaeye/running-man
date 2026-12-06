# ADR-0009 · HITL 复用 plan_adjustments 与 plan_revisions

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

仓库已有单课 HITL：`plan_adjustments`（pending/applied/reverted）与版本快照 `plan_revisions`。物理设计的 `plan_drafts` 只在 Agent 库，无法在同一事务校验基线并幂等提交。

## 选项

- A 另建平行表与流程：今日横幅与 Agent 卡片会出现两个事实源。
- B Python 侧以 `plan_revisions.agent_draft_id` 唯一键作幂等回执，`plan_adjustments.agent_draft_id` 打通单课提案。

## 决定

B，已实施：迁移 `a2b3c4d5e6f7`、`application/plan/draft_commit.py`（幂等 / 基线比对 / 提交前重校验）、`draft_changes.py`（四种变更沿用生成器的保留语义）。

## 后果

正面：一个事实源；重复确认返回同一回执。负面：Agent 库草稿与 Python 回执是两份数据，靠 `draft_id` 关联。后续：Phase 2 的 `hitl-drafts.ts` 生成草稿时用 `BaselineRow.capture` 取基线。
