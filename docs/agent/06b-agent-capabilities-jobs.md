# 06b · TS Agent 服务：L4 业务能力、Skill 协议、后台作业与存储接口

> **[Phase 1–3 代码与测试已实现]** Skill 加载与动态工具收窄、MCP 超时/重试客户端、导入式知识库混合检索与引用先验、记忆双写分权、HITL 草案对账以及 `PgJobQueue` + `scheduler.ts` 后台作业均已在代码中实现（`horizon-evaluator` 等详见 §6.7 与 [路线图](11-roadmap.md)）。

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

- **Phase 1 自洽裁剪（不依赖 Phase 2 知识库）**：Phase 1 时 `ALWAYS_ON = [load_skill]`，**不注册**尚未建表的 `search_sports_kb`；`workout_analysis.md` 的 Phase 1 规格仅做客观指标复盘，对依赖伤病文献、康复原则或补给指南的问题执行 **fail-closed 拒答**（明示“知识库检索尚未上线，无法提供文献依据建议，仅能解读本次训练客观数据，如有不适请就医”）。**Phase 2 起**才将 `search_sports_kb` 加入 `ALWAYS_ON` 与相关 Skill。
- `activateSkill` 利用 pi 的工具差异声明，契约门保证 `allowedTools ⊆ {exposed_to_model: true}`；索引文件 `skills/index.yaml` 由脚本生成并提交，漂移即失败。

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

- **必需知识引用先验与降级（输出前校验，流式不提前放行）**：
  - 当 `sourcingRequired: true`（或回答涉及伤病、训练原则、补给结论）时，运行器**不得在校验前提前向客户端流式放出未核验的正文**（期间只流式推 `tool_status` 阶段进度）。
  - 在正文与 `sources` 卡片下发前，必须同时校验：① `source_refs` 属于本轮 `search_sports_kb` 召回且 `status = 'active'`（非 `withdrawn`）的片段；② 核验机制（结构化证据绑定/独立校核）确认所引片段**确实支持具体结论**，而非仅仅“调用过检索工具”。
  - **缺证据 / 已撤回 / 冲突降级**：若无活跃支撑片段、来源已被撤回或证据存在冲突，禁止编造或越权放行处方/伤病结论，必须保守降级并明确告知“当前知识库无足够有效依据支持该结论 / 相关来源已撤回”。

### 课表草稿（Phase 2 · `hitl-drafts.ts`）

`create_plan_draft(scope: "daily_adjust" | "weekly_replan" | "macro_cycle", changes: PlanChange[], rationale: string)`：

1. 先经确定性候选物化与 MCP `validate_plan_proposal`（`05b` §1）；有 `error` 级违规 → 原样返回模型（模型据此修正），不建草稿。
2. 基线：取自本轮 `get_active_plan` 返回的受影响课 `(event_id, revision_id, status, done, athlete_edited, start_time, content_digest)` 及当前周/运动员 `plan_version`（防止并发新增或处方被单课微调/手工改写后静默覆盖）。
3. 写 `plan_drafts`（`status = 'pending'`、`payload_json` 含物化 `changes` 与 `baseline`、规范化不可变 `payload_sha256`、`expires_at = now() + 24h`，`macro_cycle` 为 72h）。
4. `diff_summary` 由确定性函数生成（「周三间歇 → 周四；周日长跑 18 km → 16 km」），不靠模型写数字。
5. 返回 `details.draft` → SSE `hitl_request`（状态 CAS 与超时对账见 `06c` §3）。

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
2. （Phase 2 起启用知识库后）涉及伤病/原则/补给 → search_sports_kb，输出前校验引用支持；Phase 1 知识库未上线时对文献依赖建议 fail-closed 拒答。
3. 若用户要求记录 RPE：仅当明确指认活动与 1–10 分值（或明确清除）才调用 record_session_rpe（附来源与幂等键），含糊疲劳须先追问澄清。
## 输出规范
- 数值只引用工具结果原值，不得换算或估算；单位沿用 contracts/v1。
- 先结论，再证据，再「未知项」；不输出内部推理。
- 图表以 ui_card:workout_review 交付，文本只解释。
```

- `agent_base.md` 是唯一核心规范、沟通风格默认值（默认 `analytical` / 结论→证据→未知项三段式）与红线原则来源，其余 Skill 不得定义人格。
- Q12 默认运行预算（均存入 `agent_runtime_config`，可在 `/console/agent?tab=models` 热调节）：轻量对话 `chat`（`max_turns=3`, `max_tool_calls=4`, `60s`, `$0.08`）；单次复盘 `workout_analysis`（`4 / 6 / 90s / $0.15`）；排课推演 `training_plan`（`6 / 10 / 120s / $0.30`）；每日总费用熔断 `daily_cost_cap_usd = 3.00`。
- `scripts/validate_skills.py`：键齐全、`name` 与文件名一致、`allowedTools` 在契约内且 `exposed_to_model`、`triggers` 非空、`budget` 在上限内、`index.yaml` 与目录一致。
- 新增「营养补给」「力量康复」「装备建议」= 新增一个 `.md`（必要时加 MCP 工具 + 契约条目），主循环零改动。

## 6.7 后台作业（`src/jobs/worker-runtime.ts` & `scheduler.ts`，`PgJobQueue`）

| 作业 | 触发 | 输入 | 产出 | 失败语义 |
|---|---|---|---|---|
| `account-purger`（**Phase 1**） | `account_deleted` 事件（同步事务内先删后 ACK） | `subject_id` | 清除全部 Agent 库数据、写 `deleted_accounts` 墓碑、取消在途运行/作业 | 先清库落墓碑再返回 200 ACK；失败由 Python 外箱重试，严禁半删放行复活 |
| `hitl-reconciler`（**Phase 2**） | 定时扫描滞留 `committing` 草稿 + `plan_*` 事实事件 | `plan_drafts` + MCP `get_draft_commit_receipt` | 对账 `applied` / `expired` 并作废受手工/微调影响的旧草稿 | 与 `pacing.ts` 物理隔离；事件 `dedupe_key` 为永久去重，终态失败须用 `retryJob` 原地重试 |
| `memory-extractor`（**Phase 2**） | `agent_end` 后投递 | 新增消息 + 现有偏好/记忆 | 无新事实则丢弃；先检墓碑再提议偏好更新；情景笔记按用户优先过期 | 命中 `deleted_accounts` 立即放弃；失败重试 3 次记 `failed` |
| `session-compactor`（**Phase 2**） | 未压缩 Token > 16K | 旧消息 | 滚动合并进 `summary_text`（带 `lock_epoch` 校验），推进 `last_compacted_msg_id` | 压缩不删原文；确认项不得覆盖；命中墓碑放弃 |
| `proactive-coach`（**Phase 3**） | 通知/提醒事件通过 `pacing.ts` 频控 | 事件 + 快照 | 主动消息（SSE 不可用时写 `agent_messages` 并经 App 拉取）；每日 ≤ 2 条 | 静默时段仅跳过主动推送，不影响可靠事实消费 |
| `macro-planner`（**Phase 3**） | `create_plan_draft(scope=macro_cycle)` | 目标 + 快照 | 多轮物化与校验后的草稿 | 预算耗尽 → `blocked`，通知用户；命中墓碑中止 |
| `event-purger`（**Phase 1**） | 定时 | — | 清理 30 天前的 `inbound_events`、已终态 `agent_runs`（保留 `deleted_accounts` 墓碑） | — |
| `eval-sampler`（**Phase 3**） | 每小时（调度，支持 `AGENT_EVAL_INTERVAL_MS`） | 未抽样完成态 `agent_runs` 元数据 | **规则型元数据筛查**（`screening_mode: deterministic_rules`：工具调用/护栏终态/耗时）入 `agent_evals`，低分标 `golden_candidate`；**非模型裁判** | 不阻断线上，真实语义需离线 Promptfoo 与人工审校 |
| `horizon-evaluator`（**Phase 3**） | 每小时（60m，支持 `AGENT_HORIZON_INTERVAL_MS`） | 时间快照 + 平面 A 新鲜度（`/internal/horizon/*`） | 单事务持运动员共享锁记录 `inbound_events` 并用 `dedupe_key` 入队 `proactive-coach`（区分未同步与真实漏练） | 单例索引原子去重；`PgJobQueue` 退避重试，漏一轮由下轮补评 |

后台作业对 MCP 的调用使用服务令牌（`05` §5.6），`memory-extractor` 不调 MCP。

## 6.8 存储接口（`src/store/`）

| 接口 | 默认实现 | D1 选 Redis 时 |
|---|---|---|
| `Queue.enqueue` / `enqueueIfNotPending` / `scheduler.ts` | `PgJobQueue`（统一返回 `EnqueueOutcome`，含 `008` 全状态 `dedupe_key` + 单例唯一索引与共享锁防复活） | `bullmq` |
| `SessionLock` | `agent_sessions` 租约列 | Redis `SET NX PX` |
| `SteeringBus` | 进程内 `EventEmitter`；多节点时 PG `LISTEN/NOTIFY` | Redis Pub/Sub |
| `VectorIndex` | `pgvector` + `pg_trgm` | 同 |
| OTel `SpanExporter` | OTLP 导出器（`OTEL_EXPORTER_OTLP_ENDPOINT`） | 任一 OTLP 接收端 |

仓库层一律手写参数化 SQL（`pg`），每个表一个文件 ≤ 250 行；迁移 `migrations/*.sql`（`001`–`008`）由 `scripts/migrate.ts` 执行，宿主机可用 `make test-agent-pg`（连接 `127.0.0.1:5433/running_man_agent_test`），CI `agent` 作业挂载 `pgvector/pgvector:pg18` 先迁移再跑并发集成测试。事件 `dedupe_key` 为全状态永久唯一索引，终态作业恢复一律使用 `retryJob`。账户删除已提前至 **Phase 1**：收到 `account_deleted` 事件 → 单事务清除该 `user_id` 全部表数据、写入 `deleted_accounts` 墓碑防复活并取消在途运行/作业后再返回 200 ACK，且 `PgJobQueue` 所有按运动员入队均获取同一用户共享锁复核墓碑（`06c` §4）。
