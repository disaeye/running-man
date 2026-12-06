# ADR-0003 · 可观测后端

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

物理设计 §7 要求 Langfuse 私有化。自托管 Langfuse 需要 PostgreSQL + ClickHouse + Redis/Valkey + Web，3.7 GB 主机不可行。逻辑架构要求「运营日志默认不记录健康数据正文、提示词或模型内部推理」。所有者决定：不自托管 Langfuse，统一走 OpenTelemetry 标准。

## 选项

- A Langfuse 私有化：资源不可行。
- B 自写 `SpanExporter` 写 `agent_spans` 表 + 工作台只读轨迹页：没有现成看板，又是一套私有格式。
- C 全部遥测按 OpenTelemetry 语义约定埋点，经 OTLP 标准上报；代码里只有 OTel SDK，不含任何厂商 SDK。
- D Langfuse Cloud + 脱敏：与「健康数据不出域」冲突。

## 决定

C。Agent（`@opentelemetry/sdk-node` + `auto-instrumentations-node`）与 Python 侧（FastAPI / psycopg 埋点）只依赖 OTel API，导出器固定为 OTLP（`OTEL_EXPORTER_OTLP_ENDPOINT`，gRPC 或 HTTP 由配置决定）。Span 清单沿用物理设计 §7.1（`guardrail_check`、`memory_retrieve`、`kb_rag_search`、`skill_load`、`mcp_tool_call`、`llm_generation`），属性只含 ID、类别与计数。OTLP 接收端是部署配置，不属于代码：未配置端点时 SDK 为 no-op（零成本）；开发期可用 Collector 的 `logging` 导出器看 Span；生产接收端（Collector + 任一存储后端，或云厂商 OTLP 端点）在 Phase 1 部署前另行决定，但代码不再变。

## 后果

正面：零厂商锁定、换后端不改埋点、与 Python 侧同一套语义。负面：3.7 GB 主机上要放一个接收端（Collector 约 50–100 MB，存储后端另计），且没有 Langfuse 的现成 LLM 看板；线上抽样评估（`eval-sampler`）改从 `agent_messages` + `agent_runs` 抽样，不依赖 Span 存储。后续：Phase 1 落地 OTel SDK + OTLP 导出器；Span 名称与属性登记在 `contracts/agent/v1/telemetry.yaml`。
