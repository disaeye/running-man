# ADR-0005 · 身份透传

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

物理设计用 `X-User-Id` Header 标识用户。数据服务无法验证该 Header，任何内网调用者可冒充任意用户，违背逻辑架构「身份由系统注入，不从模型参数读取」。现状：HttpOnly Cookie `access_token`，HS256，`sub` 为运动员 UUID（`presentation/auth/deps.py`）。

## 选项

- A `X-User-Id`：不可接受。
- B 交互路径转发用户令牌 + 服务令牌；后台作业路径只用服务令牌（`sub` 运动员、`act` 服务、`scope`、≤10 分钟）。

## 决定

B，已实施：`application/auth/service_tokens.py::verify_service_token`（type/act/scope/TTL 校验）、`presentation/auth/bearer.py::get_current_athlete_from_headers`；`presentation/auth/deps.py` 提取 `athlete_from_access_token`，Cookie 路径同时开始拒绝 refresh 令牌。

## 后果

正面：身份只能来自可验证的令牌。负面：Agent 服务需要持有 `JWT_SECRET`（校验用户令牌）与独立的 `AGENT_SERVICE_SECRET`（签发服务令牌）。后续：Phase 1 的 MCP 中间件消费这两处。
