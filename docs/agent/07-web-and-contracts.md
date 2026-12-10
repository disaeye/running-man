# 07 · Web 客户端、`contracts/agent` 与控制面界面

> **[Phase 1–3 已实现]** `contracts/agent/v1/*.yaml`、Python/TS/Web 生成物及漂移检查、Web `/agent` 对话台、`/me?section=memory` 与 `/console/agent`（全 5 页签）均已在代码库落地；执行状态见 [路线图](11-roadmap.md)，网络与思考过程定稿见 [Q17/Q18](12-open-questions.md)。

## 7.1 运动智能体对话功能（`apps/web/features/agent/`）

| 文件 | 职责 | 复用的原语 |
|---|---|---|
| `components/AgentSheet.tsx` | 容器：手机全屏沉浸页 / PC 右侧 `380px` 抽屉；输入框与发送键 `min-h-11` | `AppShell`、`Card`、`Button` |
| `components/AgentMessageList.tsx` | 消息流；自动滚动；空态「询问今天怎么练、配速为何波动或如何微调课表」 | — |
| `components/AgentMessage.tsx` | 文本增量拼接与 `tool_status` 一行阶段进度（不渲染原始模型思考；`duration_ms` 运行中允许为空） | `Badge` |
| `components/UiCardRenderer.tsx` | 按 `card.kind` 分派到图表原语（§7.5） | `TelemetryChart`、`ReadinessArcGauge`、`StatStrip`、`LinearGauge` |
| `components/HitlDraftCard.tsx` | Phase 2：课表 Diff + 采纳 / 拒绝；状态 `pending → committing → applied/rejected/expired`（非 `applied` 时 `revision_id` 为空） | 视觉沿用 `HomePendingAdjustmentBanner`；成功后 `invalidatePlanDependents(mutate)` |
| `hooks/useAgentChat.ts` | 流状态机：`idle → streaming → (awaiting_confirm) → idle`；中断、带 `client_message_id` 重试、错误 | `useSWRConfig` |
| `lib/agent-events.ts` | 从生成 zod 导出事件类型与解析器 | `shared/config/generated/agent-events.ts` |
| `lib/ask-suggestions.ts` | 按今日快照生成 3 个建议问题（确定性） | `features/today/hooks/useCoachContext` |

- 路由：`app/(dashboard)/agent/page.tsx`（`isImmersiveRoute` 纳入 `/agent`，底栏隐藏，`activeNavFromPath('/agent')` 返回 `today`）。入口：今日驾驶舱一个「智能体」按钮（与 E/T 处方卡同排），以及 `/activities/[id]` 的「复盘这节课」深链 `/agent?ask=<预设问题>`。
- 会话列表：`/agent?session=<id>`；历史消息的 `ui_card_json` 通过 `UiCardRenderer` 还原。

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
    await dispatch(event, handlers);              // text_delta / tool_status / ui_card / hitl_request / error / done（不展示 raw thinking）
  }
}
```

- 不用 `EventSource`（不支持 POST 与自定义头）；用 `fetch` + `ReadableStream` 解析，与 `runtimeFetch` 的错误信封一致。
- 断线与重试：`done` 未到而流结束 → 显示「连接中断」并提供「重试」；重试必须携带同一 `client_message_id` 幂等键，由后端 `lock_epoch` 租约与落盘检查点重放既有响应或延续剩余预算执行（`06c` §2）。
- 引用先验：`sourcingRequired` 轮次在后端校验引用支持具体结论之前，客户端先看到 `tool_status` 阶段进度，通过校验后才收到 `text_delta` 与 `sources` 卡片（未通过则收到保守降级文本）。

## 7.3 路由、版本头与导航

- `next.config.js` 不改：`/api/*` 已重写到 FastAPI；Agent 不暴露公网，由 FastAPI 以普通路由 `/api/v1/agent/*` 代理内部 `AGENT_API_URL`（Compose 私有网 `http://agent-api:31005`，本地开发 `http://127.0.0.1:31005`，见 [ADR-0007 补记](../adr/0007-client-routing.md)）。
- 外部路径统一 `/api/v1/agent/*` 与管理面 `/api/v1/agent/admin/*`，响应头 `X-API-Version: 1`（`transport.ts::assertApiVersion` 与 `docs/api-versioning.md` 均要求）。Phase 1 交付 `POST /chat`（SSE）、`POST /chat/steer`、`GET /sessions`、`GET /sessions/:id` 及 `/admin/*` 治理接口；`POST /drafts/:id/confirm` 与 `GET|PATCH|DELETE /memories`、`GET|PATCH /preferences` 属 **Phase 2**（Phase 1 不依赖未建的记忆/偏好接口与页面）。JSON 端点可由 Orval 从 FastAPI 的 `openapi.json` 生成；SSE 走 `sse.ts`。
- FastAPI 与 Agent 之间的契约 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*` 与 `/v1/admin/*`）独立版本化，与事件契约同一生成器和 `--check` 门禁。
- 门禁：`e2e` 冒烟增加 `/agent` 一条「发送 → 收到 text_delta → done」的剧本（Agent 以 `FAKE_MODEL=1` 启动，返回固定流），验证经 FastAPI `StreamingResponse` 与 openresty 的 SSE 不被缓冲；发布检查验证 `compose.yaml` 无 `31005`/`31007` 宿主机端口暴露，并验证跨容器连通与外部不可达边界。
- `nav-config.ts`：`isImmersiveRoute` 增加 `/agent` 与 `/console/agent`（不占移动端 4 个一级底栏 Tab）；`activeNavFromPath` 把 `/agent` 归入 `today`、`/console/agent` 归入 `me`。

## 7.4 记忆管理（`apps/web/features/memory/`，挂在 `/me?section=memory`）

| 组件 | 数据 | 操作 |
|---|---|---|
| `PreferenceEditor.tsx` | `user_preferences`：`agent_tone`、`extra_constraints` | `PATCH /preferences` |
| `MemoryList.tsx` | `user_memories`（`category`、`content`、`status`、`source_session_id`） | 编辑、删除（`DELETE /memories/:id`）、查看来源会话 |
| `MemoryEmptyState.tsx` | — | 说明「运动智能体只会保存经确认或核验的长期事实与经验」 |

- 文案纪律：明确区分“经用户确认的长期约束（`StandingProfile`）”与“互动经验笔记（`ExperienceNote`）”；每条带来源会话链接。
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
| `events.yaml`（已存在） | `agent_events` 中 `T?` 表示省略而非 `null`：`tool_status.running` 省略 `duration_ms`，`done/error` 必填；只有 `hitl_resolved.applied` 需要 `revision_id`，拒绝/过期省略；`ui_card.card` 为开放 JSON | Python 领域事件生成已存在；TS/Web 判别联合与端到端样本验收待实现 |
| `mcp-tools.yaml` | 工具名、`kind`、`write_class`、`exposed_to_model`、`data_class`、入参/出参 schema 名、`errors`、`budget`、超时 | `apps/agent/src/generated/mcp-tools.ts`（名称联合、参数/结果 zod、`PLAN_WRITE_TOOLS`）；`scripts/check_agent_contract_drift.py` 用进程内 `build_mcp_server()` 的 `listTools()` 对账 |
| `guardrails.yaml` | 类别、中英词、`mode`、标准文案 | `apps/agent/src/generated/guardrails.ts`；红线黄金集 `evals/golden/redline.yaml` 引用同一类别 |
| `pacing.yaml` | 每日上限、静默时段、最小间隔、各类事件的价值规则 | `apps/agent/src/generated/pacing.ts` |
| `knowledge.yaml`（规划） | `sport_type`/`topic`/`injury_tag` 枚举、`evidence_level` 定义与默认融合权重；模型与维度由控制面配置 | 计划生成 `apps/agent/src/generated/knowledge.ts`；不自动导入知识源 |
| `SKILLS.md` | 文档：Skill Frontmatter 规范（与 `06b` §6.6 同步） | — |

- 以上 6 份 `contracts/agent/v1/*.yaml`（`events` / `mcp-tools` / `guardrails` / `agent-http` / `knowledge` / `pacing`）均已落地，并通过 `generate_agent_contract.py --check` 与 `check_agent_contract_drift.py` 纳入 `make contracts` / `make check` 强校验。
- 现有契约保留 `thinking_delta` 词条以保持 v1 只增不减兼容性；按 Q18 定稿，服务端默认不向普通用户发射原始思考过程、前端也不展示思考块，只呈现可解释的 `tool_status` 阶段进度与最终结论。
- 版本策略沿用 `docs/api-versioning.md`：新增 `ui_card.kind` 时，前端须对未知 `kind` 渲染通用卡片；字段增减的兼容性还须按实际消费者与版本边界验证。

## 7.7 控制面工作台（`/console/agent`，`apps/web/features/agent-console/`）

- **入口与视觉纪律**：仅在 `/me` 中向 `is_agent_admin` 展示入口卡片（以及桌面侧栏次级入口），严禁占用移动端 4 栏底栏；严格沿用 `apps/web/DESIGN.md` 4.0（Mist Violet & Clear Horizon，零绿色、复用 `Card` / `SegmentedTabs` / `StatStrip` / `Sheet` / `InsetGroup`），确保直接通过 `check_design_tokens` / `check_web_tokens` / `check_contrast` / `hex-ban`。
- **常驻顶栏**：运行状态胶囊 + 今日费用进度（对照 `daily_cost_cap_usd`）+ 全局熔断总开关（`AGENT_ENABLED`）。
- **5 个分阶段交付子视图（`SegmentedTabs`）**：
  1. `总览与轨迹`（Phase 1）：4 格 `StatStrip` + `agent_runs` 筛选流 + 右侧 Run Inspector 抽屉（仅展示工具链、耗时、Token、退出路径，遵守 I4 不展示健康原文）。
  2. `模型与策略`（Phase 1 基础 + Phase 3 频控）：分栏区分「对话（`chat`）/ 决策（`decision`，未绑定自动回退 `chat_fast`）/ 嵌入（`embedding`，仅限 `openai` 兼容与 `gemini`，含维度声明与维度校验）」，支持四槽位（`chat_primary`、`chat_fast`、可选 `decision`、`embedding`）保存与一键解绑（`DELETE /admin/models/bindings/{purpose}`）、分类型连通性测试与不回显密钥编辑；预算上限、不可关闭的医疗底线词表（只读）+ 自定义追加词条 + 命中统计。
  3. `知识库`（Phase 2）：左侧手工导入（粘贴 Markdown、上传 `.md` / `.txt` / `.pdf`）、源编辑/分块预览/撤回/重索引；右侧实时「召回调试台」（直观展示向量相似度 + `pg_trgm` 关键词得分 + 命中片段）。
  4. `作业与事件`（Phase 1 只读 + Phase 3 操作）：`domain_events` / `inbound_events` 状态与死信重投，`pg-boss` 各后台作业状态与手动触发/重试。
  5. `评测闭环`（Phase 3）：ECharts 指标趋势图（红线黄金集回归与**独立漏报/误报审校指标**、数值忠实度、引用支持率、**PIM 对照「同一领域引擎、无需模型」基线的减负指标**）+ `eval-sampler` 低分 Bad Case 审核归档队列。
