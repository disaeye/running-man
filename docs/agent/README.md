# 运动智能体工程规格

> **[Phase 0–3 代码与测试已实现]** Phase 0 地基及 Phase 1（1A/1B/1C）、Phase 2（导入式 RAG、长期记忆、R1/R2/R3 并发地基与 HITL 草案全闭环）和 Phase 3（主动触达频控、Horizon 时间推进巡检、跨节点 Steering/长周期排课与抽样/黄金评测基线）均已落地并通过自动化测试；生产容器部署与线上效果观测另见运维部署流程。详见 [路线图](11-roadmap.md) 及 [Phase 1](../acceptance-agent-phase1.md) / [Phase 2](../acceptance-agent-phase2.md) / [Phase 3](../acceptance-agent-phase3.md) 验收基线。

## 文档分工与状态

| 真源 / 资料 | 回答什么 | 状态 |
|---|---|---|
| [MDA 分层设计](../agent-design/README.md) | 业务不变量、逻辑架构与目标技术映射 | 设计基准；仅部分代码落地 |
| [架构决策 ADR](../README.md#architecture-decisions-and-plans) | 已采纳的技术选择、后果与补记 | 决策状态不等于实现状态 |
| 本目录 | 仓库落点、接口、质量门和分期工程规格 | 混合现状与目标，各篇标注阶段 |
| [代码与契约](../../contracts/agent/v1/events.yaml) | 已实现接口、事件词表及实际行为 | 代码/契约是现状依据，部署情况需另行核实 |
| 其他历史归档 | [docs/archive/](../archive/) | 非 Agent 专题历史评审与验收笔记；已取代的旧 Agent 文档已清除 |

同一问题应有明确的权威位置：实际行为看代码与契约；决策看 ADR 及其补记；待解决的冲突记录在 [12-open-questions.md](12-open-questions.md)，不因某份设计“定稿”就视为解决。

## 阅读顺序

| 文件 | 范围 | 实施状态 |
|---|---|---|
| [01-principles.md](01-principles.md) | 核心原则与仓库落点 | [部分实现] |
| [04-repository-structure.md](04-repository-structure.md) | 目录、进程、表归属 | [已实现·Phase 1–3] |
| [05-python-data-service.md](05-python-data-service.md) | Python MCP 入口、RPE 边界、外箱与身份现状 | [已实现·Phase 1–3]（MCP 只读工具、内部 HITL/Horizon 路由与 ADR-0010 隔离） |
| [05b-plan-concurrency-and-hitl.md](05b-plan-concurrency-and-hitl.md) | 课表物化校验、全路径并发控制与 HITL 修订 | [已实现·Phase 2C]（ADR-0011，`test_plan_concurrency.py` / `test_draft_resolution.py` 验收） |
| [06-agent-service.md](06-agent-service.md) | Agent 网关、护栏、SSE 与内核装配 | [已实现·Phase 1–3] |
| [06c-session-and-hitl-protocol.md](06c-session-and-hitl-protocol.md) | 会话 fencing 租约、流重试、HITL 对账与删号传播 | [已实现·Phase 1–3] |
| [06b-agent-capabilities-jobs.md](06b-agent-capabilities-jobs.md) | Skill、引用先验、知识检索、草稿与作业 | [已实现·Phase 1–3] |
| [07-web-and-contracts.md](07-web-and-contracts.md) | Web 对话、控制面和契约 | [已实现·Phase 1–3]（`/agent`、`/me?section=memory`、`/console/agent` 全页签） |
| [08-standards-and-gates.md](08-standards-and-gates.md) | 当前门禁与评测基线 | [已实现·Phase 1–3] |
| [09-extensibility.md](09-extensibility.md) | 模型、知识库、记忆与多节点扩展 | [待实现·Phase 1–3] |
| [10-documentation-system.md](10-documentation-system.md) | 真源、生命周期与验收规则 | [已建立]，随实施维护 |
| [phase-0-baseline.md](phase-0-baseline.md) | 实施基线、验证证据与写点覆盖策略 | [已记录] |
| [11-roadmap.md](11-roadmap.md) | 分期任务、状态与验收 | [部分实现] |
| [12-open-questions.md](12-open-questions.md) | 已决与待决问题 | [部分已决 / 部分待决] |

| 主题 | 依据 | 阶段边界 |
|---|---|---|
| 身份与权限词表 | [`service_tokens.py`](../../apps/api/src/application/auth/service_tokens.py)、[ADR-0005 警示](../adr/0005-identity-passthrough.md)、[ADR-0010](../adr/0010-service-token-key-isolation.md) | 现行共享 HS256 与 `JWT_SECRET` 存在伪造/解密混用缺陷，按 ADR-0010 实施并验收 |
| 并发、HITL 与契约修订 | [05b 并发与 HITL](05b-plan-concurrency-and-hitl.md)、[ADR-0009 补记](../adr/0009-hitl-reuses-plan-adjustments.md)、[ADR-0011](../adr/0011-plan-concurrency-and-hitl-reconciliation.md) | 输入、草案间并发、调整语义、回执和 SSE 省略词表已修；跨路径并发和对账仍阻断 Phase 2 写入 |
| Agent / MCP 部署 | [目标目录与端口](04-repository-structure.md)、[ADR-0004](../adr/0004-mcp-process-and-port.md) | Q17 已定为 Compose 私有网（不暴露宿主机端口）；验证跨容器连通与隔离 |
| 对话与进度 | [Web 和 SSE 设计](07-web-and-contracts.md)、[events.yaml](../../contracts/agent/v1/events.yaml) | Q18 已定默认不发射/不展示原始思考过程；验证 SSE、断线与隐私 |

现有门禁由 `Makefile` 的 `make check`、`make test`、`make audit` 定义。Agent 专属门禁只是计划，直到对应代码及 CI 作业落地后才可声称生效。
