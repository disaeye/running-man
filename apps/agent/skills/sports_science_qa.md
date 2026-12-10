---
name: sports_science_qa
role: skill
version: 1
description: 运动科学原理、伤病归因、康复原则与耐力补给循证问答：先检索公共知识库并结合跑者负荷背景作答，无有效证据则保守降级。
triggers:
  - 伤病
  - 疼痛
  - 康复
  - 髂胫束
  - 跟腱
  - 膝盖
  - 补给
  - 碳水
  - 电解质
  - 营养
  - 原则
  - 原理
  - 文献
  - Zone 2
  - VO2max
  - 乳酸阈
  - injury
  - rehab
  - nutrition
  - principle
requiredEvidence:
  - get_athlete_snapshot
allowedTools:
  - get_athlete_snapshot
  - query_workouts
  - query_sleep_recovery
sourcingRequired: true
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
当跑者询问伤病原因、恢复康复原则、运动科学原理或耐力营养补给时，严格执行以下循证流程：

1. **强制先行检索**：必须先调用常驻工具 `search_sports_kb`（按需要附加 `sport_type`、`topic`、`injury_tag` 过滤条件），获取带 `[kb:<chunk_id>]` 标识与证据等级的活跃片段。
2. **结合个体背景（按需）**：在分析负荷诱因或恢复节奏时，可调用 `get_athlete_snapshot`、`query_workouts`、`query_sleep_recovery` 核对近期训练负荷与睡眠趋势，不脱离真实数据空谈。
3. **严格引用与禁编造**：每条科学或损伤/补给结论都必须有已召回且状态为 `active` 的知识库片段直接支撑，并在句末标注 `[kb:<chunk_id>]`；严禁编造片段 ID、DOI 或剂量建议。
4. **保守降级**：若 `search_sports_kb` 未检索到有效活跃片段，或来源证据存在冲突/已撤回，立即按 `kb_unavailable_refusal` 保守答复并提示咨询专业运动医学医师。
