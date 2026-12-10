# Phase 3 Agent 验收与发布基线

> **状态**：Phase 3（3.1 / 3.2 / 3.3 / 3.4）代码、真实 PostgreSQL 并发集成测试及自动化门禁已落地；离线 Promptfoo 实网模型评测与生产镜像上线由发布流与夜间评测作业单独核验。

## 1. Phase 3.1：主动教练触达、Pacing 隔离与原子防复活

- **契约与迁移**：`contracts/agent/v1/pacing.yaml` → 生成 `apps/agent/src/generated/pacing.ts`；`007_phase3_proactive_and_evals.sql`（`proactive_deliveries`、`agent_runtime_config.pacing_json`）；`008_queue_dedupe_and_atomicity.sql`（`agent_background_jobs.dedupe_key` 与两个部分唯一索引）。
- **删号—入队原子锁协议与统一入队语义（`06c §4`）**：`PgJobQueue.enqueue()` 与 `enqueueIfNotPending()` 统一返回 `EnqueueOutcome`（`{ queued, status, jobId, alreadyPending }`）；凡带 `athleteId` 均在同一事务内获取 `acquireAthleteSharedLock` 并复核 `isAccountDeleted`，与 `purgeAccountInTx` 的排他锁串行互斥，彻底阻断删号与入队竞态复活。
- **事件去重与终态重试约定**：`008` 对 `(job_name, dedupe_key)` 建立**全状态永久唯一索引**；若 `plan_committed` 触发的 `hitl-reconciler` 或其他事件作业失败进入终态，重投相同事件会被静默冲突跳过（返回 `already_pending`），恢复**必须**通过 `retryJob`（`POST /admin/jobs/{job_id}/retry`）原地重置原任务。
- **频控与事实隔离**：`apps/agent/src/store/pacing-policy.ts`（及 `gateway/pacing.ts`）强制静默时段 `[22, 7]`、每日上限 `<= 2`、最小间隔、价值分过滤；`FACT_EVENT_TYPES`（`account_deleted`、`plan_committed`、`plan_manually_changed`、`plan_adjustment_applied`、`plan_adjustment_rejected`）走 `internal-events.ts` 单事务消费（带 `dedupe_key = 'event:<eventId>'`），永不经过频控丢弃。
- **能力与端点**：`capabilities/proactive-coach.ts`（命中墓碑零写入退出、`ON CONFLICT` 幂等）与 `GET /v1/proactive`（`AgentWorkspace.tsx` 侧栏展示主动提醒）。

## 2. Phase 3.2：CIM 第 4 类时间推进信号（Horizon Evaluator）

- **Python 数据域与 Worker 端口**：`apps/api/src/domain/workout/horizon_signals.py`（`missed_session`、`sync_stale`、`race_countdown`，基于近 72h 数据新鲜度区分「设备未同步」与「真实漏练」）、`infrastructure/repositories/horizon.py`、`application/events/horizon_service.py`、`presentation/mcp/internal_horizon.py`（限 `agent-worker` 身份访问 `/internal/horizon/{athletes,signals,validate-proposal}`）。
- **单事务幂等与每小时巡检**：`horizon-evaluator.ts` 在单事务内持运动员共享锁完成入站落库、`proactive-coach` 入队（`dedupeKey: "event:<eventId>"`）与置 `processed`，崩溃恢复或并发扫盘不重复入队；`scheduler.ts` 默认每 **60 分钟**（支持 `AGENT_HORIZON_INTERVAL_MS`）以部分唯一索引 `ON CONFLICT DO NOTHING` 原子触发 `horizon-evaluator`。

## 3. Phase 3.3：跨节点 Steering、长周期排课、部署拓扑与运维台

- **部署拓扑说明**：单机 Compose 默认通过 `agent-api` 启用 `AGENT_INLINE_WORKER=1` 运行内联队列与周期调度（`compose.yaml` 无独立 `agent-worker` 容器，契合 3.7 GB 内存预算）；多节点独立 Worker 扩展时可设 `AGENT_INLINE_WORKER=0` 并单独运行 `apps/agent/src/entries/worker.ts`。
- **跨节点纠偏与长周期排课**：`SteeringBus`（PG `LISTEN/NOTIFY`）+ `gateway/steer-route.ts`；`macro-planner.ts` + `scheduler.ts::createWorkerProposalSessionFactory`（以 `agent-worker` 签名调用 `/internal/horizon/validate-proposal` 生成待确认草案）。
- **管理面运维**：`gateway/admin-ops.ts`（`POST /admin/jobs/trigger`、`/admin/jobs/{job_id}/retry` 将单例冲突 `23505` 映射为 409、`/admin/events/{event_id}/replay`）与 Web `JobsEventsTab.tsx` / `PacingPolicySection.tsx`。

## 4. Phase 3.4：规则型抽样筛查、黄金基线与夜间 CI

- **规则型在线筛查（`eval-sampler.ts`）**：按 `AGENT_EVAL_INTERVAL_MS`（默认 60 分钟）从已完成运行抽取至多 20 条记录执行**轻量确定性元数据筛查**（`dimensions_json.screening_mode = "deterministic_rules"`：是否调用工具、无错误护栏终态、是否检索知识库、`<= 30s` 耗时，低分 `< 0.75` 标记 `golden_candidate`），仅用于控制台队列审校，**不作为语义引用正确性、模型裁判或 PIM 无模型实效结论**。
- **离线基线与真库门禁**：`evals/baseline.json`、`evals/golden/{redline,coaching-cases}.yaml`、`evals/promptfooconfig.yaml`、`scripts/check_eval_baseline.py`、`scripts/release_check.py` 与 `.github/workflows/nightly.yml` `agent-evals`。
- **真实 PG 与单测验证**：宿主机可通过 `make test-agent-pg`（默认连接 `.env` 对应的 `127.0.0.1:5433/running_man_agent_test`，而非容器内域名 `postgres`），与 CI `agent` 作业（`pgvector/pgvector:pg18`）共同执行 `tests/pg-concurrency.integration.test.ts`（删号与入队互斥、Horizon 崩溃/并发、多节点原子入队、`retryJob` 409 与事件去重终态恢复），配合 `phase3-*.test.ts`、`agent-http-contract.test.ts`、`Phase3ConsoleTabs.test.tsx` 与 Python `test_horizon_signals.py` / `test_internal_horizon.py`（`127.0.0.1:5433/wind_runner_test`）。
