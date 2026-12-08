# ADR-0007 · 首个客户端与路由暴露

状态：采纳   日期：2026-12-03   复审：2027-03-03

> 下文为最初的同宿主机路由决定；不直接暴露 Agent、由 FastAPI 代理与精确作用域校验均已确定。容器化网络模型见文末 2026-12-08 补记（已关闭 Q17）；代理与 Agent 端点尚待 Phase 1 实现。

## 背景

物理设计面向移动端 App；当前唯一客户端是 Next.js 工作台（同源 HttpOnly Cookie，`apps/web/next.config.js` 把 `/api/*` 重写到 FastAPI）。所有者决定：Agent 的路由不暴露在公网；前端只访问数据服务，数据服务再调用 Agent。

## 选项

- A openresty 直接把 `/api/agent/` 路由到 31005：Agent 成为第二个公网边界，需改主机配置。
- B `next.config.js` 增加 `/api/agent/:path*` 重写到 Agent：Agent 仍是独立鉴权面，要自己解 Cookie。
- C Agent 只监听 `127.0.0.1:31005`，不进 openresty；FastAPI 新增 `presentation/agent/proxy.py` 代理 Agent 的 HTTP 接口（含 SSE 透传）。

## 决定

C。公网路径是 FastAPI 的普通路由 `/api/v1/agent/*`（`POST /chat` SSE、`POST /chat/steer`、`POST /drafts/:id/confirm`、`GET /sessions`、`GET /sessions/:id`、`GET|PATCH|DELETE /memories`、`GET|PATCH /preferences`），像其他响应一样带 `X-API-Version: 1`；JSON 端点由 Orval 从 FastAPI 的 OpenAPI 生成客户端，SSE 用 `shared/lib/sse.ts` 轻客户端。FastAPI 与 Agent 之间的 HTTP 契约独立版本化在 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*`，与事件契约同一生成器与 `--check` 门禁）。身份沿用 ADR-0005：FastAPI 已从 Cookie 解出用户，向 Agent 转发用户 `access_token` 并附一枚短期服务令牌（`sub` 为用户、`act` 为 api-server、`scope=agent:*`，≤10 分钟）；Agent 不读 Cookie、不校验用户口令，只校验服务令牌。SSE 响应 `Cache-Control: no-store`、`X-Accel-Buffering: no`；e2e 冒烟验证经 FastAPI 与 openresty 不被缓冲。

## 后果

正面：公网边界只有 FastAPI 一个；openresty、Next.js、Cookie 鉴权零改动；Agent 不可被外部直接访问。负面：FastAPI 多一跳代理，须用 `StreamingResponse` 透传并正确传播客户端断开；Agent 必须绑定回环地址，发布检查增加「unit 只监听 127.0.0.1」一项。后续：Phase 1 实现。

## 补记（2026-12-07）· `agent:*` 的精确词表

`scope=agent:*` 是前缀记法，不是可签发的字面量。api-server 为 Agent 签发服务令牌时只能从下表的精确值中选；词表唯一来源是 `apps/api/src/application/auth/service_tokens.py` 的 `KNOWN_SCOPES`，校验方拒绝一切不在表内的字符串（包括字面量 `agent:*`）：

| scope | 覆盖的 Agent 路由 |
|---|---|
| `agent:chat` | `POST /chat`、`POST /chat/steer`、`GET /sessions`、`GET /sessions/:id` |
| `agent:draft:confirm` | `POST /drafts/:id/confirm` |
| `agent:profile:write` | `PATCH \| DELETE /memories`、`PATCH /preferences` |
| `agent:admin:read` | `GET /admin/*`（运行总览与轨迹、模型配置列表、知识库与召回调试、作业/外箱、评测） |
| `agent:admin:write` | `POST \| PUT \| PATCH \| DELETE /admin/*`（模型配置与连通性测试、预算/频控/熔断开关、知识导入/编辑/撤回/重索引、作业重试、评测入黄金集） |

Phase 1 的 `presentation/agent/proxy.py` 按路由签发该路由所需的最小 scope（对话请求不携带写档案或管理权限）。`/api/v1/agent/admin/*` 路由额外由 FastAPI 基于 `AGENT_ADMIN_EMAILS` 白名单校验管理员身份（未配置时默认 fail-closed 返回 403）；Agent 侧按 scope 精确放行，不做前缀匹配，且字面量 `agent:admin:*` 与 `agent:*` 同样被拒绝。

## 补记（2026-12-08）· Compose 容器网络模型（关闭 Q17）

生产环境沿用 `compose.yaml` 容器私有网络架构，不复用同宿主机 `127.0.0.1` 假设：

- **生产 `compose.yaml`**：`agent-api` 服务在容器内监听 `0.0.0.0:31005`，**不向宿主机发布 `ports:`**（比宿主机回环更严格，OpenResty 与外部网卡均不可达）。
- **容器间调用地址**：`api` 通过 `AGENT_API_URL=http://agent-api:31005` 代理 `/api/v1/agent/*` 与 `/api/v1/agent/admin/*`；Outbox 分发器直接向完整 URL `AGENT_INTERNAL_URL=http://agent-api:31005/internal/events` 投递；`compose.yaml` / `compose.test.yaml` 的 `NO_PROXY` 须包含 `agent-api,mcp`。
- **开发与验证**：`compose.dev.yaml` 可按需发布 `127.0.0.1:31005:31005`，本机直跑沿用 `127.0.0.1:31005`。上线验收须验证 `compose.yaml` 无 `31005`/`31007` 宿主机端口发布，且跨容器 SSE 透传不被缓冲。
