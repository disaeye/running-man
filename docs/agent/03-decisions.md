# 03 · 决策门（D1–D8）：实施前必须拍板

> 状态（2026-12-03）：D1、D3–D8 已采纳（`docs/adr/0001`、`0003`–`0009`，HITL 记为 `0009`）；D2 已采纳 E：新建 compose 集群承载全部服务的库（`docs/adr/0002`）。

每项给出选项、推荐、代价与「需要项目所有者执行的动作」。标 ★ 的是推荐项。涉及安装系统包、建库/建角色、启动非托管服务的动作，一律需先获得确认（`CLAUDE.md` 规则）。

## D1 队列、会话锁与跨节点总线

| 选项 | 内容 | 代价 |
|---|---|---|
| A（物理设计） | Redis + BullMQ；`lock:session:{id}`；`steer:{id}` Pub/Sub | 新增常驻服务（内存 + 运维 + 备份）；单用户阶段收益为零 |
| B ★ | `pg-boss`（PG 作为队列：重试、延迟、定时、并发、单例）；会话锁用 `agent_sessions` 的租约列（`UPDATE … WHERE lock_expires_at < now()` 原子抢占）；Steering 总线用 PG `LISTEN/NOTIFY` | 队列负载落在 Agent 专属库；生态小于 BullMQ |

- 推荐理由：Agent 已需要专属 PG；B 在单节点与多节点都成立；物理设计「中后期可平滑升级 Temporal」的演进位保留——B → A 只需替换 `Queue`、`SessionLock`、`SteeringBus` 三个接口的实现。
- 接口约定见 `06` §6.3；无论选哪项，业务代码不直接依赖 `pg-boss` 或 `bullmq`。
- 所需动作：B 不需要新服务；A 需要安装 Redis（询问）。

## D2 向量检索与全文检索的宿主

| 选项 | 内容 | 代价 |
|---|---|---|
| A | 把现有 PG 容器的镜像换成 `pgvector/pgvector:pg18`（Debian，含 arm64），同一 major 版本数据目录直接复用；超级用户执行一次 `CREATE EXTENSION vector` | 对生产库容器的一次维护：`pg_dump` 备份 + 短暂停机 |
| A' | 自建 Alpine + pgvector 镜像（`Dockerfile` 内编译） | 自制镜像要自己维护，PG 小版本升级需重编 |
| B | 独立容器 `pgvector/pgvector:pg18`（5433），Agent 专属 | 多一个容器（约 100–200 MB）；备份脚本需覆盖 |
| C | 暂不换：Phase 1–2 规模小（单用户、千级块），PG `float4[]` 暴力余弦 + `pg_trgm` 关键词融合；`VectorIndex` 把 pgvector 留作替换点 | 多一层接口；将来一次列迁移（`float4[]` → `vector`） |
| D | 外部向量库 | 物理设计已否决 |
| E ★（已采纳） | 新建 compose 集群 `pgvector/pgvector:pg18`（`127.0.0.1:5433`），所有服务的库迁入，老容器不动 | 切换停机约一分钟；restore 暴露出 `milestones.phase_id` 级联缺失，迁移 `c9d4e6f8a0b1` 修正 |

- 已核实（2026-12-03）：集群为 PostgreSQL 18.6 Alpine（`aarch64-musl`），`pg_available_extensions` 只有 `pg_trgm`，无 `vector`；`CREATE EXTENSION vector` 报 `FeatureNotSupported`（扩展文件不在容器内，非权限问题）。`pg_search`、`zhparser` 同样不存在。
- 全文检索：两种路径都用 `pg_trgm`（中文按字符三元组命中子串）+ 向量融合排序；BM25 推迟。
- 已采纳 E（`adr/0002`）：compose 集群（落地为 `infra/docker/compose.yaml`，现为根目录 `compose.db.yaml`）+ `scripts/postgres_migrate.py`，运行手册 `docs/postgres-migration.md`；切换前需所有者确认。

## D3 可观测后端

| 选项 | 内容 | 代价 |
|---|---|---|
| A | Langfuse 私有化 | 需要 PostgreSQL + ClickHouse + Redis/Valkey + Web 四个组件，3.7 GB 主机不可行 |
| B | 自写导出器写 `agent_spans` 表 + 自建轨迹页 | 没有现成看板；又是一套私有格式 |
| C ★（已采纳） | 统一 OpenTelemetry：OTel SDK 埋点，OTLP 标准上报，代码不含厂商 SDK；接收端是部署配置 | 主机上要放一个接收端（Collector 约 50–100 MB，存储后端另计）；没有 Langfuse 的 LLM 看板 |
| D | Langfuse Cloud + 脱敏 | 与「健康数据不出域」冲突 |

- 理由：所有者决定不自托管 Langfuse、统一走 OTel 标准；换接收端不改埋点，Python 侧同一套语义。
- Span 清单沿用物理设计 §7.1（`guardrail_check`、`memory_retrieve`、`kb_rag_search`、`skill_load`、`mcp_tool_call`、`llm_generation`），属性只含 ID、类别与计数；未配置 `OTEL_EXPORTER_OTLP_ENDPOINT` 时 SDK 为 no-op。
- 线上抽样评估（§7.2 第 2 点）改为 Agent 服务内的 `evals/sampler` 作业：从 `agent_messages` + `agent_runs` 抽样，调用裁判模型，写 `agent_evals` 表，不依赖 Span 存储。
- 所需动作：无主机改动；生产接收端在 Phase 1 部署前决定（询问）。

## D4 MCP Server 的进程形态

| 选项 | 内容 | 代价 |
|---|---|---|
| A | 把 `streamable_http_app()` 挂载到现有 FastAPI 进程（31001） | 无新进程；但 MCP 流量与高 QPS 报表共用事件循环，MCP 端点会进入 OpenAPI 契约导出的范围（需显式排除） |
| B ★ | 同一代码库（`apps/api`），独立入口 `mcp_main.py`，独立 unit `running-man-mcp.service`，端口 31007 | 多一个进程（约 80–120 MB） |

- 理由：物理设计「故障隔离、独立扩缩容」；`release_check.py` 可分别记录 API 与 MCP 的契约哈希；`stateless_http=True` 让 api-server 横向扩展时无会话亲和。
- 所需动作：新增 systemd user unit（仓库内文件，`systemctl --user enable` 需询问）。

## D5 身份透传

| 选项 | 内容 | 代价 |
|---|---|---|
| A（物理设计） | Header `X-User-Id` | 数据服务无法验证该 Header，任何内网调用者可冒充任意用户 |
| B ★ | 交互路径：原样转发用户 `access_token`（`Authorization: Bearer`）+ 服务令牌 `X-Agent-Service`；后台作业路径：服务令牌携带 `sub`（运动员）与 `act`（服务身份）、`scope`、≤10 分钟 `exp`。Python 只信任自己解出的声明 | 实现一个服务令牌签发/校验模块（TS 签发、Python 校验） |

- 服务令牌用独立密钥 `AGENT_SERVICE_SECRET`（不复用 `JWT_SECRET`，后者还加密集成凭据）。
- `user_id` 永不出现在 MCP 工具入参 schema 中（不变量测试，`08` §8.3）。
- 所需动作：无。

## D6 模型、嵌入与 Rerank 供应商，以及数据外发边界

| 事项 | 选项 | 说明 |
|---|---|---|
| 对话/推理模型 | 由 `@earendil-works/pi-ai` 的供应商注册表决定（Anthropic / OpenAI / Google / xAI / Mistral 等） | 快模型与强模型各一；`model-router.ts` 以环境变量配置（`09` §9.3） |
| 嵌入模型 | 外部 API（维度 1024/1536/3072）或本地小模型 | `user_memories` 的嵌入是个人事实——若走外部 API，即个人事实离开本域；本地模型在 3.7 GB 主机上仅可考虑 ≤100 MB 的中文小模型 |
| Rerank | 外部 reranker API / 快模型打分 / 不做 Rerank 只做融合排序 | Phase 2 先做「向量 + 三元组」融合排序 + 快模型 Top-5 过滤；是否买 reranker 视召回评测结果 |

- 必须明确：LLM 供应商本身就会接收对话内容（可能含健康描述）。「健康数据不出域」在物理设计中的可行范围是 **遥测与日志**，而非模型调用；若要求数据完全不出域，则需要本地推理模型，这与当前主机不符。
- 所需动作：选择供应商并确认其数据使用条款；生成 API Key 并写入 `apps/agent/.env`（不入库）。

## D7 首个客户端与路由暴露

| 选项 | 内容 | 代价 |
|---|---|---|
| A | openresty 直接把 `/api/agent/` 路由到 31005 | Agent 成为第二个公网边界；需改主机配置；SSE 需关闭代理缓冲 |
| B | `apps/web/next.config.js` 增加 `/api/agent/:path*` → `AGENT_URL` | Agent 仍是独立鉴权面，要自己解 Cookie |
| C ★（已采纳） | Agent 只监听 `127.0.0.1:31005`；FastAPI 新增 `presentation/agent/proxy.py` 以普通路由 `/api/v1/agent/*` 代理（SSE 透传） | FastAPI 多一跳代理；须绑定回环并加发布检查 |

- 理由：所有者决定 Agent 路由不暴露公网——前端只访问数据服务，数据服务再调用 Agent。公网边界只有 FastAPI 一个；openresty、Next.js、Cookie 鉴权零改动。
- 内部契约 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*`）独立版本化，与事件契约同一生成器和 `--check` 门禁；公网响应照常带 `X-API-Version: 1`，Orval 可从 FastAPI 的 OpenAPI 生成 JSON 端点客户端。
- 身份：FastAPI 转发用户 `access_token` 并附短期服务令牌（`sub` 为用户、`act` 为 api-server、`scope=agent:*`，≤10 分钟）；Agent 不读 Cookie、不校验用户口令（D5）。
- 所需动作：无主机改动；Phase 1 实现代理与契约，e2e 冒烟验证经 FastAPI 与 openresty 的 SSE 不被缓冲。

## D8 产品定位：单用户先行还是直接面向 C 端

| 选项 | 内容 | 代价 |
|---|---|---|
| A ★ | 先服务现有单用户工作台，但 `user_id` 隔离、配额与计费限流接口从第一天成立；多用户注册前补齐配额与引导设计 | `PRODUCT.md` 的「不做聊天对话」已按 ADR-0008 改写 |
| B | 以多用户 App 为首期目标 | 需先完成注册隔离、配额、推送、计费，周期显著拉长 |

- 物理设计的「计费限流锁在网关」在 A 下表现为：`gateway/pacing.ts` 的接口先于实现存在，默认配额 1。
- 所需动作：确认定位；批准 `PRODUCT.md` 修订（`10` §10.3）。
