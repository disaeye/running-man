# 01 · 物理设计的核心思想领会

> **[部分实现]** 本文是原则与目标落点的映射；确定性计算和 Python 草稿提交已有实现，Agent、MCP、知识库及其验证门仍按 [路线图](11-roadmap.md) 分期实施。

目的：用本仓库的语言复述物理设计的核心原则，并逐条对应到逻辑架构，供项目所有者校对「我理解得对不对」。每条原则给出：含义 → 逻辑架构对应 → 本仓库落点 → 用什么验证。

## 1.1 七条核心原则

### P1 计算与推理分离

- **含义**：CTL/ATL/TSB/ACWR、恢复度、区间、生理安全阈值全部由确定性代码计算与校验；大模型只做意图理解、跨维度归因、个性化表达、工具编排。模型不心算任何数值。
- **逻辑对应**：「领域服务从真实数据计算指标和处方；生成、校验候选」「模型不能在解释里擅改数值或处方」。
- **本仓库落点**：这些计算已经存在——`apps/api/src/domain/load/`（TSS/PMC/ACWR）、`domain/insights/readiness.py::compute_readiness`、`domain/insights/recommendation.py`、`domain/workout/plan_generator.py`。Agent 不重算，只通过 MCP 读取 **已落库、带算法版本与 `computation_runs` 溯源的事实**（`derived_metric_facts`）。模型输出的任何数字必须能在工具结果里找到出处；`skills/*.md` 把「引用工具结果原值」写成强制输出规范。
- **验证**：MCP 工具返回的指标带 `algorithm_version`；剧本化测试断言模型回复中的数字 ⊆ 工具结果数值集合（Promptfoo `faithfulness` 的本地替身）。

### P2 单核主 Agent + Skill 热插拔

- **含义**：只有一个主 Agent，保持一致的运动智能体行为规范；分析、排课、未来的营养/康复/装备是声明式 `skills/*.md`，按需加载。拒绝按业务线堆叠多个 Agent。
- **逻辑对应**：「技能是版本化任务定义，不是一个新人格……拆新技能不意味着拆新 Agent」。
- **本仓库落点**：`apps/agent/skills/*.md` 带 YAML Frontmatter（见 `06b` §6.6）。启动只注入极简索引；`load_skill` 工具加载正文，并把可执行工具集收窄到该 Skill 的 `allowed_tools`（最小权限）。Skill 的 `allowed_tools` 必须是 `contracts/agent/v1/mcp-tools.yaml` 中 `exposed_to_model: true` 的子集——契约门自动校验。
- **验证**：`agent-skills` 门（Frontmatter 校验 + 索引漂移）；每个 Skill 一条剧本化端到端测试。

### P3 数据服务与 Agent 服务独立解耦

- **含义**：Python 数据服务不重写；Agent 独立为 TS 服务；两者经内网 Streamable HTTP MCP 通信；故障隔离、独立扩缩容、独立发版。
- **逻辑对应**：「箭头表示逻辑依赖，不要求每个组件独立部署」——物理设计选择了独立部署，逻辑架构允许。
- **本仓库落点**：计划在 `apps/api` 新增独立 MCP 进程（容器私有网 `mcp:31007`，复用现有 `application/`、`domain/`），并新建 `apps/agent`（`agent-api:31005`）。进程形态与 Compose 网络模型见 [ADR-0004](../adr/0004-mcp-process-and-port.md) 与 [ADR-0007 补记](../adr/0007-client-routing.md)。
- **验证**：MCP 进程独立启动测试（`tests/mcp/` 用进程内 `build_mcp_server()`）；`release_check.py` 清单同时记录 API 版本、MCP 契约哈希、Agent 契约哈希。

### P4 基础设施用成熟开源，AI 业务逻辑自控

- **含义**：网关、数据库、队列、MCP、可观测、评测用开源；会话水合、分层记忆、Skill 加载、安全护栏、课表审批状态机自写、薄而零黑盒。
- **逻辑对应**：全部「自研」项都是逻辑架构里要求可审计的行为：恢复点与事件分开、确认是独立写路径、记忆可查看/纠正/删除。
- **本仓库落点**：自研部分全部走项目既有纪律——手写 SQL（与 Python 侧一致，不引入 ORM 查询构建器）、≤ 250 行文件、类型化错误。队列、向量库和可观测选型分别见 ADR-0001–0003。
- **验证**：每个自研模块有失败模式测试（锁过期、重复确认、压缩中断、抽取冲突）。

### P5 后端完全隐藏，严守医疗与隐私边界

- **含义**：鉴权、红线拦截、计费限流、数据隔离锁在云端；C 端只经 App。
- **逻辑对应**：「对话、备注和检索片段都是任务数据，不能取得指令权限」「身份由系统注入，不从模型参数读取」「运营日志默认不记录健康数据正文、提示词或模型内部推理」。
- **本仓库落点**：首个客户端是现有 Next.js 工作台（同源 HttpOnly Cookie，`apps/web/next.config.js` 重写），不是独立 App——这意味着鉴权复用 `domain/auth/tokens.py` 的 JWT；MCP 调用身份由 Tool Pre-Hook 注入；红线词典是代码（`contracts/agent/v1/guardrails.yaml`），100% 确定性拦截。遥测只记类别、计数与 ID，不记正文（见 `09` §9.6 数据分级）。
- **验证**：红线拦截率是单元测试而非模型评测；`tests/agent/invariants.test.ts` 断言工具参数 schema 不含 `user_id`/`athlete_id`。

### P6 两阶段 HITL 课表审批

- **含义**：任何改课表的工具只能生成草稿；用户在 App 确认后才由后端显式调用 `commit_plan_draft` 落库。
- **逻辑对应**：确认是独立写路径；调用方检查草案归属、状态与批准内容，领域提交在事务内检查基线与规则、幂等写入回执。冻结草案不被修改，关键输入变化后须重新预览。
- **本仓库落点**：仓库已有单课 HITL 雏形——`plan_adjustments`（pending/applied/reverted，`presentation/api/plan_adjustments.py`）与版本快照 `plan_revisions`（`generator_service.generate_plan` 同事务写入）。Agent 的 `plan_drafts` 是对话侧草稿记录；权威提交在 Python：幂等键 `plan_revisions.agent_draft_id`、乐观并发校验基线、提交前重跑规则校验。详见 `05` §5.3。
- **验证**：重复确认返回同一回执；基线变化返回 `STALE`；现有「今日」页 `HomePendingAdjustmentBanner` 与 Agent 卡片共用 `plan_adjustments` 这一个事实源。

### P7 必选知识库 RAG 与强制溯源

- **含义**：半结构化权威指南进 PG 混合检索；伤病、训练原则、补给建议必须先检索再回答，按 `evidence_level` 采信。
- **逻辑对应**：「训练知识……只解释或辅助比较，不能放宽领域规则」「引用校验不仅检查 ID 存在，还检查证据是否支持结论」。
- **本仓库落点**：`domain/run_classification/sources.py::SOURCE_DETAILS` 已登记证据源，`theory.py` 与 `plan_evidence.py` 有可审计的训练理论和出处；这些资产可供人工审查并导入，不等于知识库已建成或自动入库。Phase 2 优先手动导入，见 [09 §9.5](09-extensibility.md)；个人训练事实永不入公共知识库。
- **验证**：入库脚本输出可审计的「源 → 块」清单；Promptfoo `context recall/precision`；回答中的 `source_refs` 必须是召回片段的子集。

## 1.2 三条运行时路径在本仓库的形态

| 物理设计路径 | 本仓库衔接点 |
|---|---|
| 轻度问答直通 | 只用快模型；不触碰 MCP；`agent_base.md` 行为规范 + `user_preferences` 前置注入 |
| 分析/知识咨询 ReAct | 并行调用 MCP 只读工具与 `search_sports_kb`；MCP 工具直接复用 `presentation/api/coach_context.py`、`activities.py` 等既有读路径（`home_summary.py` 已有跨路由组合的先例） |
| 排课两阶段 HITL | 简单单课微调映射到现有 `plan_adjustments` 流；周/周期重排走 `generate_plan(dry_run=True)` 预览 → 草稿 → 确认 → `draft_commit` |

## 1.3 物理设计未展开、但逻辑架构要求、本方案补上的点

1. **任务会话、运行、产物分开**：物理设计 6 张表没有运行表。补 `agent_runs`（运行状态、预算、恢复点），见 `04` §4.3 与 `06` §6.4。
2. **错误必须可区分**：`缺失 / 过期 / 冲突 / 无权限 / 临时故障` 五类贯穿 MCP 工具结果与前端提示，见 `05` §5.6。
3. **账户删除传播**：`z1a2b3c4d5e6_account_delete_cascade.py` 删除运动员全部行；Agent 库必须经 `account_deleted` 事件同步清除，见 `05` §5.5。
4. **主动触达与现有通知系统去重**：`application/notifications/rules.py` 已有每日一次的 `recovery_risk`/`plan_deviation` 规则，Agent 的主动触达必须以它为事实源而非平行再算，见 `05` §5.5 与 `06b` §6.7。
5. **偏好不重复存储**：`race_goal`、`preferred_days_off`、`max_session_duration_min`、`timezone` 已在数据服务（`goals`、`athletes`、`PlanGenerateRequest`）；Agent 的 `user_preferences` 只存对话风格与临时约束，事实经 MCP 读取（以现行代码与 ADR 为准）。
