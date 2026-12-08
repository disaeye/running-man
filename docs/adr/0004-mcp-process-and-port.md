# ADR-0004 · MCP Server 的进程形态与端口

状态：采纳   日期：2026-12-03   复审：2027-03-03

> 独立 MCP 进程与端口 `31007` 仍是已采纳决定；下文 `systemd unit` 是容器化前的表述，Compose 私有网络拓扑见文末 2026-12-08 补记（已关闭 Q17）。

## 背景

物理设计要求在数据服务外层套 MCP。可选挂载到 FastAPI 进程或独立进程。

## 选项

- A 挂载到 `main:app`：MCP 端点进入 OpenAPI 导出范围，与高 QPS 报表共用事件循环。
- B 独立入口 `mcp_main.py`、独立 unit `running-man-mcp.service`、端口 31007。

## 决定

B；`stateless_http=True` 使 api-server 横向扩展无会话亲和。端口 31005–31009 预留给 Agent/MCP（`docs/agent/04-repository-structure.md`）。

## 后果

正面：故障隔离、独立发版、`release_check.py` 可分别记录契约哈希。负面：多一个进程（约 80–120 MB）。后续：Phase 1 实现 `presentation/mcp/`。

## 补记（2026-12-08）· Compose 容器网络模型（关闭 Q17）

生产环境已全面采用 Docker Compose（`compose.yaml`），正式取代上文 `systemd unit` 表述：

- **生产 `compose.yaml`**：`mcp` 服务在容器内监听 `0.0.0.0:31007`，**不向宿主机发布 `ports:`**，OpenResty 与宿主机外部网卡均不可达；同网段内的 `agent-api` 与 `agent-worker` 经 Compose 私有网络 DNS 访问 `MCP_URL=http://mcp:31007/mcp`（且将 `mcp` 加入各服务 `NO_PROXY`）。
- **开发与本机调试**：`compose.dev.yaml` 可按需发布 `127.0.0.1:31007:31007` 供本机调试；非容器本地直跑沿用 `127.0.0.1:31007`。
