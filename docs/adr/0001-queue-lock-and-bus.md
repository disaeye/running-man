# ADR-0001 · 队列、会话锁与跨节点总线

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

物理设计 §2–3 要求 Redis + BullMQ 承接会话锁、Steering 路由与后台作业。本主机 3.7 GB 内存（`apps/web/next.config.js` 注释），已运行 FastAPI、Next.js 与 PostgreSQL 18 容器；主机上没有 Redis，历史快照 `docs/archive/product-gap-analysis.md` 已记录「引入前需确认主机资源与运维方式」。

## 选项

- A Redis + BullMQ：物理设计原案；新增常驻服务。
- B pg-boss（队列）+ `agent_sessions` 租约列（锁）+ PG `LISTEN/NOTIFY`（总线）：零新基础设施。
- C 跳过队列，全部同步执行：不可接受，Phase 2 的记忆抽取与压缩需要异步。

## 决定

B。业务代码只依赖 `Queue`、`SessionLock`、`SteeringBus` 三个接口，A 作为接口后的可替换实现保留。

## 后果

正面：无新服务、无新备份目标；单节点与多节点都成立。负面：队列负载落在 Agent 专属库；生态小于 BullMQ。后续：Phase 1 脚手架落地三个接口；若延迟或吞吐证明需要 Redis，只替换实现。
