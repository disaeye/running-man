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

## 补记（2026-12-09）· 调整状态、快照边界与待修补缺陷

> **状态说明**：保留上述历史决定，但现行 Phase 0 代码存在以下**待修补与验收项**（详见 [ADR-0011](0011-plan-concurrency-and-hitl-reconciliation.md) 与 [05b 并发与 HITL 规范](../agent/05b-plan-concurrency-and-hitl.md)）：

1. **区分 `applied` 与 `cancelled`**：旧实现错误地把同课的未决调整全部标为 `applied`；本次修复用既有 `cancelled` 关闭被草案替代的建议，不新增枚举。未来若支持在草案中采纳具体调整，须显式绑定 `adjustment_id` 并校验物化处方。
2. **跨库 CAS 与权威回执对账**：Agent 库 `plan_drafts` 与 Python 库 `plan_revisions` 无分布式两阶段提交，必须通过不可变内容哈希 `payload_sha256`、Agent 侧 `committing` 中间态 CAS、审批与过期胜者判定及超时后权威回执查询与对账，保证 `rejected` / `expired` 与已应用永不矛盾。
3. **`plan_revisions` 非完整恢复快照**：本次新增受影响行的变更前数据及可重放回执（含警告和校验说明）。历史行不补造回执；变更前行仅供核对，并不提供自动回滚整份课表。
