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

## 安全警示与待修补补记（2026-12-09）

> **警示**：保留上述历史决策记录，但**不得将现行 Phase 0 实现视为安全完成**。以下两个结构性漏洞已确认存在，跨服务集成（Phase 1/2）上线前须按 [ADR-0010](0010-service-token-key-isolation.md) 完成改造与验收：

1. **`JWT_SECRET` 职责混用**：现行 `apps/api/src/infrastructure/integrations/crypto.py` 直接以 `JWT_SECRET` 的 SHA-256 摘要作为 AES-GCM 密钥解密 `user_integrations` 第三方集成凭据，而 `domain/auth/tokens.py` 同时用它签发用户 `access_token` / `refresh_token`。将 `JWT_SECRET` 下发给 `apps/agent` 会使 Agent 节点被攻破时同时泄露用户令牌伪造能力与集成凭据解密能力。
2. **共享对称 HS256 伪造风险**：`api`、`agent`、`mcp` 共持同一对称密钥 `AGENT_SERVICE_SECRET` 时，任一持钥方（如被攻破的 `agent`）均可伪造任意 `act`（含冒充 `api-server`）、任意 `sub` 与任意高危 `scope`（含 `mcp:plan:commit`、`agent:admin:write`）。此外，现行 `application/auth/service_tokens.py::verify_service_token` 尚未校验 `iss`、`aud` 与高危操作 `jti`。

在 [ADR-0010](0010-service-token-key-isolation.md) 完成代码改造与测试验收前，不得声称跨服务身份安全边界已关闭。
