# 06b · TS Agent 服务：L4 业务能力、Skill 协议、后台作业与存储接口

> **[待实现·Phase 1–3]** Skill、MCP 客户端、知识检索、记忆、Agent 草稿与作业均为设计；交付顺序见 [路线图](11-roadmap.md)。

## 6.5 能力层（`src/capabilities/`）

### Skill 加载器（`skill-loader.ts`）

启动只读 Frontmatter 生成索引；`load_skill` 工具加载正文并收窄工具集：

```ts
export interface SkillMeta {
  name: string; version: number; description: string; triggers: string[];
  requiredEvidence: EvidenceKey[]; allowedTools: McpToolName[];
  sourcingRequired: boolean; exitPaths: string[]; budget: RunBudget;
}
export async function loadSkillIndex(dir: string): Promise<SkillMeta[]>
export function skillIndexSection(skills: SkillMeta[]): string            // → system message sections.skills
export const loadSkillTool: AgentTool                                    // execute → 正文 + allowedTools
export function activateSkill(agent: Agent, meta: SkillMeta): void       // agent.state.tools = ALWAYS_ON ∪ meta.allowedTools
```

- `ALWAYS_ON = [load_skill, search_sports_kb]`。`activateSkill` 利用 pi 的工具差异声明（变更工具集时自动向模型发 system 提示），不手写提示。
- 契约门保证 `allowedTools ⊆ {exposed_to_model: true}`；索引文件 `skills/index.yaml` 由脚本生成并提交，漂移即失败。

### MCP 客户端（`mcp-client.ts`）

```ts
export async function callMcp<T extends McpToolName>(name: T, args: McpArgs<T>, auth: CallAuth, signal?: AbortSignal): Promise<McpResult<T>>
// 每次调用新建 StreamableHTTPClientTransport({ requestInit: { headers } })：服务端 stateless_http，无会话亲和
// headers: Authorization: Bearer <用户 access_token>（交互）| 服务令牌；X-Agent-Service: <服务令牌>
```

- 入参与出参用生成 zod 校验；错误结果解析 JSON 信封 → 五类 `McpError{code, message, retryable}`。
- 重试只对 `TRANSIENT`，指数退避 ≤ 3 次；`MISSING` 直接把「未记录」交还模型，不得让模型用 0 填补。
- 超时：只读工具 8 s，`validate_plan_proposal` 15 s，`commit_plan_draft` 20 s。

### 知识检索（`rag-search.ts`，物理设计 §4.6）

`search_sports_kb(query, sport_type?, injury_tag?, topic?, top_k?)`：

1. 查询改写：由当前绑定的 `chat_fast` 模型把口语改写为检索词（如「膝盖外侧疼」→「髂胫束综合征 跑步 外侧膝痛」），同时产出元数据过滤。
2. 向量召回：`knowledge_chunks` 关联当前激活的 `knowledge_chunk_vectors`（由控制面绑定的 `embedding_kb` 配置生成，仅支持 `openai` 兼容 / `gemini` 嵌入协议），按 HNSW `vector_cosine_ops` 检索，`WHERE status = 'active' AND sport_type = ANY($) AND (injury_tag = $ OR injury_tag = 'none') AND evidence_level <= $`。
3. 关键词召回：`pg_trgm` 相似度（`content`、`section_path`），命中 `Zone 2`、`VO2max`、`RPE` 这类术语。
4. 融合：`score = 0.7 × cosine + 0.3 × trgm`，取 Top 20 → `chat_fast` 相关性打分 → Top 3–5。
5. 返回：`content` 为「标题路径 + 父段落 + `source_refs` + `evidence_level`」；`details.uiCard{kind: "sources"}` 供 App 展示出处。**Phase 2 语料先通过管理页手动导入（不自动批量爬取），在召回调试台验证效果后再扩展源清单。**

- `skills/*.md` 的 `sourcingRequired: true` 时，运行器在 `finishTurn` 检查本轮是否调用过 `search_sports_kb`；未调用且回答涉及伤病/原则/补给词表 → 注入提醒再跑一轮（最多一次）。

### 课表草稿（`hitl-drafts.ts`）

`create_plan_draft(scope: "daily_adjust" | "weekly_replan" | "macro_cycle", changes: PlanChange[], rationale: string)`：

1. 调 MCP `validate_plan_proposal`；有 `error` 级违规 → 原样返回模型（模型据此修正），不建草稿。
2. 基线：取自本轮 `get_active_plan` 返回的受影响课 `(event_id, revision_id, status, done, athlete_edited, start_time, content_digest)`（`content_digest` 防止处方被单课微调或手工改写后静默覆盖）。
3. 写 `plan_drafts`（`payload_json` 含 `changes` 与 `baseline`，`payload_sha256`，`expires_at = now() + 24h`，`macro_cycle` 为 72h）。
4. `diff_summary` 由确定性函数生成（「周三间歇 → 周四；周日长跑 18 km → 16 km」），不靠模型写数字。
5. 返回 `details.draft` → SSE `hitl_request`。

`macro_cycle` 不在在线循环里生成：Agent 只登记意图，`macro-planner` 作业调用 MCP `validate_plan_proposal` 多轮迭代后写入草稿，并通过 `proactive-coach` 推送 `hitl_request`。

## 6.6 Skill 文件格式（`apps/agent/skills/*.md`）

```markdown
---
name: workout_analysis
version: 3
description: 单次训练复盘与中期趋势归因；不改课表
triggers: [复盘, 这节课怎么样, 为什么后段掉速, 心率漂移, 区间达成]
requiredEvidence: [workout, wellness]
allowedTools: [get_athlete_snapshot, query_workouts, query_sleep_recovery, search_sports_kb]
sourcingRequired: true
exitPaths: [insufficient_data, redline, stale_facts, budget]
budget: { max_turns: 4, max_tool_calls: 6, max_seconds: 90, max_cost_usd: 0.15 }
---
## 适用场景
…
## 必须先做的事
1. 用 query_workouts 取分段与区间；缺分段 → exitPaths: insufficient_data，说明缺什么。
2. 涉及伤病/原则/补给 → search_sports_kb，优先 evidence_level=1。
## 输出规范
- 数值只引用工具结果原值，不得换算或估算；单位沿用 contracts/v1。
- 先结论，再证据，再「未知项」；不输出内部推理。
- 图表以 ui_card:workout_review 交付，文本只解释。
```

- `agent_base.md` 是唯一核心规范、沟通风格默认值（默认 `analytical` / 结论→证据→未知项三段式）与红线原则来源，其余 Skill 不得定义人格。
- Q12 默认运行预算（均存入 `agent_runtime_config`，可在 `/console/agent?tab=models` 热调节）：轻量对话 `chat`（`max_turns=3`, `max_tool_calls=4`, `60s`, `$0.08`）；单次复盘 `workout_analysis`（`4 / 6 / 90s / $0.15`）；排课推演 `training_plan`（`6 / 10 / 120s / $0.30`）；每日总费用熔断 `daily_cost_cap_usd = 3.00`。
- `scripts/validate_skills.py`：键齐全、`name` 与文件名一致、`allowedTools` 在契约内且 `exposed_to_model`、`triggers` 非空、`budget` 在上限内、`index.yaml` 与目录一致。
- 新增「营养补给」「力量康复」「装备建议」= 新增一个 `.md`（必要时加 MCP 工具 + 契约条目），主循环零改动。

## 6.7 后台作业（`src/jobs/`，pg-boss）

| 作业 | 触发 | 输入 | 产出 | 失败语义 |
|---|---|---|---|---|
| `memory-extractor` | `agent_end` 后投递 | 新增消息 + 现有偏好/记忆 | 无新事实则丢弃；状态变化先提出更新，经用户明确确认后更新长期档案；情景笔记可按用户优先规则过期，临时约束带有效范围 | 不影响在线；失败重试 3 次后记 `agent_runs.status=failed` |
| `session-compactor` | 未压缩 Token > 16K | 旧消息 | 滚动合并进 `summary_text`，推进 `last_compacted_msg_id` | 压缩不删原文；确认项（HITL 决定、已确认偏好）不得被摘要覆盖 |
| `proactive-coach` | 入站事件通过频控 | 事件 + 快照 | 主动消息（SSE 不可用时写 `agent_messages` 并经 App 拉取）；每日 ≤ 2 条 | 静默时段直接完成 |
| `macro-planner` | `create_plan_draft(scope=macro_cycle)` | 目标 + 快照 | 多轮校验后的草稿 | 预算耗尽 → `blocked`，通知用户 |
| `event-purger` | 定时 | — | 清理 30 天前的 `inbound_events`、已终态 `agent_runs` | — |
| `eval-sampler` | 每夜 | 抽样 5–10% 会话 | 裁判模型打分 → `agent_evals`；低分入 `evals/golden/candidates/` | 不阻断线上 |
| `horizon-evaluator` | 每小时（按运动员时区对齐计划日结束、晨间评估窗口、赛前节点） | 时间快照 + 平面 A 的课表与健康数据新鲜度 | CIM 第 4 类「时间推进」入站信号：计划日结束仍无完成记录、赛前 N 天节点到达；先区分「设备未同步」与「真实漏练」再交 Policy | 不影响在线；pg-boss 重试，漏掉一轮由下一轮补评 |

后台作业对 MCP 的调用使用服务令牌（`05` §5.6），`memory-extractor` 不调 MCP。

## 6.8 存储接口（`src/store/`）

| 接口 | 默认实现 | D1 选 Redis 时 |
|---|---|---|
| `Queue.enqueue(name, data, opts)` / `Queue.schedule(name, cron, data)` | `pg-boss` | `bullmq` |
| `SessionLock` | `agent_sessions` 租约列 | Redis `SET NX PX` |
| `SteeringBus` | 进程内 `EventEmitter`；多节点时 PG `LISTEN/NOTIFY` | Redis Pub/Sub |
| `VectorIndex` | `pgvector` + `pg_trgm` | 同 |
| OTel `SpanExporter` | OTLP 导出器（`OTEL_EXPORTER_OTLP_ENDPOINT`） | 任一 OTLP 接收端 |

仓库层一律手写参数化 SQL（`pg`），每个表一个文件 ≤ 250 行；迁移 `migrations/*.sql` 由 `node-pg-migrate` 执行，CI 对 Agent 测试库先迁移再测试（与 Alembic 同流程）。账户删除：收到 `account_deleted` 事件 → 单事务删除该 `user_id` 的会话、消息、偏好、记忆、草稿、运行、触达、Span。
