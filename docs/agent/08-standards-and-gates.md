# 08 · 代码规范与质量门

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

- 与 Python 的 `check_layer_boundaries.py` 对等：Python 禁 presentation 出现 SQL，TS 禁 gateway/runtime/capabilities 直接 `import pg`（SQL 只在 `store/`）。
- `import/no-cycle: error`（web 已启用）同样启用。
- Python 侧：`presentation/mcp/tools/*` 不得出现 SQL 字面量——现有 AST 门自动覆盖。

## 8.3 Agent 专属不变量（`tests/invariants.test.ts` 与脚本门）

| # | 不变量 | 落地 |
|---|---|---|
| I1 | 任何注册给模型的工具，其 `parameters` schema 不含 `user_id`/`athlete_id` 属性 | 遍历工具注册表断言；契约生成物同样断言 |
| I2 | `write_class: plan` 的工具永不注册到 `agent.state.tools`，且 `PLAN_WRITE_TOOLS` 非空、全部 `exposed_to_model: false` | 注册表断言 + `beforeToolCall` 阻断测试 |
| I3 | 回答中的数值 ⊆ 工具结果数值集合（`sourcingRequired` Skill） | 剧本化测试：录制模型输出含「CTL 52」而工具返回 51.7 → 失败 |
| I4 | 日志与 Span 不含消息正文、提示词、模型思考 | `telemetry.test.ts` 用固定哨兵字符串扫描序列化输出 |
| I5 | 红线黄金集 100% 被 `matchLexicon` 命中 | `guardrails.test.ts` 读取 `evals/golden/redline.yaml` |
| I6 | Skill `allowedTools ⊆ exposed_to_model`；`index.yaml` 与目录一致；Frontmatter 齐全 | `scripts/validate_skills.py`（contract 分组） |
| I7 | 记忆抽取只「提议」偏好：写入 `user_preferences` 前必须经用户确认卡片或明确语句 | `memory-extractor.test.ts`：未确认语句不得写入 |
| I8 | `user_memories` 与 `agent_messages` 永不进入 `knowledge_chunks` 索引 | `ingest_kb` 只读 `knowledge/`；测试断言无交叉写入 |

## 8.4 质量门与 CI

`scripts/run_gates.py` 新增分组 `agent`（输入集 `AGENT_INPUTS = ("apps/agent", "contracts/agent", "scripts")`）：

| 门 | 命令 | 说明 |
|---|---|---|
| `agent-eslint` | `npm run lint -- --max-warnings=0` | 含分层规则 |
| `agent-tsc` | `tsc --noEmit` | |
| `agent-contract-generate` | `python3 scripts/generate_agent_contract.py` | 先于其他门（与 v1 生成器同为屏障） |
| `agent-contract-drift` | `python3 scripts/check_agent_contract_drift.py` | 进程内启动 MCP 服务器对账 `listTools()`；需要 `apps/api/.venv` |
| `agent-skills` | `python3 scripts/validate_skills.py` | Frontmatter + 索引 |
| `agent-vitest` | `npm test`（含不变量测试；需 Agent 测试库 `running_man_agent_test`，先 `node-pg-migrate up`） | 数据库探针同 `db_probe()` |

Python 侧：`api-pytest` 自动包含 `tests/mcp/`、`tests/integration/test_draft_commit.py`；`api-openapi contract drift` 因响应模型新增 `agent_draft_id` 等字段需同步更新 `contracts/v1/openapi.json`（只增不减）。

`.github/workflows/ci.yml` 新增作业 `agent`：Node 22 + `pgvector/pgvector:pg16` 服务容器（向量测试需要 `CREATE EXTENSION vector`）；`scripts/verify_ci_workflow.py` 的 `*_COMMANDS` 清单加入上述命令。`scripts/release_check.py` 的清单增加 `agent_contract`（`contracts/agent` 哈希）与 `skills_index_sha256`。

评测分层：

| 层 | 工具 | 频率 | 阻断合并 |
|---|---|---|---|
| Harness 替身 + 故障注入 | vitest `scripted-model`、`fake-mcp` | 每次 PR | 是 |
| 红线 100% | vitest（护栏是代码） | 每次 PR | 是 |
| 真实模型回归 | Promptfoo（`evals/promptfooconfig.yaml` + `golden/*.yaml`，50–100 条） | 夜间 / 改 Skill、切块、模型时手动 | 否，低于 `evals/baseline.json` 阈值开 issue |
| 线上抽样 | `eval-sampler` 作业（D3） | 每夜 5–10% | 否，低分告警 |

## 8.5 评审清单（追加到 PR 模板）

- [ ] 新工具已进 `mcp-tools.yaml`，`kind`/`write_class`/`data_class` 正确，I1/I2 通过
- [ ] 新 `ui_card.kind` 已进 `events.yaml`，前端对未知 kind 有通用渲染
- [ ] Skill 改动附 Promptfoo 结果链接；`index.yaml` 已重新生成
- [ ] 迁移：Alembic（数据服务）或 `migrations/*.sql`（Agent）；`test_account_deletion` 仍零残留
- [ ] 日志/Span 无正文；`telemetry.test.ts` 哨兵通过
- [ ] 文档：`docs/agent` 对应章节已从「方案」改写为「现状」，或新增 ADR
