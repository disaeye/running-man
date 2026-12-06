# 10 · 文档体系

## 10.1 目标结构与生命周期

```text
docs/
├── agent/                         # 本组：方案 → 实施后改写为现状
│   ├── README.md                  # 索引 + 可追溯矩阵（持续维护）
│   ├── 01-principles.md           # 实施后并入 architecture/00-overview.md
│   ├── 02-codebase-reconnaissance.md   # 实施后删除（结论已体现在现状文档）
│   ├── 03-decisions.md            # 每个决策落为 docs/adr/NNNN-*.md 后删除
│   ├── 04-repository-structure.md # 并入 architecture/01-structure.md
│   ├── 05/06/06b/07               # 实施后各拆为「现状」文档（见下表）
│   ├── 08-standards-and-gates.md  # 并入 CONTRIBUTING.md 与 docs/clean-code.md
│   ├── 09-extensibility.md        # 并入 architecture/07-extensibility.md
│   ├── 10-documentation-system.md # 并入 README.md「文档」节
│   ├── 11-roadmap.md              # 并入 architecture/08-roadmap.md + acceptance-phaseN.md
│   ├── 12-open-questions.md       # 关闭后删除
│   └── architecture/              # 物理设计 v1.0 拆分（每文件 ≤ 250 行）
│       ├── 00-overview.md         # 目标、边界、原则（物理设计 §1）
│       ├── 01-structure.md        # 目录、端口、表归属（§8.1 + 本组 04）
│       ├── 02-topology.md         # 双服务、双进程、五层、三条路径（§2）
│       ├── 03-gateway-and-sessions.md   # 事件流、护栏、会话、记忆（§4.1–4.3）
│       ├── 04-runtime.md          # Pi SDK 封装、装配顺序、Hook、路由（§4.4）
│       ├── 05-skills-mcp-hitl.md  # §4.5 + 本组 05/06b
│       ├── 06-knowledge-rag.md    # §4.6 + 本组 09 §9.5
│       ├── 07-data-model.md       # 表结构（§5，含补齐表）
│       ├── 08-observability-evals.md   # §7
│       └── 09-roadmap.md          # §8.2 + 本组 11
├── adr/                           # 决策记录：背景 / 选项 / 决定 / 后果 / 复审日期
│   ├── 0001-queue-lock-and-bus.md
│   ├── 0002-vector-store-host.md
│   ├── 0003-observability-backend.md
│   ├── 0004-mcp-process-and-port.md
│   ├── 0005-identity-passthrough.md
│   ├── 0006-model-and-embedding-vendors.md
│   ├── 0007-client-routing.md
│   ├── 0008-product-positioning-coach.md
│   └── 0009-hitl-reuses-plan-adjustments.md
└── agent-runbook.md               # 运维：启动、部署、备份 Agent 库、知识入库、评测作业、故障处置
```

| 方案文档 | 实施后的现状文档 | 回答的问题 |
|---|---|---|
| `05-python-data-service.md` | `docs/mcp-server.md`（工具清单、错误码、鉴权）+ `docs/architecture.md` 新增「MCP 适配层」节 | 数据服务怎样被 Agent 调用 |
| `06`/`06b` | `apps/agent/README.md` + `docs/agent/architecture/03–05` + `docs/skills-authoring.md` | Agent 怎样运行、怎样加 Skill |
| `07` | `docs/agent-events.md`（事件流与 `ui_card` 种类）+ `docs/api.md` 新节 | 前端怎样对接 |
| `08` | `CONTRIBUTING.md`（TS 规则表、Agent 不变量）+ `docs/clean-code.md` | 怎样写代码才过门 |

生命周期规则：设计文档（方案）→ 实施时逐节改写为现状或迁入 ADR；评审门要求「改动的文档描述当前代码」。`docs/agent/02` 这类勘察类文档有明确过期日：Phase 0 结束即删除。

## 10.2 ADR 模板

```markdown
# ADR-NNNN · 标题
状态：提议 | 采纳 | 废弃（被 ADR-MMMM 取代）   日期：YYYY-MM-DD   复审：YYYY-MM-DD
## 背景（含代码位置与数据）
## 选项
## 决定
## 后果（正面 / 负面 / 需要的后续动作）
```

`03-decisions.md` 的 D1–D8 各对应一条 ADR；决策改变时新建 ADR 并把旧的标为废弃，不原地改写。

## 10.3 现有文档逐条改动

| 文档 | 改动 |
|---|---|
| `CLAUDE.md` | 拓扑图增加 FastAPI → `127.0.0.1:31005`（Agent，仅回环，不进 openresty）、MCP 31007；unit 名；端口表补 31005–31009；「Key rules」增加：Agent 工具参数不得含用户 ID、课表写只能经草稿、日志不含正文；命令增加 `python3 scripts/run_gates.py agent`、`scripts/deploy-agent.sh` |
| `README.md` | 架构图加 Agent 服务与 MCP；Quickstart 增加 `apps/agent`；Key paths 表增加 `apps/agent/src/*`、`contracts/agent`、`docs/agent` |
| `PRODUCT.md` | 教练入口一段已按 ADR-0008 写入（Phase 0，分析仍以客观结论为先，对话不替代数据）；Phase 1 起随功能落地：「Capabilities」增加智能教练/排课/复盘三项；「Constraints」增加「回答数字必须可追溯到工具结果或知识片段」；Operating Context 补 Agent 入口 |
| `CONTRIBUTING.md` | Iron Rules 增加 TS 规则表（`08` §8.1）、Agent 不变量清单、Skill 改动的提交规范 |
| `docs/architecture.md` | Layered backend 图旁增加「Agent 服务（TS）」与「MCP 适配层」；Persistence 表增加 `domain_events`、`plan_revisions.agent_draft_id`；Technology stack 表增加 Pi SDK、MCP、pgvector、pg-boss（或 Redis） |
| `docs/api.md` | 新节「5.13 Agent（`/api/v1/agent/*`，FastAPI 代理）」：端点、SSE 事件、错误信封、版本头；指向 `docs/agent-events.md` 与 `contracts/agent/v1/agent-http.yaml` |
| `docs/api-versioning.md` | 说明 `/api/v1/agent/*` 是 FastAPI 的普通路由、同一版本边界；FastAPI↔Agent 的内部契约 `/v1` 独立版本化，不对外 |
| `docs/clean-code.md` | AI slop 清单增加：「模型可读的数字必须来自工具结果」「不得在 Skill 正文里写阈值」 |
| `docs/operations.md` | Required environment 增加新变量；新增「Agent 服务」「MCP 服务」小节（unit、端口、部署、日志）；Backup 覆盖 Agent 库；新增「知识入库」「评测作业」 |
| `docs/product-gap-analysis.md` | 新节「智能教练对照」：列出物理设计能力与现状（如 `WorkoutExecution` 仍缺 → 复盘只能基于分类与区间，不能评估「步骤完成度」）；`ACWR` 分区命名冲突同样影响教练文案 |
| `docs/experience-walkthrough.md` | 走查清单增加：教练对话（流式中断、红线短路、HITL 确认/拒绝/过期）、记忆管理（查看/删除/来源） |
| `docs/sport-agent-architecture.md` | 顶部增加「物理落地见 `docs/agent/architecture/`」与可追溯矩阵链接 |
| `infra/db/schema/README.md` | 说明 Agent 库由 `apps/agent/migrations/` 管理，不在此目录 |
| `apps/api/.env.example`、`apps/agent/.env.example` | 新变量与生成命令 |

## 10.4 走查与验收记录

- 沿用 `docs/acceptance-phaseN.md` 格式：每个 Phase 一份，表格「场景 | 真实数据库/真实模型测试 | 断言要点」。
- 教练对话按 `docs/experience-walkthrough.md` 的状态清单法建档：状态至少包括：空闲、流式中、工具执行中、等待确认（HITL）、连接中断、红线短路、数据不足、会话忙（409）、草稿过期、记忆为空。

## 10.5 文档一致性门

- `scripts/lint_file_size.py` 已覆盖 `docs/**/*.md`（含 `docs/agent/architecture/*.md`、`skills/*.md`）；物理设计 v1.0 原文超过 250 行，必须按 `10.1` 拆分。
- `scripts/verify_ci_workflow.py` 校验 CI 命令清单与文档一致；`docs/operations.md` 的命令需随之更新。
- `release_check.py` 清单增加 `agent_contract` 与 `skills_index` 哈希，部署记录可回答「线上是哪一版 Skill」。
