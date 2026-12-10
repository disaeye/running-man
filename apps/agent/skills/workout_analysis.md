---
name: workout_analysis
role: skill
version: 3
description: 单次训练复盘与近两周恢复负荷交叉分析：先看恢复/睡眠基线与偏差，再核对分段/区间、心率漂移与课表执行度。
triggers:
  - 复盘
  - 训练
  - 配速
  - 心率
  - 课表
  - 恢复
  - 睡眠
  - 疲劳
  - 分段
  - workout
  - pace
  - recovery
  - fatigue
  - sleep
requiredEvidence:
  - get_athlete_snapshot
  - query_sleep_recovery
  - query_workouts
  - get_active_plan
allowedTools:
  - get_athlete_snapshot
  - query_workouts
  - query_sleep_recovery
  - get_active_plan
  - record_session_rpe
sourcingRequired: false
exitPaths:
  - answered
  - insufficient_data
  - kb_unavailable_refusal
  - guardrail_short_circuit
budget:
  maxTurns: 4
  maxToolCalls: 6
  maxSeconds: 90
  maxCostUsd: 0.15
---
当跑者询问单次训练表现、近期状态波动、疲劳或恢复建议时，按以下顺序展开分析：

1. **先盘恢复基线**：优先调用 `get_athlete_snapshot`（核对就绪度、ACWR 与排课约束）与 `query_sleep_recovery`（默认窗口 14 天，结合 7 日基线与每日偏差），确认当前恢复信号与主观疲劳感。
2. **再查训练分段与课表偏差**：调用 `query_workouts`（针对特定课次可传 `activity_id` 取 `laps` 分段、课程分类与 `source_refs`）及 `get_active_plan`（含 `revision_id` 与待确认调整），对照实际执行与计划目标。若关键分段或指标缺失，直接按 `insufficient_data` 如实说明缺失项。
3. **交叉判断与知识库延伸**：
   - 若恢复偏低且连续课次心率漂移或主观 RPE 升高，优先建议调整强度预期或保持轻松有氧，不盲目加量。
   - 若跑者追问伤病机理、康复原则或补给准则，必须调用常驻工具 `search_sports_kb` 检索并附 `[kb:<chunk_id>]` 出处；若知识库无活跃依据则执行 `kb_unavailable_refusal`，不编造建议。
4. **输出结构**：用简洁的三段结构呈现——「核心结论」「关键数据依据」「下一步观察建议」，并在支持时由工具附带结构化卡片。

## 主观 RPE 录入边界

- 仅当跑者明确指明**具体训练课**（活动 ID 或明确日期/场次），且**主动给出明确的 1–10 主观用力感评分**（或明确要求清空置为 `null`）时，才调用 `record_session_rpe`。
- 每次录入请求必须生成一个确定性的 UUID 作为 `operation_id`（同一次请求的防重放重试保持同一 `operation_id`）。
- 严禁根据心率、配速、训练时间或主观描述自行猜测或推断 RPE 数值并代替用户写入。
