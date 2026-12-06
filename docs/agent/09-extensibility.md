# 09 · 扩展性设计

## 9.1 Skill 插件协议

- 一个能力 = 一个 `skills/*.md` + 契约里零或多个工具。新增「营养补给」：(1) 写 `nutrition.md`；(2) 若需新数据，在 `mcp-tools.yaml` 增工具并在 `apps/api/src/presentation/mcp/tools/` 实现；(3) `generate_agent_contract.py` + `validate_skills.py` 重新生成索引。主循环、网关、会话层零改动。
- 版本：Frontmatter `version` 整数递增，写入 `agent_runs.skill_version` 与 Span；评测结果按版本归档到 `evals/baseline.json`，可比较「同一黄金集在 v2 与 v3 的忠实度」。
- 灰度与回滚：Skill 是 Git 管理的文本，回滚 = revert；需要灰度时按 `user_id` 哈希分桶加载 `skills-next/`（Phase 3 以后，不预先实现）。
- 人设唯一：只有 `coach_base.md` 定义人格与红线原则；`load_skill` 加载的是任务 SOP，`activateSkill` 只换工具集，不换人设。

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

## 9.3 模型路由

- 路由表由环境变量给出（快/强/嵌入/裁判），`model-router.ts` 只含策略：`chat → fast/low`、`analysis → strong/medium`、`planning → strong/high`、`guardrail_review → fast/off`、`memory_extract → fast/low`、`compaction → fast/low`、`rerank → fast/off`。
- 供应商通过 `@earendil-works/pi-ai` 注册表接入；更换供应商不改业务代码，只改配置与评测基线。
- 每次请求的模型、思考等级、Token、缓存命中写 `llm_generation` Span；`spent_json` 在 `agent_runs` 累计，为配额与成本上限提供数据。

## 9.4 事件协议演进

- `events.yaml` 只增不减：新事件、新字段兼容；`ui_card.kind` 是开放联合，前端必须有默认渲染。
- 破坏性变更：公网随 FastAPI 走 `/api/v2/agent/*`（`docs/api-versioning.md`），FastAPI↔Agent 的内部契约独立走 `/v2`；`X-API-Version` 由 FastAPI 统一加。
- Python → Agent 的 `domain_events` 同样只增不减；Agent 对未知 `event_type` 记 `inbound_events.status=ignored`，不报错。

## 9.5 知识库入库管线与生命周期

```text
knowledge/<source_key>/*..md（Frontmatter: source_key, evidence_level, sport_type, topic, injury_tag, version, license_note）
  → ingest_kb.ts
     1 解析标题树，按 H2/H3 父子切块（绝不按字数截断）；子块头部拼完整标题路径
     2 打标（Frontmatter 字段进列）
     3 嵌入子块（模型/维度来自 knowledge.yaml）
     4 upsert knowledge_chunks ON CONFLICT (doc_id, section_path, version)
     5 写 knowledge_sources（title、url、doi、evidence_level、status）
  → 门禁：ingest 输出「源 → 块数」清单并与 evals/golden 的期望 chunk 对账
```

- `evidence_level` 推导：有 DOI 的同行评审文献 = 1；协会指南与专家著作（World Athletics、IAAF 记法、Daniels）= 2；科普 = 3。种子即 `domain/run_classification/sources.py::SOURCE_DETAILS` 的 7 个源。
- 版权：只存结构化摘要与短引文 + 出处，不存付费全文；`license_note` 记录依据。
- 撤回：`knowledge_chunks.status = 'withdrawn'` + `withdrawn_reason`，检索过滤；引用已撤回片段的回答在评测中判负。
- 容量阈值：向量 + 三元组在百万块以内；超过或需要社区内容搜索时按物理设计迁移 Elasticsearch/Qdrant，`VectorIndex` 接口不变。

## 9.6 数据分级与隐私

| `data_class` | 例子 | 日志 | Span | 保留 | 删除 |
|---|---|---|---|---|---|
| `public_knowledge` | 知识片段 | 可 | 片段 ID | 永久 | — |
| `athlete_fact` | TSS、CTL、分段 | 仅 ID 与计数 | 聚合值可 | 随账户 | 账户删除级联 |
| `athlete_wellness` | 睡眠、HRV、RPE | 否 | 仅因子名 | 随账户 | 级联 |
| `preference` | 偏好、情景记忆 | 否 | 条数 | 随账户 | 级联；用户可删 |

- 对话正文可能含健康描述：不落日志、不落 Span；`agent_messages` 保留期默认 180 天（`event-purger`），用户可在 `/me?section=memory` 删除单条记忆与会话。
- 账户删除：`account_deleted` 事件 → `jobs/account-purger` 单事务清除（`06b` §6.8）。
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
