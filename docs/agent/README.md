# 运动智能体工程规格

> **[部分实现]** Phase 0 的 Python 领域校验、草稿提交基础、外箱与服务令牌校验已在仓库中；MCP、Agent 服务、对话页面和控制面均未实现。设计定稿不等于上线，阶段状态以 [路线图](11-roadmap.md) 和实际代码为准。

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
| [04-repository-structure.md](04-repository-structure.md) | 目录、进程、表归属 | [部分实现] |
| [05-python-data-service.md](05-python-data-service.md) | Python 校验、提交、外箱与 MCP | [部分实现]；MCP 待 Phase 1 |
| [06-agent-service.md](06-agent-service.md) | Agent 网关、会话与内核 | [待实现·Phase 1–3] |
| [06b-agent-capabilities-jobs.md](06b-agent-capabilities-jobs.md) | Skill、知识检索、草稿与作业 | [待实现·Phase 1–3] |
| [07-web-and-contracts.md](07-web-and-contracts.md) | Web 对话、控制面和契约 | [部分实现]；页面待 Phase 1–3 |
| [08-standards-and-gates.md](08-standards-and-gates.md) | 当前门禁与计划中的 Agent 门禁 | [部分实现] |
| [09-extensibility.md](09-extensibility.md) | 模型、知识库、记忆与多节点扩展 | [待实现·Phase 1–3] |
| [10-documentation-system.md](10-documentation-system.md) | 真源、生命周期与验收规则 | [已建立]，随实施维护 |
| [11-roadmap.md](11-roadmap.md) | 分期任务、状态与验收 | [部分实现] |
| [12-open-questions.md](12-open-questions.md) | 已决与待决问题 | [部分已决 / 部分待决] |

| 身份与权限词表 | [`service_tokens.py`](../../apps/api/src/application/auth/service_tokens.py)、[ADR-0007](../adr/0007-client-routing.md) | Phase 1 实现代理与 MCP 授权并验证最小权限 |
| Agent / MCP 部署 | [目标目录与端口](04-repository-structure.md)、[ADR-0004](../adr/0004-mcp-process-and-port.md) | Q17 已定为 Compose 私有网（不暴露宿主机端口）；验证跨容器连通与隔离 |
| 对话与进度 | [Web 和 SSE 设计](07-web-and-contracts.md)、[events.yaml](../../contracts/agent/v1/events.yaml) | Q18 已定默认不发射/不展示原始思考过程；验证 SSE、断线与隐私 |

现有门禁由 `Makefile` 的 `make check`、`make test`、`make audit` 定义。Agent 专属门禁只是计划，直到对应代码及 CI 作业落地后才可声称生效。
