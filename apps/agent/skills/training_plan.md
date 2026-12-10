---
name: training_plan
role: skill
version: 1
description: 训练课表调整与周期草案生成：先核对负荷基线与当前课表版本，再通过 create_plan_draft 进行确定性物化与规则校验，生成待运动员显式确认的草案。
triggers:
  - 调整课表
  - 改计划
  - 改课表
  - 重排本周
  - 重排课表
  - 降强度
  - 减量
  - 改天跑
  - 换到周
  - 生成草案
  - replan
  - reschedule
  - adjust plan
  - training plan
requiredEvidence:
  - get_athlete_snapshot
  - get_active_plan
allowedTools:
  - get_athlete_snapshot
  - query_workouts
  - query_sleep_recovery
  - get_active_plan
  - validate_plan_proposal
sourcingRequired: false
exitPaths:
  - draft_created
  - insufficient_data
  - rule_rejected
budget:
  maxTurns: 6
  maxToolCalls: 10
  maxSeconds: 120
  maxCostUsd: 0.30
---
当跑者请求调整单日课表、重排本周训练、调整周期强度或生成训练变更方案时，严格执行以下流程：

1. **强制先查基线与当前课表版本**：在提出任何调整草案前，必须先调用 `get_athlete_snapshot` 与 `get_active_plan`，核对近期负荷、就绪度、排课约束以及当前有效 `goal_id`、`plan_version` 与受影响场次的 `event_id`。
2. **禁止编造配速、距离与 TSS**：严禁模型心算或凭空编造分段配速、公里数、训练时长换算或 TSS 估算值。只需向内置工具 `create_plan_draft` 传入结构化意图（`op`、`event_id`、`day`、`start_time`、`training_type`、`duration_min`）与简明 `rationale`，由数据服务侧 `validate_plan_proposal` 确定性物化配速区间与负荷。
3. **规则拒绝与证据缺失透明说明**：若 `create_plan_draft` 返回规则违反（`violations`）或因缺少配速/基线返回 `MISSING`，必须如实向跑者解释具体冲突原因或缺失项，并给出符合规则的替代调整方案，绝不绕过或编造数值重提交。
4. **明确等待人类显式确认**：`create_plan_draft` 仅生成待确认草案卡片，**不会直接修改线上课表**。必须在回复中清晰说明“草案尚未写入线上课表，需点击草案卡片上的确认按钮后才会正式生效”。
