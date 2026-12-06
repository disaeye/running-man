# ADR-0004 · MCP Server 的进程形态与端口

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

物理设计要求在数据服务外层套 MCP。可选挂载到 FastAPI 进程或独立进程。

## 选项

- A 挂载到 `main:app`：MCP 端点进入 OpenAPI 导出范围，与高 QPS 报表共用事件循环。
- B 独立入口 `mcp_main.py`、独立 unit `running-man-mcp.service`、端口 31007。

## 决定

B；`stateless_http=True` 使 api-server 横向扩展无会话亲和。端口 31005–31009 预留给 Agent/MCP（`docs/agent/04-repository-structure.md`）。

## 后果

正面：故障隔离、独立发版、`release_check.py` 可分别记录契约哈希。负面：多一个进程（约 80–120 MB）。后续：Phase 1 实现 `presentation/mcp/`，新增 unit 需经所有者确认。
