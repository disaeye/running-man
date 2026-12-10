# 运动智能体分层设计文档（OMG MDA 四层框架 v2.0）

> **[部分实现 · 含待修补与验收项]** 本目录以 **OMG MDA（模型驱动架构）**组织业务、逻辑、技术与代码映射。设计定稿不代表功能已部署；Python Phase 0 已补输入校验、草案间并发与回执，仍待全路径约束和身份隔离（见 [04-code.md](04-code.md) 与 [11-roadmap.md](../agent/11-roadmap.md)），Agent/MCP 与控制面按路线图分期实现。已确认但待实施的跨服务密钥隔离和并发协议见 [ADR-0010](../adr/0010-service-token-key-isolation.md)、[ADR-0011](../adr/0011-plan-concurrency-and-hitl-reconciliation.md) 及 [待决问题](../agent/12-open-questions.md)。

## 分层演进索引

| MDA 层级 | 文档 | 唯一关注点 | 颗粒度红线 | 当前状态 |
| :--- | :--- | :--- | :--- | :--- |
| **L1｜CIM**<br>计算无关模型 | [01-cim.md](01-cim.md) | **纯业务本质**：世界状态、四类完备信号、双平面分权、6 条不变量与反例验证 | 禁止出现软件架构、技术栈、通信协议或存储概念 | 已定稿 |
| **L2｜PIM**<br>平台无关模型 | [02-pim.md](02-pim.md) | **纯逻辑设计**：Anthropic 运行时解耦三原语（`Session`/`Harness`/`Environment`）、领域逻辑实体、双写分权与能力端口 | 禁止绑定具体语言、SDK、数据库或厂商产品 | 已定稿 |
| **L3｜PSM**<br>平台相关模型 | [03-psm.md](03-psm.md) | **技术架构映射**：服务拓扑、端口与代理、TS/Python 技术选型、存储与协议映射（结合 ADR 0001–0009，网络细节待决） | 不展开到单文件实现细节 | 已定稿 |
| **L4｜Code**<br>实现模型 | [04-code.md](04-code.md) | **工程代码落地**：Phase 0 已落地清单、时间信号作业映射、Phase 1–3 目录拓扑与门禁验收标准 | 只做工程落盘，不反向修改上层业务与逻辑约束 | 实施基准 |

## 分层纪律

1. **单一理论标尺**：严格遵循 OMG MDA 四层切分；不将特定领域的记忆标签或框架概念（如 CoALA）混入通用元架构。
2. **PIM 纯正三原语**：逻辑层严格采用 Anthropic 运行时解耦模型（`Session` / `Harness` / `Environment`），业务规则外置为声明式策略，不把领域安全网关硬编码为推理内核组件。
3. **术语中立性**：全系列文档统一使用**运动智能体（Sports Agent）**表达智能体角色，不使用拟人化“教练”概念。
4. **不变量向下硬约束**：CIM 与 PIM 固化的分权、防覆盖、冷知识隔离与双写权威边界对所有下层构成硬约束。

## 与仓库工程文档的分工

- **OMG MDA（本目录）**：回答“为什么这样分层（CIM/PIM）”以及“业务语义如何精确映射到已选定技术栈（PSM/Code）”。
- **架构决策记录（[docs/adr/](../adr/0001-queue-lock-and-bus.md)）**：记录已采纳决策（0001–0009，含 0005/0009 警示补记）以及已采纳、待实施的 ADR（[0010](../adr/0010-service-token-key-isolation.md)、[0011](../adr/0011-plan-concurrency-and-hitl-reconciliation.md)）；未拍板项不得标为已采纳。
- **工程实施手册（[docs/agent/](../agent/README.md)）**：记录表结构细节、并发与对账协议、接口契约字段、门禁脚本与分期路线图（以 [11-roadmap.md](../agent/11-roadmap.md) 为准）。
