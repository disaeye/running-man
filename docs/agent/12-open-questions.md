# 12 · 实施前需要项目所有者回答的问题

按「阻塞程度」排序。2026-12-03：Q1、Q3、Q5、Q7、Q8、Q9 已决（`docs/adr/`）；Q2 已核实、待选择；Q4、Q6 待答。

## 阻塞 Phase 0

| # | 问题 | 影响 | 默认建议 |
|---|---|---|---|
| Q1 | D1 队列/锁/总线：接受 `pg-boss` + PG 租约锁 + `LISTEN/NOTIFY` 替代 Redis + BullMQ 吗？ | 仓库依赖、unit、运维 | 接受（`03` D1-B） |
| Q2 | D2 向量库：已决——新建 compose 集群（pgvector）承载全部服务的库，老容器不动 | 切换约一分钟停机 | 已采纳（`03` D2-E，`adr/0002`） |
| Q3 | D3 可观测：已决——不自托管 Langfuse，统一 OpenTelemetry 经 OTLP 上报；接收端是部署配置 | 主机内存与运维 | 已决（`03` D3，`adr/0003`） |
| Q4 | D6 模型供应商：对话/嵌入用哪家？是否接受对话内容（可能含健康描述）发送给该供应商？API Key 由谁生成、存于何处？ | 配置、数据政策、成本 | 至少两家（快/强）；嵌入若要求不出域则需本地小模型 |
| Q5 | D8 产品定位：确认「先服务现有单用户工作台，`user_id` 隔离与配额接口先行」，并批准修订 `PRODUCT.md` 的「不做聊天对话」？ | 产品文档、范围 | 已批准，`PRODUCT.md` 已修订（`adr/0008`） |
| Q6 | 嵌入维度与模型（决定 `vector(n)` 与 HNSW 索引）：1536（常见外部 API）还是 1024/3072 或本地模型？ | 表结构、索引 | 与 Q4 一并决定 |

## 阻塞 Phase 1

| # | 问题 | 影响 | 默认建议 |
|---|---|---|---|
| Q7 | D4 MCP 进程形态：独立进程（31007）还是挂载到 FastAPI？ | unit、端口 | 独立进程 |
| Q8 | D7 路由暴露：已决——Agent 不暴露公网，FastAPI 以 `/api/v1/agent/*` 代理回环内的 Agent，SSE 透传 | `presentation/agent/proxy.py`、`contracts/agent/v1/agent-http.yaml` | 已决（`03` D7，`adr/0007`） |
| Q9 | D5 身份透传：确认不信任 `X-User-Id`，改为转发用户令牌 + 服务令牌（新密钥 `AGENT_SERVICE_SECRET`）？ | Python/TS 鉴权代码 | 已采纳并实施（`adr/0005`） |
| Q10 | 教练人设文案（`coach_base.md`）与沟通风格三档（encouraging / strict / analytical）的中文定稿由谁写、谁审？ | Skill 内容 | 项目所有者起草，教练/运动专业者审 |
| Q11 | 黄金测试集（50–100 条）由「运动教练审核」——审核人是谁、以什么流程记录审核？ | 评测可信度 | 先由所有者 + 真实账户跑出的案例起步 |
| Q12 | 每次运行与每日成本上限（`budget.max_cost_usd`、日配额）的数值？ | `agent_runs`、配额 | Phase 1 先设保守值，按 Span 数据调整 |

## 阻塞 Phase 2

| # | 问题 | 影响 | 默认建议 |
|---|---|---|---|
| Q13 | 知识库首批sources：除 `SOURCE_DETAILS` 的 7 个源外，是否收录 ACSM/NSCA 其他指南？如何处理版权（只存摘要 + 短引文 + 出处是否可接受）？ | `knowledge/` 内容 | 只存摘要与短引文 |
| Q14 | Rerank：接受「向量 + 三元组融合 + 快模型 Top-5 过滤」作为 Phase 2 方案，不购买 reranker？ | 检索质量、成本 | 接受，按评测决定 |
| Q15 | 主动触达：每日上限 2 条、静默时段按运动员时区的默认区间（如 22:00–07:00）？与现有通知（`recovery_risk`、`plan_deviation`）的关系是否为「通知是事实源，教练是表达层」？ | `pacing.yaml` | 确认默认 |
| Q16 | 会话与消息保留期（默认 180 天）与用户可删除粒度（单条记忆 / 整个会话）？ | `event-purger`、`/me` UI | 180 天；两者皆可删 |

## 其他需要确认的事实

| # | 事项 | 如何核实 |
|---|---|---|
| F1 | 当前 Node 24.21 可运行 Pi SDK（要求 ≥22.19）；生产 unit 用哪个 Node 路径？ | `ls ~/.nvm/versions/node/` |
| F2 | `apps/web/shared/ai/` 空目录的意图：删除还是保留？ | 问所有者 |
| F3 | `packages/shared` 空壳是否保留？本方案不依赖它 | 问所有者 |
| F4 | 已核实：RPE 走 `set_reported_rpe`（1–10）；健康写入挂点为 `sync_wellness` 与 `repositories/wellness.py`——实施时确认两处写入的事务边界，以便外箱行同连接提交 | 阅读 `wellness_sync.py`、`repositories/wellness.py` |
| F5 | `athlete_edited` 作为「软锁」语义是否足以支撑「周五间歇锁定」这类用户要求，还是需要在 `training_calendar` 增加 `locked` 列 | 与所有者确认
