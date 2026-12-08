# ADR-0007 · 首个客户端与路由暴露

状态：采纳   日期：2026-12-03   复审：2027-03-03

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

Phase 1 的 `presentation/agent/proxy.py` 按路由签发该路由所需的最小 scope（对话请求不携带写档案的权限）；Agent 侧按 scope 精确放行，不做前缀匹配。
