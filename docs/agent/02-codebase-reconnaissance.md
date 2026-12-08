# 02 · 现状勘察：仓库已有什么、缺什么、设计假设哪里不符

所有结论基于 `main@a603f3e`（2026-12-03）的代码阅读。路径均相对仓库根。

## 2.1 已有且应直接复用的资产

| 物理设计需要 | 仓库已有资产 | 路径 | 复用方式 |
|---|---|---|---|
| `get_athlete_snapshot`（档案、周期状态、7 天恢复度、CTL/ATL/TSB/ACWR） | 教练上下文端点：readiness、recent_load、recommendation、recovery_signals、missing_data_caveats、data_freshness | `apps/api/src/presentation/api/coach_context.py::get_coach_context` | MCP 工具直接调用该协程（`home_summary.py` 已有「路由函数被另一路由调用」的先例）；不新写查询 |
| 恢复度计算与分区阈值 | `compute_readiness`；分区表在契约 | `apps/api/src/domain/insights/readiness.py`、`contracts/v1/readiness-bands.yaml` | Agent 不得硬编码阈值；`max_intensity` 从快照读取 |
| `query_workouts`（单次训练分段、配速/心率区间） | 活动读取、分析、课程分类、区间 | `presentation/api/activities.py`、`activity_analysis.py`、`activity_read.py`、`run_classifications.py`、`insights_streams.py` | 同上，MCP 工具做有界包装（时间窗 ≤ 90 天、单次返回 ≤ N 条） |
| `query_sleep_recovery` | 健康记录范围读取 + 基线偏离 | `infrastructure/repositories/wellness.py::WellnessRepo.list_range`、`readiness.py::_readings` | 同上 |
| `get_active_plan` | 现行计划装配、日历事件、待确认调整 | `presentation/api/plan_state.py::get_active_plan`、`calendar.py::list_events`、`plan_adjustments.py::list_adjustments` | 同上 |
| 每日动态重排的「触发」 | HRV 下降 ≥10% / 长距离心率漂移 ≥8 bpm 自动生成待确认建议 | `domain/insights/load_adjustment.py::detect_adjustment`、`application/plan/adjustment_pipeline.py::maybe_detect_adjustments`（挂在 `application/computation/orchestration.py:59`） | 物理设计的「Adaptive Re-planning」在仓库里已是确定性规则 + HITL；Agent 的角色是解释、比较候选与承接确认，不是重做检测 |
| 两阶段 HITL（单课） | `plan_adjustments` 表：pending/applied/reverted；`detect/accept/keep` 端点 | `infrastructure/repositories/plan_adjustments.py`、`presentation/api/plan_adjustments.py` | Agent 的 `daily_adjust` 草稿映射到同一张表（加 `agent_draft_id`），今日页横幅与 Agent 卡片共用一个事实源 |
| 计划版本快照（`PlanRevision`） | `plan_revisions` 全量快照，`training_calendar.revision_id` 指向版本 | `infrastructure/repositories/plan_revisions.py`、`generator_service.insert_plan_revision` | 作为 Agent 提交的幂等回执（加 `agent_draft_id` 唯一键） |
| 预览式生成 | `generate_plan(..., PlanRequest(dry_run=True))` 返回完整事件与阶段预览 | `application/plan/generator_service.py` | 周期/周重排草稿的生成器；物理设计「12 周排课」无需新写排课算法 |
| 保留运动员改动的课 | 已完成 / 手动改过 / 用户删除的课不被重生成覆盖 | `generator_service._preserved_future_rows`、`plan_writes.py` 的 `ON CONFLICT` 条件 | Agent 改课必须沿用同一语义：改过的课标 `athlete_edited=true` |
| 生成的硬约束 | 高强度课不相邻、休息日数、单次时长上限、周进度 ≤2.5%（上限 1.2×基线）、恢复周 0.7× | `domain/workout/plan_generator.py`（`HARD_WORKOUTS`、`_has_hard_neighbor`、`progressed`） | 校验器与生成器共用同一组常量与规则，避免两套「生理规则」 |
| 处方证据 | 每条处方带 `source_refs`、`rationale`、`evidence` | `domain/workout/plan_evidence.py::session_science` | 与知识库 `evidence_level` 同源；回答引用 `source_refs` 时可直接对账 |
| 知识库种子 | 7 个证据源登记（DOI/URL）、FITT-VP、五档努力描述、四强度域、Haugen 间歇方案、World Athletics 课例、IAAF 记法 | `domain/run_classification/sources.py`、`theory.py` | `knowledge_chunks.doc_id` 引用 `source_key`；`evidence_level` 由源类型推导 |
| 主观体感（RPE）采集 | 活动 RPE 端点 | `presentation/api/activity_rpe.py` | Agent 采集 RPE 走 MCP `record_session_rpe`（非课表写，不需 HITL） |
| 身份与令牌 | HttpOnly Cookie `access_token`，HS256，`sub` 为运动员 UUID，`type: access/refresh` | `presentation/auth/deps.py`、`domain/auth/tokens.py`、`infrastructure/auth/settings.py`（`jwt_secret` ≥32 字节，兼作集成凭据加密密钥） | Agent 服务用同一密钥校验用户令牌；MCP 不信任 `X-User-Id`（见 §2.3） |
| 幂等事件账本 | `insert_once`（`ON CONFLICT … WHERE status='pending'`）、重领 | `infrastructure/webhooks/repo.py::WebhookEventStore`、`y1z2a3b4c5d6_webhook_reclaim.py` | Agent 的 `inbound_events` 与 Python 的 `domain_events` 外箱复制此模式 |
| 主动触达的业务价值规则 | `recovery_risk`（readiness <30）、`plan_deviation`（≥30%）、`sync_failure`、`today_reminder`；每日本人一次 | `application/notifications/rules.py`、`scanner.py` | Agent 不再平行推导「值不值得打扰」；由这些规则产出事件，Agent 只负责频控与表达 |
| 契约优先与生成 | YAML 契约 → 生成 Python/TS 注册表 → 漂移门 | `contracts/v1/*.yaml`、`scripts/generate_data_contract.py`、`check_generated_data_contract.py` | `contracts/agent/v1` 走同一流水线 |
| OpenAPI → 前端客户端 | Orval 生成 fetch 客户端 + zod 模型，运行时校验，`X-API-Version` 断言 | `apps/web/orval.config.ts`、`shared/api/generated/`、`shared/api/transport.ts` | Agent 的 JSON 端点（草稿确认、会话、记忆）走同一通道；SSE 另写轻客户端 |
| HITL 卡片的视觉先例 | 采纳 / 保持原计划 横幅，`min-h-11` 触控 | `apps/web/features/today/components/HomePendingAdjustmentBanner.tsx`、`features/goals/hooks/usePlanAdjustments.ts` | Agent 的 `hitl_request` 卡片复用同一原语与文案纪律 |
| 质量门与 CI | `make check` 默认并行、带缓存（<20s）；`make test` 集成、`make audit` 重型；CI 调用同一组 `make` 目标，测推同一镜像摘要 | `Makefile`、`.github/workflows/ci.yml` | `apps/agent` 门禁挂进三档；新增 `agent` 作业 |
| 文件尺寸门 | 扫描 `apps`、`docs`、`scripts` 的 `.md/.ts/.py/.js` | `scripts/lint_file_size.py` | `apps/agent`、`docs/agent`、`skills/*.md` 自动纳入 |
| 分层门 | presentation 层不得出现 SQL / `execute`；导入方向 presentation → application → {domain, infrastructure}、infrastructure → domain、domain → domain | `scripts/check_layer_boundaries.py`（`make lint-api`） | TS 侧用 ESLint 目录规则表达同等约束 |

## 2.2 缺失（需新建或引入）

| 需要 | 现状 | 说明 |
|---|---|---|
| TS Agent 服务 | 无 | 新建 `apps/agent`；Node 22（主机为 24.21，Pi SDK 要求 ≥22.19） |
| Pi SDK | 未安装 | 包名已变更（见 §2.3 第 1 条） |
| Python MCP SDK | `apps/api/pyproject.toml` 无 `mcp` | 官方 `mcp` 包；`FastMCP` 见 §2.3 第 6 条 |
| MCP TS Client | 无 | `@modelcontextprotocol/sdk` |
| Redis / BullMQ | 主机无 Redis；`pyproject` 无相关依赖；`docs/product-gap-analysis.md` 已记录「引入前需确认主机资源与运维方式」 | 见 `03` D1：有零新基础设施的替代路径 |
| `pgvector` | 老 1Panel 集群无 `vector`，仅 `pg_trgm`、`pgcrypto`；新 compose 集群带 pgvector（ADR-0002） | `03` D2（已采纳 E） |
| BM25 / 中文分词 | 无 `pg_search`/`zhparser` | 见 `03` D2 与 `09` §9.5 |
| 可观测后端 | 无 Langfuse / OTel | 主机 3.7 GB 内存（`apps/web/next.config.js` 注释），见 `03` D3 |
| 评测 | 无 Promptfoo / 黄金集 | 见 `08` §8.4 |
| 教练对话 UI | 无；`apps/web/shared/ai/` 是空目录 | 见 `07` |
| 端口 | 31000–31004 已用 | 31005–31009 预留给 Agent/MCP，见 `04` |
| 运行表 / 入站事件表 / 触达频控表 | 无 | 物理设计 6 张表之外补 4 张，见 `04` §4.3 |

## 2.3 物理设计假设与代码事实的差异（需回写物理设计）

| # | 物理设计写法 | 代码事实 / 仓库纪律 | 处理 |
|---|---|---|---|
| 1 | `@mariozechner/pi-agent-core`、`@mariozechner/pi-ai` | Pi 于 2026-05 迁移到 `@earendil-works` 命名空间，旧包已标记弃用；当前 1.7.0（2026-11-27） | 依赖与文档改用 `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` |
| 2 | `setModel` / `setThinkingLevel` 动态调度 | 1.7.0 的 `Agent` 无此方法；用 `agent.state.model` / `agent.state.thinkingLevel`，或在 `prepareRequest` 返回 `{ model, thinkingLevel }` 按请求切换 | 模型路由器基于 `prepareRequest` 实现 |
| 3 | MCP 调用携带 `X-User-Id` | 仓库纪律「身份由系统注入，不从模型参数读取」；仅凭可伪造的 Header 无法向数据服务证明用户身份 | 转发用户 `access_token` + 服务令牌；Python 自行解出 `sub`，`X-User-Id` 降级为日志提示（`05` §5.6） |
| 4 | Langfuse 私有化 | 自托管 Langfuse 需 PostgreSQL + ClickHouse + Redis/Valkey + Web，超出 3.7 GB 主机 | 统一 OpenTelemetry：OTel SDK 埋点、OTLP 标准上报，不含厂商 SDK；接收端是部署配置（`03` D3，已采纳） |
| 5 | Redis + BullMQ | 同 §2.2 | `pg-boss` + PG `LISTEN/NOTIFY` + PG 租约锁可零新基础设施；Redis 路径保留为接口后的实现（`03` D1） |
| 6 | 「FastMCP (Python Server)」 | 存在两个 FastMCP：官方 `mcp` SDK 的 `mcp.server.fastmcp.FastMCP`（支持 `streamable-http`、`stateless_http`、`json_response`，`streamable_http_app()` 返回 ASGI 应用）与独立的 `fastmcp` 2.x 包 | 采用官方 SDK，少一层依赖栈；`stateless_http=True` 使 api-server 多节点无需会话亲和 |
| 7 | `/api/agent/*` | `docs/api-versioning.md`：URI 路径版本是公共边界，响应必须带 `X-API-Version: 1`；`transport.ts::assertApiVersion` 强校验该头 | Agent 不暴露公网：FastAPI 以普通路由 `/api/v1/agent/*` 代理回环内的 Agent，内部契约 `contracts/agent/v1/agent-http.yaml` 独立版本化（`03` D7，已采纳） |
| 8 | `plan_drafts` 只在 Agent 库 | 逻辑架构要求提交在同一一致性边界校验草案归属/内容/前置版本并幂等；跨库无法同事务 | Agent 库存对话侧草稿；Python 以 `plan_revisions.agent_draft_id` 作幂等回执并重校验（`05` §5.3） |
| 9 | 6 张核心表 | 逻辑架构区分「会话 / 运行 / 产物」；账户删除需传播；入站事件需幂等；触达需计数 | 增 `agent_runs`、`inbound_events`、`proactive_deliveries`、`knowledge_sources`（`04` §4.3） |
| 10 | `vector(1536)` | 维度绑定具体嵌入模型；HNSW 索引按维度建 | 维度与模型名进契约与配置，表内记 `embedding_model` |
| 11 | BM25 + 中文分词 | 集群无 `pg_search`/`zhparser`；`pg_trgm` 已启用 | Phase 2：向量 + 三元组关键词；BM25 按需引入 |
| 12 | `user_preferences` 含 `race_goal`、`unavailable_days` | 这些已是数据服务事实：`goals`、`athletes.weekly_training_days/max_session_duration_min/timezone`、`PlanGenerateRequest.preferred_days_off` | Agent 只存对话风格与带作用域的临时约束；事实经 MCP 读取 |
| 13 | 面向 C 端多用户 App | `PRODUCT.md`：「主要使用者是项目作者本人」，曾写「不做聊天对话」（ADR-0008 已修订）；多用户隔离与配额未设计 | 产品定位变更须记录（ADR + `PRODUCT.md`）；先按单用户交付但 `user_id` 隔离从第一天成立 |
| 14 | 前端为移动端 App | 当前唯一客户端是 Next.js 工作台（同源 Cookie） | 先做 Web 客户端；`ui_card` 协议对 App 友好（强类型 JSON，不解析 Markdown） |
| 15 | Rerank 模型 | 主机无法本地跑；外部 API 待定 | `03` D6 |
| 16 | Promptfoo 作 CI 合并卡点 | 真实模型评测非确定、有成本；仓库门禁以确定性为准 | 剧本化替身测试阻断合并；Promptfoo 夜间跑并设阈值；红线拦截 100% 是单元测试（护栏是代码） |
| 17 | 主动触达频控独立判断 | 已有通知规则每日一次 | 以通知规则产出为事实源，Agent 只做频控与表达（`06` §6.7） |

## 2.4 约束方案形状的工程纪律

- 单文件 ≤ 250 行、函数 ≤ 30 行、圈复杂度 < 10、`ruff max-args = 8`；TS 侧需等价配置（`08`）。
- 所有时间戳 `TIMESTAMPTZ` UTC；运动员本地日由 `domain/time/`（`today_in_zone`）处理——Agent 服务同样不得用主机时区切日。
- 域层无框架依赖；运行时数据库访问用手写 SQL（SQLAlchemy 仅用于 Alembic）——Agent 的 TS 数据访问沿用「手写 SQL + 薄迁移工具」。
- 通用命名禁用（`data`、`result`、`manager`、`handler`）：物理设计里的「Session Manager / Memory Manager」是概念名，代码用领域名词（`session-hydration`、`memory-recall`）。
- 契约只增不减；未知字段消费者必须忽略。
- 不吞错：HTTP/DB 错误抛出或返回类型化错误——与 MCP 工具的五类错误码对齐。
- 文档只描述当前代码；设计文档存在先例（`docs/sport-agent-architecture.md`），实施后改写为现状。
- 未经询问不安装系统包、不建库/建角色、不起非托管服务——`03` 的每个决策门都对应一次询问。
