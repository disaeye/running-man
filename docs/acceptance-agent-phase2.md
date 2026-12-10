# Phase 2 Agent 验收与发布基线

> **状态**：Phase 2（2A / 2B / 2C）代码与本地集成验证已落地（见 `make check`、`make test-agent`、`make test-web` 及 Python 测试）；生产镜像部署与线上流量验收单独核验。

## 1. Phase 2A：导入式知识库 RAG 与引用先验

- **契约与表**：`contracts/agent/v1/knowledge.yaml`、`apps/agent/migrations/004_knowledge_base.sql`（`knowledge_sources`、`knowledge_chunks`、`embedding_profiles`、`knowledge_chunk_vectors_1536` / `knowledge_chunk_vectors_3072`）。
- **混合检索与输出前核验**：`apps/agent/src/capabilities/rag-search.ts`、`apps/agent/src/capabilities/citation-grounding.ts`、`apps/agent/src/capabilities/knowledge-ingest.ts`；`search_sports_kb` 纳入工具面，`sourcingRequired` 轮次输出前校验引用存在、未撤回并附 `sources` 卡片，缺证据或源撤回时保守降级。
- **管理控制面**：`apps/web/features/agent-console/KnowledgeTab.tsx`、`KnowledgeRecallPanel.tsx` 支持手工导入、分块预览、源撤回、重索引及实时召回调试。
- **验证**：`apps/agent/tests/knowledge-rag.test.ts`、`apps/agent/tests/citation-grounding.test.ts`。

## 2. Phase 2B：长期记忆双写分权与后台提炼

- **契约与表**：`apps/agent/migrations/005_memory_and_jobs.sql`（`user_preferences`、`user_memories`、`user_memory_vectors`、`agent_background_jobs`）。
- **双写分权与隔离**：`apps/agent/src/store/memories.ts`、`preferences.ts`、`queue.ts`；`StandingProfile`（长期档案）仅可由 Agent 提议 `proposed` 并由用户确认生效，`ExperienceNote`（经验笔记）支持按权限受控更新；全部查询与提炼受 `deleted_accounts` 墓碑与 `lock_epoch` 保护，严禁进入公共知识索引（I7/I8）。
- **后台作业与前端**：`memory-extractor.ts`、`session-compactor.ts`、`jobs/worker-runtime.ts`；Web `apps/web/features/memory/{MemoryWorkspace,PreferenceEditor,MemoryList,MemoryEmptyState}.tsx` 挂载于 `/me?section=memory`。
- **验证**：`apps/agent/tests/memory-and-jobs.test.ts`。

## 3. Phase 2C：R1/R2/R3 并发地基与 HITL 草案全闭环

- **Python 数据域（R1–R3）**：`application/plan/proposal_materializer.py`（确定性物化）、`plan_lock.py` + `tests/test_plan_concurrency.py`（全写路径运动员级串行锁定）、`draft_resolution.py` + `presentation/mcp/internal_plan.py`（`committing` 授权绑定、`payload_sha256` 一致性、权威回执 `/internal/plan/receipt/{draft_id}` 与截止收口 `/internal/plan/settle-deadline`）、`presentation/mcp/tools/validate_plan.py` 与 `record_rpe.py`（RPE 显式澄清）。
- **Agent 与 Web HITL**：`apps/agent/migrations/006_hitl_drafts.sql`、`store/plan-drafts.ts`、`capabilities/hitl-drafts.ts`、`hitl-reconciler.ts`、`gateway/draft-routes.ts`、`gateway/internal-events.ts`（`plan_manually_changed` / `plan_adjustment_*` / `plan_committed` 必达消费）；Web `apps/web/features/agent/HitlDraftCard.tsx`（固定 `resolution_id` 幂等重试确认/拒绝并跳转 `/plan`）。
- **验证**：`apps/agent/tests/hitl-drafts.test.ts`、`apps/web/features/agent/HitlDraftCard.test.tsx`、`apps/api/tests/test_proposal_materialization.py`、`apps/api/tests/test_plan_concurrency.py`、`apps/api/tests/test_draft_resolution.py`、`apps/api/tests/mcp/`、`apps/api/tests/api/test_agent_proxy.py`。
