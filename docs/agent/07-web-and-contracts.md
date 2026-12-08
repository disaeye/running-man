# 07 · Web 客户端与 `contracts/agent` 契约

## 7.1 教练对话功能（`apps/web/features/coach/`）

| 文件 | 职责 | 复用的原语 |
|---|---|---|
| `components/CoachSheet.tsx` | 容器：手机全屏沉浸页 / PC 右侧 `380px` 抽屉；输入框与发送键 `min-h-11` | `AppShell`、`Card`、`Button` |
| `components/CoachMessageList.tsx` | 消息流；自动滚动；空态「问教练今天练什么、为什么掉速、怎么改课」 | — |
| `components/CoachMessage.tsx` | 文本增量拼接；`thinking` 折叠块（默认收起）；`tool_status` 一行状态 | `Badge` |
| `components/UiCardRenderer.tsx` | 按 `card.kind` 分派到图表原语（§7.5） | `TelemetryChart`、`ReadinessArcGauge`、`StatStrip`、`LinearGauge` |
| `components/HitlDraftCard.tsx` | 课表 Diff + 采纳 / 拒绝；状态 `pending → applied/rejected/expired` | 视觉沿用 `HomePendingAdjustmentBanner`；成功后 `invalidatePlanDependents(mutate)` |
| `hooks/useCoachChat.ts` | 流状态机：`idle → streaming → (awaiting_confirm) → idle`；中断、重连、错误 | `useSWRConfig` |
| `lib/coach-events.ts` | 从生成 zod 导出事件类型与解析器 | `shared/config/generated/agent-events.ts` |
| `lib/ask-suggestions.ts` | 按今日快照生成 3 个建议问题（确定性） | `features/today/hooks/useCoachContext` |

- 路由：`app/(dashboard)/coach/page.tsx`（`isImmersiveRoute` 纳入 `/coach`，底栏隐藏，`activeNavFromPath('/coach')` 返回 `today`）。入口：今日驾驶舱一个「教练」按钮（与 E/T 处方卡同排），以及 `/activities/[id]` 的「复盘这节课」深链 `/coach?ask=<预设问题>`。
- 会话列表：`/coach?session=<id>`；历史消息的 `ui_card_json` 通过 `UiCardRenderer` 还原。

## 7.2 SSE 客户端（`apps/web/shared/lib/sse.ts`）

```ts
export async function streamAgent(path: string, body: unknown, handlers: AgentEventHandlers, signal: AbortSignal): Promise<void> {
  const response = await fetch(`/api/v1/agent${path}`, {
    method: "POST", credentials: "include", signal,
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body),
  });
  assertApiVersion(response);                     // 复用 transport.ts 的版本断言
  if (!response.ok) throw await readApiError(response);
  for await (const frame of parseSse(response.body!, signal)) {
    const event = AGENT_EVENT_SCHEMA.parse({ type: frame.event, ...JSON.parse(frame.data) });
    await dispatch(event, handlers);              // text_delta / thinking_delta / tool_status / ui_card / hitl_request / error / done
  }
}
```

- 不用 `EventSource`（不支持 POST 与自定义头）；用 `fetch` + `ReadableStream` 解析，与 `runtimeFetch` 的错误信封一致。
- 断线：`done` 未到而流结束 → 显示「连接中断」并提供「重试」；重试发送的是同一条消息，由后端会话锁与消息 ID 去重。

## 7.3 路由、版本头与导航

- `next.config.js` 不改：`/api/*` 已重写到 FastAPI；Agent 不暴露公网，由 FastAPI 以普通路由 `/api/v1/agent/*` 代理回环内的 `127.0.0.1:31005`（ADR-0007）。
- 外部路径统一 `/api/v1/agent/*`，响应头 `X-API-Version: 1`（`transport.ts::assertApiVersion` 与 `docs/api-versioning.md` 均要求）。端点：`POST /chat`（SSE）、`POST /chat/steer`、`POST /drafts/:id/confirm`、`GET /sessions`、`GET /sessions/:id`、`GET|PATCH|DELETE /memories`、`GET|PATCH /preferences`。JSON 端点可由 Orval 从 FastAPI 的 `openapi.json` 生成；SSE 走 `sse.ts`。
- FastAPI 与 Agent 之间的契约 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*`）独立版本化，与事件契约同一生成器和 `--check` 门禁。
- 门禁：`e2e` 冒烟增加 `/coach` 一条「发送 → 收到 text_delta → done」的剧本（Agent 以 `FAKE_MODEL=1` 启动，返回固定流），验证经 FastAPI `StreamingResponse` 与 openresty 的 SSE 不被缓冲；发布检查断言 Agent unit 只监听 `127.0.0.1`。
- `nav-config.ts`：`isImmersiveRoute` 增加 `/coach`；`activeNavFromPath` 把 `/coach` 归入 `today`。

## 7.4 记忆管理（`apps/web/features/memory/`，挂在 `/me?section=memory`）

| 组件 | 数据 | 操作 |
|---|---|---|
| `PreferenceEditor.tsx` | `user_preferences`：`coach_tone`、`extra_constraints` | `PATCH /preferences` |
| `MemoryList.tsx` | `user_memories`（`category`、`content`、`status`、`source_session_id`） | 编辑、删除（`DELETE /memories/:id`）、查看来源会话 |
| `MemoryEmptyState.tsx` | — | 说明「教练只会记住你确认过的事」 |

- 文案纪律：列出的是「教练记住的内容」，不是「系统推断」；每条带来源会话链接。
- `/me` 分区通过 `?section=` 查询参数选择（与 `section=data`、`section=gear` 同模式）。

## 7.5 `ui_card` 种类与设计系统映射

| `card.kind` | 载荷 | 渲染 |
|---|---|---|
| `workout_review` | 分段、配速/心率序列、区间秒数、达成度 | `TelemetryChart` + `StatStrip` |
| `load_summary` | 7/28/90 天 TSS、CTL/ATL/TSB、ACWR | `StatStrip` + `LinearGauge` |
| `readiness` | 分数、因子、建议 | `ReadinessArcGauge` |
| `plan_diff` | 变更列表（before/after） | `HitlDraftCard` 内的 Diff 表 |
| `sources` | 出处列表（`section_path`、`evidence_level`、DOI/URL） | 文本列表 |
| `preferences_confirm` | 提议的偏好变更 | 确认 / 忽略 |

- 颜色只走 `DESIGN.md` 的 `1 + 2` token（薄雾紫 / 晴海蓝 / 暖杏琥珀，零绿色）；`check_contrast.py`、`check_web_tokens.py`、`hex-ban.test.ts` 自动覆盖新组件。
- 所有数字由后端载荷给出，前端不做任何换算；缺值显示「未记录」并隐藏单位。

## 7.6 `contracts/agent/v1`

| 文件 | 内容 | 生成物 |
|---|---|---|
| `events.yaml` | Typed Event Stream：`thinking_delta`、`tool_status`、`text_delta`、`ui_card`（含 `kind` 联合与各 kind schema）、`hitl_request`、`hitl_resolved`、`error`、`done`；Python → Agent 的 `domain_events` 类型与载荷 | `apps/web/shared/config/generated/agent-events.ts`（zod）、`apps/agent/src/generated/agent-events.ts`（zod + 类型）、`apps/api/src/domain/generated/agent_events.py`（枚举 + TypedDict） |
| `mcp-tools.yaml` | 工具名、`kind`、`write_class`、`exposed_to_model`、`data_class`、入参/出参 schema 名、`errors`、`budget`、超时 | `apps/agent/src/generated/mcp-tools.ts`（名称联合、参数/结果 zod、`PLAN_WRITE_TOOLS`）；`scripts/check_agent_contract_drift.py` 用进程内 `build_mcp_server()` 的 `listTools()` 对账 |
| `guardrails.yaml` | 类别、中英词、`mode`、标准文案 | `apps/agent/src/generated/guardrails.ts`；红线黄金集 `evals/golden/redline.yaml` 引用同一类别 |
| `pacing.yaml` | 每日上限、静默时段、最小间隔、各类事件的价值规则 | `apps/agent/src/generated/pacing.ts` |
| `knowledge.yaml` | 嵌入模型与维度、`sport_type`/`topic`/`injury_tag` 枚举、`evidence_level` 定义、融合权重 | `apps/agent/src/generated/knowledge.ts`；`knowledge_sources` 表种子 |
| `SKILLS.md` | 文档：Skill Frontmatter 规范（与 `06b` §6.6 同步） | — |

- `scripts/generate_agent_contract.py` 复用 `data_contract_generation.py` 的校验/生成骨架；`check_agent_contract_drift.py` 进 `make contracts`；`contracts/agent` 的生成物漂移由 `generate_agent_contract.py --check` 把关（已在 `contracts` 目标内）。
- 版本策略沿用 `docs/api-versioning.md`：v1 内只增不减；新增 `ui_card.kind` 是兼容变更，前端对未知 `kind` 渲染为通用卡片而不是报错。
