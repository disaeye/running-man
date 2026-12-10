# 08 · 代码规范与质量门

> **[已实现·Phase 1–3]** Python/Web/Agent 全量静态门禁、契约生成/漂移检查、Skill 校验与评测基线检查（`check_eval_baseline.py`）均已接入 `Makefile`、`ci.yml` 与 `nightly.yml`；线上真实流量与生产镜像发布由运维流另行验证。

## 8.1 既有规则延伸到 TypeScript

| 规则（`CONTRIBUTING.md` / `clean-code.md`） | Python 现状 | TS 落地（`apps/agent`） |
|---|---|---|
| 单文件 ≤ 250 行 | `scripts/lint_file_size.py` | 同一脚本已覆盖 `.ts`；`apps/agent` 自动纳入 |
| 函数 ≤ 30 行 | 约定 + 评审 | ESLint `max-lines-per-function: ["error", { max: 30, skipBlankLines: true, skipComments: true }]` |
| 圈复杂度 < 10 | `ruff C901` | ESLint `complexity: ["error", 9]`（web 侧仍为 off，不回溯改） |
| 参数 ≤ 8 | `ruff max-args = 8` | `max-params: ["error", 8]` |
| 公共方法 ≤ 5 / 类 | `ruff max-public-methods` | 优先函数 + 闭包；类仅用于有状态的运行时对象（`Agent` 装配、LRU） |
| 绝对导入 | Python absolute | 相对路径只允许同目录 `./x`；跨目录用 `@agent/*`（`src/*`）别名，禁止 `../../` |
| 通用命名禁用 | `data/result/manager/handler` | 同；评审清单项 |
| 不吞错 | `clean-code.md` 第 7 条 | 禁止空 `catch`；`Promise` 必须被处理（`@typescript-eslint/no-floating-promises`）；错误抛类型化 `AgentError` |
| 类型严格 | `mypy --strict` | `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`；禁止 `any`（`no-explicit-any: error`），`unknown` + zod 收口 |
| UTC | `TIMESTAMPTZ` | 一律 `Date`/ISO-8601 UTC；运动员本地日由 MCP 返回，不在 TS 切日 |
| TDD | 先失败测试 | vitest；`tests/support/scripted-model.ts` 回放录制的 `AssistantMessageEvent` 序列 |
| Conventional Commits | 已有 | `feat(agent): …`、`feat(api): mcp …`；Skill 文件改动用 `feat(skills): …` 并在正文写明评测结果 |

## 8.2 分层规则（ESLint 目录级 `no-restricted-imports`）

```js
// eslint.config.mjs（节选）
{ files: ["src/store/**/*.ts"], rules: { "no-restricted-imports": ["error", { patterns: ["@agent/runtime/*", "@agent/gateway/*", "@agent/capabilities/*", "@agent/jobs/*"] }] } },
{ files: ["src/capabilities/**/*.ts"], rules: { "no-restricted-imports": ["error", { patterns: ["@agent/gateway/*", "@agent/jobs/*", "@agent/entries/*"] }] } },
{ files: ["src/gateway/**/*.ts"], rules: { "no-restricted-imports": ["error", { patterns: ["@agent/jobs/*", "@agent/entries/*"] }] } },
{ files: ["src/runtime/**/*.ts"], rules: { "no-restricted-imports": ["error", { patterns: ["@agent/gateway/*", "@agent/entries/*"] }] } },
```

- 与 Python 的 `check_layer_boundaries.py` 对等：Python 禁 presentation 出现 SQL，并拦截反向导入（`domain → *`、`application → presentation`、`infrastructure → application/presentation`）；TS 禁 gateway/runtime/capabilities 直接 `import pg`（SQL 只在 `store/`）。
- `import/no-cycle: error`（web 已启用）同样启用。
- Python 侧：`presentation/mcp/tools/*` 不得出现 SQL 字面量——现有 AST 门自动覆盖。
- **路由后的 application 服务必须留 `Depends` 注入点**（`get_calendar_mutations` 那样的 provider），不得在服务里自行 `open_pool()` 后就让路由直接调用。原因：`tests/integration/test_e2e_flow.py` 这类测试用同步 `db_conn` 上的替身覆盖全部仓储，而服务走异步连接池时，对未提交父行的外键检查会**永久等待**——测试以挂死而非失败的方式坏掉（2026-12-07 实际发生）。Phase 1 的 `presentation/agent/proxy.py` 对 Agent 的 HTTP 客户端同样要可注入。

## 8.3 Agent 专属不变量（`tests/invariants.test.ts` 与脚本门）

| # | 不变量 | 落地 |
|---|---|---|
| I1 | 任何注册给模型的工具，其 `parameters` schema 不含 `user_id`/`athlete_id` 属性 | 遍历工具注册表断言；契约生成物同样断言 |
| I2 | `write_class: plan` 的工具永不注册到 `agent.state.tools`，且 `PLAN_WRITE_TOOLS` 非空、全部 `exposed_to_model: false` | 注册表断言 + `beforeToolCall` 阻断测试 |
| I3 | 回答中的数值 ⊆ 工具结果数值集合；`sourcingRequired` 须在**输出前**校验引用存在、未撤回且支持具体结论（不得先放流式正文） | 剧本化测试：数值不一致、引用与结论不匹配、缺证据/已撤回未降级 → 失败 |
| I4 | 日志与 Span 不含消息正文、提示词、模型思考 | `telemetry.test.ts` 用固定哨兵字符串扫描序列化输出 |
| I5 | 红线黄金集 100% 命中（仅作样本回归）+ `review` 不可用/不确定时保守降级（不得放行）+ 独立样本评估 FN/FP | `guardrails.test.ts` 覆盖黄金集与 `review` 超时/异常/不确定分支；独立审校集跟踪漏报/误报，不宣称零漏报 |
| I6 | Skill `allowedTools ⊆ exposed_to_model`；`index.yaml` 与目录一致；Frontmatter 齐全 | `scripts/validate_skills.py`（contract 分组） |
| I7 | 记忆抽取只「提议」偏好：写入 `user_preferences` 前必须经用户确认卡片或明确语句 | `memory-extractor.test.ts`：未确认语句不得写入 |
| I8 | `user_memories` 与 `agent_messages` 永不进入公共 `knowledge_chunks` 索引 | 导入管线仅接收审查后的知识源（可通过控制面或私有目录）；测试断言无交叉写入 |

## 8.4 质量门与 CI

门禁统一由根目录 `Makefile` 驱动，CI 直接调用同一组 `make` 目标（不再有独立编排脚本，也不需要 `verify_ci_workflow.py` 这类元门）。`apps/agent` 落地时，其门禁按下表挂进现有分层，而不是另起编排器：

- **T1 `make check`**（< 20s，默认并行）：`lint-api`（ruff、mypy、`check_layer_boundaries.py` 导入方向 + presentation SQL）、`lint-web`（eslint `--cache`、tsc `--incremental`、生成客户端漂移）、`file-size`、`contracts`、`check-design`、`check-openapi`。
- **T2 `make test`**：`test-web`（Vitest）、`test-api`（`compose.test.yaml` 内 pytest）；CI 的 `compose-smoke` 作业另跑 `smoke_compose.sh` + Playwright `e2e/smoke.spec.ts`。
- **T3 `make audit` / `nightly.yml`**：`audit-schema`（空库升降级演练）、`audit-design`（7 个 `.mjs` 度量门）、全量 Playwright。

**[已实现·Phase 1–3]** `apps/agent` 门禁及评测基线门已全部接入 `make check` / `make test`：

| 门 | 命令 | 说明 |
|---|---|---|
| `agent-eslint` | `npm run lint -- --max-warnings=0` | 含分层规则 |
| `agent-tsc` | `tsc --noEmit` | |
| `agent-contract-generate` | `python3 scripts/generate_agent_contract.py` | 先于其他门（与 v1 生成器同为屏障） |
| `agent-contract-drift` | `python3 scripts/check_agent_contract_drift.py` | 进程内启动 MCP 服务器对账 `listTools()`；需要 `apps/api/.venv` |
| `agent-skills` | `python3 scripts/validate_skills.py` | Frontmatter + 索引 |
| `agent-evals` | `python3 scripts/check_eval_baseline.py --json` | `evals/baseline.json` 与黄金集校验 |
| `agent-vitest` | `npm test`（mock-pg 内存双库契约、不变量、Phase 1–3 单元测试） | `make test-agent` |

Python 已有输入边界、全路径并发控制（`test_plan_concurrency.py` + `test_plan_write_lock_coverage.py` 静态覆盖门）、权威回执/截止决议（`test_draft_resolution.py`）、`horizon_signals`（`test_horizon_signals.py`）、ADR-0010 隔离令牌及 `tests/mcp/` 全套测试。

**[已实现·Phase 1–3]** `.github/workflows/ci.yml` 已接入 `agent` 与 `--with-agent` 冒烟作业；`.github/workflows/nightly.yml` 已接入 `agent-evals` 作业；`scripts/release_check.py` 清单包含 `agent_contract` 全 6 份 YAML 及 `eval_baseline` / `skills_index` 哈希。

评测与发布阻断分层（含 **PIM 产品效果基线**）：

| 层 | 工具 / 依据 | 频率 | 阻断发布 |
|---|---|---|---|
| Harness 替身 + 故障注入 | vitest `scripted-model`、`fake-mcp`（含 `lock_epoch`、断线重试、HITL CAS 对账、删号墓碑） | 每次 PR | 是 |
| 红线回归与降级 | vitest（黄金集 100% + `review` 不可用保守降级）；独立 FN/FP 审校（夜间/人工） | PR / 夜间 | 回归与降级阻断 |
| 真实模型回归 | Promptfoo（`evals/promptfooconfig.yaml` + `golden/*.yaml`，50–100 条） | 夜间 / 改 Skill、切块、模型时 | 低于阈值告警 |
| **PIM 产品效果基线** | 对照**「同一领域引擎、无需模型」**基线评测（人工补填/改课次数下降、建议采纳与稳健度、`NO_OP` 克制率） | Phase 1–3 阶段验收 | **未达基线或出现阻断缺陷不上线** |
| **四大安全发布阻断项** | 未经确认写入、跨账户读取、非法计划通过、预览与应用不一致（含跨库 HITL 状态矛盾与未覆盖并发写路径） | 全阶段集成门 | **绝对阻断** |
| 线上抽样 | `eval-sampler` 作业（D3） | 每夜 5–10% | 否，低分告警 |

业务效果评测使用同一批冻结输入、同一确定性规则与同一可用数据对照。Phase 1 记录复盘任务完成率和人工补填次数；Phase 2 比较完成同一排课任务所需的手工改课次数，另计错误率与覆盖率，禁止把拒答或跳过任务计作改进。样本与阈值须在验收前登记；安全阻断项不能用平均效果改善抵消。

## 8.5 评审清单（追加到 PR 模板）

- [ ] 新工具已进 `mcp-tools.yaml`，`kind`/`write_class`/`data_class` 正确，I1/I2 通过
- [ ] 新 `ui_card.kind` 已登记于版本化的卡片契约；前端对未知 kind 有通用渲染（当前 `events.yaml` 的 `card` 为开放 JSON；`duration_ms`/`revision_id` 的状态条件由消费端生成与测试保障）
- [ ] Skill 改动附 Promptfoo 结果链接；`index.yaml` 已重新生成；Phase 1 变更未依赖 Phase 2 能力
- [ ] 课表写路径变更已纳入共同并发锁/版本协议与静态覆盖检查，并发测试通过
- [ ] 迁移：Alembic（数据服务）或 `migrations/*.sql`（Agent）；Phase 1 起 `test_account_deletion` 含 Agent 库与墓碑防复活零残留
- [ ] 日志/Span 无正文；`telemetry.test.ts` 哨兵通过
- [ ] 文档：`docs/agent` 对应章节已从「方案」改写为「现状」，或新增 ADR
