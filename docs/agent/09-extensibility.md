# 09 · 扩展性设计

> **[待实现·Phase 1–3]** 本文描述未来扩展点和默认方案，不代表 Agent、控制面或知识库已运行；阶段及待决项见 [路线图](11-roadmap.md)。

## 9.1 Skill 插件协议

- 一个能力 = 一个 `skills/*.md` + 契约里零或多个工具。新增「营养补给」：(1) 写 `nutrition.md`；(2) 若需新数据，在 `mcp-tools.yaml` 增工具并在 `apps/api/src/presentation/mcp/tools/` 实现；(3) `generate_agent_contract.py` + `validate_skills.py` 重新生成索引。主循环、网关、会话层零改动。
- 版本：Frontmatter `version` 整数递增，写入 `agent_runs.skill_version` 与 Span；评测结果按版本归档到 `evals/baseline.json`，可比较「同一黄金集在 v2 与 v3 的忠实度」。
- 灰度与回滚：Skill 是 Git 管理的文本，回滚 = revert；需要灰度时按 `user_id` 哈希分桶加载 `skills-next/`（Phase 3 以后，不预先实现）。
- 规范唯一：只有 `agent_base.md` 定义核心行为规范、沟通风格默认值与红线原则；`load_skill` 加载的是任务 SOP，`activateSkill` 只换工具集，不换核心规范。

## 9.2 工具注册表（`src/generated/mcp-tools.ts` + `runtime/tool-registry.ts`）

| 字段 | 用途 |
|---|---|
| `kind: read / validate / write` | 网关判定 |
| `write_class: none / plan / notify / rpe` | `plan` → 永不暴露给模型 |
| `exposed_to_model` | 决定是否进入 `agent.state.tools` |
| `data_class: public_knowledge / athlete_fact / athlete_wellness / preference` | 遥测裁剪、日志级别、保留期 |
| `budget: { max_calls_per_run }` | `beforeToolCall` 扣减 |
| `timeout_ms`、`retries_on: ["TRANSIENT"]` | `mcp-client` |
| `replay: never / safe`（pi `AgentTool.replay`） | 草稿类 `never`，只读 `safe` |
| `executionMode: parallel / sequential` | 并行读（快照 + 睡眠 + 知识）与串行写 |

本地工具（`load_skill`、`search_sports_kb`、`create_plan_draft`）与 MCP 工具共用同一注册表结构，`source: local | mcp` 区分。

## 9.3 动态模型路由（`chat` / `decision` / `embedding` 分离与回退）

- **页面热配置而非 `.env` 硬编码**：供应商连接、密钥（由 `AGENT_SECRETS_KEY` 做 AES-256-GCM 静态加密落库，与业务库 `INTEGRATION_SECRETS_KEY` / `JWT_SECRET` 隔离，见 [ADR-0010](../adr/0010-service-token-key-isolation.md)）、槽位绑定与运行预算全部存于 `agent_model_providers` / `agent_model_bindings` / `agent_runtime_config`，通过 `/console/agent?tab=models` 配置，修改或解绑后由 `PG NOTIFY` + TTL 缓存热生效。
- **能力类型区分与自由回退**：
  - `chat`（`chat_primary`、`chat_fast`）：支持 `openai`（含兼容端点）、`anthropic`、`gemini` 接口，经 `@earendil-works/pi-ai` 在 `prepareRequest` 动态注入；日常会话走 `chat_fast`（或回退主模型），加载复杂 Skill 后切 `chat_primary`。
  - `decision`（可选 `decision` 槽位）：用于护栏复核（`guardrail-reviewer`）、引用支持核验（`citation-grounding`）与记忆判定（`memory-extractor`）；可绑定专属 `decision` 提供商或兼容 `chat` 提供商，未配置或解绑时通过 `resolveDecisionRoute()` 自动回退至 `chat_fast`。
  - `embedding`（`embedding_kb`、`embedding_memory`）：支持 `openai` 兼容与 `gemini` 协议（含显式 `dimensions` 声明与测试校验）；更换供应商/模型不改业务代码，重索引后原子切换激活指针并对比评测基线。
- 每次请求的模型、思考等级、Token、缓存命中写 `llm_generation` Span；`spent_json` 在 `agent_runs` 累计，为配额与成本上限提供数据。

## 9.4 事件协议演进

- `events.yaml` 的版本兼容策略以 `docs/api-versioning.md` 为准；`ui_card.card` 当前是开放 JSON，未来新增 kind 须让前端能通用渲染未知类型。新增字段是否兼容须按实际消费者和版本边界评估。
- 破坏性变更：公网随 FastAPI 走 `/api/v2/agent/*`（`docs/api-versioning.md`），FastAPI↔Agent 的内部契约独立走 `/v2`；`X-API-Version` 由 FastAPI 统一加。
- Python → Agent 的 `domain_events` 同样只增不减；Agent 对未知 `event_type` 记 `inbound_events.status=ignored`，不报错。

## 9.5 知识库导入管线与生命周期（手动导入优先）

```text
[控制面 /console/agent?tab=knowledge 手动导入 MD/TXT/PDF] 或 [可选私有本地目录 + make kb-ingest]
  → ingest_kb 确定性入库管线
     1 解析/规范化标题树，按 H2/H3 父子切块（绝不按字数截断）；子块头部拼完整标题路径
     2 打标（evidence_level、sport_type、topic、injury_tag、license_note、content_sha256）
     3 upsert knowledge_chunks 并对改动小节计算向量写入当前激活的 knowledge_chunk_vectors
     4 同事务按 doc_id 清理被删除/重命名小节的孤立旧块（orphan cleanup）
     5 写/更新 knowledge_sources（title、url、doi、evidence_level、status）
```

- **导入策略**：Phase 2 不做自动批量爬取，先通过控制面导入 3–5 篇认可资料（仓库自有算法口径 + 手工精校 OA 摘要/个人文件），配合右侧召回调试台验证效果后再决定是否扩源；可选 `.gitignore` 私有本地目录配合 `make kb-*` CLI 保持同步，不进 Git。
- **更换嵌入模型/维度**：因文本块与向量分离存放在 `knowledge_chunk_vectors(chunk_id, profile_id, dims, embedding vector)`，切模型/切维度时后台新建 `profile_id` 影子重算全部活跃块，校验数量一致后原子切换激活配置，零停机且不丢失原分块。
- `evidence_level`：有 DOI 同行评审 = 1；协会指南与专著 = 2；科普 = 3；`status = 'withdrawn'` 后检索即刻过滤，且在**输出前引用核验**阶段触发保守降级，评测判负。
- 容量阈值：百万块以内使用 PG `pgvector + pg_trgm` 混合检索；超规模再经 `VectorIndex` 接口迁移独立向量/搜索引擎。

## 9.6 数据分级与隐私

| `data_class` | 例子 | 日志 | Span | 保留 | 删除 |
|---|---|---|---|---|---|
| `public_knowledge` | 知识片段 | 可 | 片段 ID | 永久 | — |
| `athlete_fact` | TSS、CTL、分段 | 仅 ID 与计数 | 聚合值可 | 随账户 | 账户删除级联 |
| `athlete_wellness` | 睡眠、HRV、RPE | 否 | 仅因子名 | 随账户 | 级联 |
| `preference` | 偏好、情景记忆 | 否 | 条数 | 随账户 | 级联；用户可删 |

- 对话正文可能含健康描述：不落日志、不落 Span；`agent_messages` 保留期默认 180 天（`event-purger`），用户可在 `/me?section=memory` 删除单条记忆与会话。
- **账户删除（提前至 Phase 1）**：`account_deleted` 事件 → `jobs/account-purger` 单事务清除 Agent 库全量个人数据、写入 `deleted_accounts` 墓碑防复活、取消在途运行与后台作业后才回复 200 ACK（`06c` §4）。
- **外部服务与备份保留边界**：① 已发送给外部对话/嵌入供应商的请求不随本地删除自动撤回，受所选供应商的零留存（ZDR）与数据条款约束；② 数据库物理备份/WAL 与不含正文的 OTel 遥测受轮转 TTL 约束，不随线上事务即时抹除，由所有者确认保留周期（[Q23](12-open-questions.md)）。
- 模型供应商与嵌入供应商的数据条款是前提（D6）；若未来要求完全不出域，`model-router` 的供应商注册点与 `VectorIndex` 的嵌入实现是两个替换点。

## 9.7 可观测导出器演进

埋点只用 OTel API，导出器固定为 OTLP；接收端（Collector、Jaeger/Tempo、Langfuse 的 OTLP 端点、云厂商）是部署配置。Span 名称与属性在 `contracts/agent/v1/telemetry.yaml` 登记，换接收端不改埋点。

## 9.8 多节点与基础设施演进

- `SessionLock`、`SteeringBus`、`Queue` 三个接口后的实现按 D1 替换；多节点第一需求是 Steering 跨节点，届时先切 `LISTEN/NOTIFY`，再视延迟切 Redis。
- 队列升级到 Temporal 时只有 `Queue` 的两个方法需重写；作业逻辑（`jobs/*`）保持幂等与无状态。
- MCP 服务器 `stateless_http`，api-server 横向扩展无亲和；`commit_plan_draft` 的并发正确性由 PG 唯一键保证，不依赖节点数。

## 9.9 记忆巩固

- 使用超过半年后启用 `memory-consolidator` 作业：对同 `category` 的重复情景记忆做合并（快模型），保留最早与最新出处；召回排序叠加时间衰减 `score × exp(-age_days / 180)`。
- 偏好与情景分离不变：巩固只作用于 `user_memories`，不自动改 `user_preferences`。
