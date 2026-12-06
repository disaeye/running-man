# 运动 AI Agent：现有代码库适配预改造方案

状态：**审阅版 v0.1（草案，未实施）**。本文档组把《运动 AI Agent 系统架构与详细设计文档 v1.0》（下称「物理设计」）与 `docs/sport-agent-architecture.md`（下称「逻辑架构」）落到本仓库，给出代码实现、代码规范、扩展性、目录结构与文档体系的改造清单。

所有「现状」结论都附代码位置；所有「方案」都是待实施的设计，与 `docs/clean-code.md` 的「文档描述当前代码」规则分开：实施时每完成一项，就把对应小节改写为现状描述或迁入 ADR。

## 阅读顺序

| 文件 | 回答的问题 | 主要读者 |
|---|---|---|
| `01-principles.md` | 物理设计的核心思想是什么，与逻辑架构如何对应 | 全体 |
| `02-codebase-reconnaissance.md` | 仓库里已经有什么、缺什么、设计文档哪些假设与代码事实不符 | 全体 |
| `03-decisions.md` | 哪些事项必须先拍板（D1–D8），每个选项的代价 | 决策者 |
| `04-repository-structure.md` | 新代码放哪里、端口怎么分、谁负责什么 | 全体 |
| `05-python-data-service.md` | Python 数据服务要改什么：MCP Server、规则校验、草稿提交、事件外发、鉴权 | 后端 |
| `06-agent-service.md` | TS Agent 服务各层的接口、事件映射、Skill 格式、HITL 状态机 | Agent 开发 |
| `07-web-and-contracts.md` | 前端教练入口、SSE 客户端、`contracts/agent` 契约与生成器 | 前端 / 契约 |
| `08-standards-and-gates.md` | 规范如何延伸到 TS、Agent 专属不变量、质量门与 CI | 全体 |
| `09-extensibility.md` | Skill、工具、模型路由、RAG、记忆、多节点的扩展点 | Agent 开发 |
| `10-documentation-system.md` | 文档体系怎么组织，现有文档改哪些 | 全体 |
| `11-roadmap.md` | Phase 0–3 的任务拆解、验收门、风险与回滚 | 决策者 / 全体 |
| `12-open-questions.md` | 实施前必须由项目所有者回答的问题 | 决策者 |

## 三份文档的关系

| 层次 | 文档 | 决定什么 | 不决定什么 |
|---|---|---|---|
| 逻辑 | `docs/sport-agent-architecture.md` | 组件职责、四个权力分开、运行生命周期、记忆/知识/事实分治、失败模式 | 模型、框架、存储、协议、部署 |
| 物理 | 《运动 AI Agent 系统架构与详细设计文档 v1.0》（本方案实施后拆分为 `docs/agent/architecture/*.md`） | TS + Pi SDK、MCP、PG `pgvector`、队列、可观测、评测、6 张表、接口 | 与本仓库现有代码的衔接方式 |
| 适配（本组） | `docs/agent/*.md` | 上面两份在本仓库的落地路径、修正项、决策门、验收门 | 不替代前两份；冲突处以 `02` 的「代码事实」为准并回写物理设计 |

## 可追溯矩阵

逻辑组件 → 物理模块 → 仓库路径 → 验证门。路径均为目标路径（尚未存在），括号内是现状依据。

| 逻辑组件 | 物理模块（物理设计 §2.2） | 目标路径 | 现状依据 | 验证门 |
|---|---|---|---|---|
| 任务入口与运行控制 | L1 网关、Session Manager、`agent_runs` | `apps/agent/src/gateway/`、`src/runtime/session-hydration.ts` | `presentation/auth/deps.py`（JWT `sub`） | `agent-vitest` 锁与水合测试 |
| 编排器与技能 | L3 `agentLoop` + `skills/*.md` | `apps/agent/src/runtime/agent-runner.ts`、`apps/agent/skills/` | 无 | `agent-skills` 门 + 剧本化模型测试 |
| 上下文装配与推理端口 | `convertToLlm` 装配、模型路由 | `apps/agent/src/runtime/context-assembler.ts`、`model-router.ts` | 无 | 装配顺序快照测试 |
| 工具网关 | Pre/Post Hook、MCP Client | `apps/agent/src/runtime/tool-gateway.ts`、`src/capabilities/mcp-client.ts` | 无 | 不变量测试（身份不可由模型填入；写类工具只产草稿） |
| 领域服务 | Python MCP Server、规则校验 | `apps/api/src/presentation/mcp/`、`domain/workout/proposal_rules.py` | `domain/workout/plan_generator.py`、`domain/insights/readiness.py` | `api-pytest`（`tests/mcp/`） |
| 产物与发布 | `plan_drafts` + `commit_plan_draft` | `apps/agent/src/capabilities/hitl-drafts.ts`、`apps/api/src/application/plan/draft_commit.py` | `plan_adjustments`、`plan_revisions` | 状态机测试 + 幂等提交测试 |
| 记忆 / 知识 / 事实 | Memory Manager、`capabilities/rag`、MCP 只读工具 | `apps/agent/src/store/`、`src/capabilities/rag-search.ts` | `domain/run_classification/sources.py`（证据源登记） | 召回评测 + 契约漂移门 |
| 运行保障与评测 | 双层护栏、Promptfoo、黄金集 | `apps/agent/src/gateway/guardrails.ts`、`apps/agent/evals/` | `contracts/v1/readiness-bands.yaml`（阈值不入代码） | 红线拦截 100% 单元测试；夜间 Promptfoo |
| 可观测性 | OTel → OTLP（接收端为部署配置） | `apps/agent/src/runtime/telemetry.ts` | 无（见 D3：不自托管 Langfuse） | Span 命名契约测试 |

## 与仓库既有纪律的衔接

- 文件 ≤ 250 行：`scripts/lint_file_size.py` 已扫描 `apps/**`、`docs/**`、`scripts/**` 的 `.md/.ts/.py`，`apps/agent`、`docs/agent` 自动纳入，无需改脚本。
- 契约优先：`contracts/agent/v1` 沿用 `contracts/v1` 的「YAML 为唯一词汇表 → 生成 Python/TS → 漂移门禁」模式（`scripts/generate_data_contract.py`）。
- 质量门：`scripts/run_gates.py` 增加 `agent` 分组；`.github/workflows/ci.yml` 增加 `agent` 作业；`scripts/verify_ci_workflow.py` 同步命令清单。
- 分层：Python 侧沿用 `check_layer_boundaries.py`；TS 侧用 ESLint 目录级 `no-restricted-imports` 表达同样的规则（见 `08`）。
