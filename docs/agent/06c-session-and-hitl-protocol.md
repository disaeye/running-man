# 06c · TS Agent 服务：Fencing 租约、流重试、HITL 对账与删号传播

> **[Phase 1–3 已实现]** 本文描述的会话排他租约（`lock_epoch` + `lock_owner`）、幂等键重放与孤儿恢复、跨库 `committing` CAS 与 Python 权威回执/截止收口，以及账户删除事务清除与墓碑防复活均已落地（见 `acceptance-agent-phase1.md` / `phase2.md`）。

## 1. 会话排他租约与 Fencing Epoch（Phase 1 · `runtime/session-hydration.ts`）

为防止持有过期租约的僵死节点（GC 停顿/网络分区/崩溃恢复）覆盖新节点状态或误释放后继者租约，`agent_sessions` 增设单调递增 `lock_epoch BIGINT NOT NULL DEFAULT 0`：

```sql
-- acquire：仅当无锁或锁已过期时抢占，并原子递增 lock_epoch（同一 owner 过期重入也获得新 epoch）
UPDATE agent_sessions
SET lock_owner = $2,
    lock_epoch = lock_epoch + 1,
    lock_expires_at = now() + interval '60 seconds'
WHERE session_id = $1 AND user_id = $3
  AND (lock_expires_at IS NULL OR lock_expires_at < now())
RETURNING session_id, lock_owner, lock_epoch, lock_expires_at;

-- renew / release：强制带 lock_owner + lock_epoch 执行 CAS；返回空行即已被接管，须立即中止本地运行
UPDATE agent_sessions
SET lock_expires_at = now() + interval '60 seconds'
WHERE session_id = $1 AND lock_owner = $2 AND lock_epoch = $3 AND lock_expires_at > now()
RETURNING lock_epoch;
```

- **接口契约**：`SessionLock` 为 `acquire(id, userId, owner): Promise<SessionLease | null>`、`renew(lease): Promise<boolean>`、`release(lease): Promise<boolean>`。
- **Fencing 写校验**：`agent_messages`、`agent_runs` 检查点与结束态、`summary_text`、草案暂存等副作用均须先锁定同一个会话行，再校验 `user_id`、`lock_owner`、`lock_epoch` 及 `lock_expires_at > clock_timestamp()`，并在同一事务内写入；裸查询不构成 fencing。释放也用带主体、owner、epoch 的条件更新。事务保持短小，提交前不得调用远端；终态落库后才发 `done`。

## 2. 流重试、消息幂等键、预算与恢复协议（Phase 1）

`POST /v1/chat` 必须携带客户端生成的 `client_message_id`（UUID 幂等键）。入站消息在**调用模型前**先落盘：

1. **前置持久化**：校验账户未被墓碑标记（见 §4）且抢占 `SessionLease` 后，在事务内按 `UNIQUE(session_id, client_message_id)` 插入入站用户消息，并创建/查询关联的 `agent_runs` 记录（初始状态 `accepted` → `running`，记录 `budget_json`、`spent_json` 与 `lock_epoch`）。
2. **重复请求 / 断线重连判定**：
   - 若 `(session_id, client_message_id)` 对应运行已达终态（`produced` / `blocked`），直接重放已落盘的助手消息、`ui_card_json` 与 `hitl_request`，**不再触发模型推理**。
   - 若对应运行仍持有未过期租约且状态为 `running`，返回 `409 SESSION_BUSY`。
   - 同一幂等键但内容摘要不同返回 `CONFLICT`，不重放。`cancelled` / `failed` 是终态；`awaiting_input` 需要新的、显式绑定等待点的用户答复，不靠重发旧消息恢复。
   - 租约失效后的非终态运行取得新 `lock_epoch` 后，从已提交的检查点恢复；核对主体、输入摘要、相关输入版本与预算。模型调用前持久化预算预留，未知结果不得退还后重跑。副作用调用使用稳定操作 ID；已有回执可继续，结果不明则查询权威状态，不能盲目重放或假定成功。重新连接时前端丢弃该轮未确认的部分正文，再按消息 ID 重建；已存草案卡刷新当前状态。

## 3. 跨库 HITL 状态 CAS 与权威回执对账（Phase 2 · `capabilities/hitl-drafts.ts`）

Agent 库 `plan_drafts` 与 Python 库 `plan_revisions` 跨库无分布式事务。冻结版本化字节串，绑定 `user_id、goal_id、draft_id、scope、changes、baseline、user_requested_event_ids、expires_at`，对这些确切字节取 `payload_sha256`；Python 验签后对同一字节串验哈希再解析，禁止各端重序列化后比较。客户端只回传 `draft_id`、决议和所见哈希，不提交变更内容。Phase 2 还需定义由受控确认入口签发的短时、限定受众的一次性授权，绑定主体、草案哈希、决议 ID 与提交截止；Python 消费时按决议 ID 关联权威结果，不把内部摘要当成授权。

| 当前态 | 触发条件 / CAS 守卫 | 下一状态 | 胜者与对账动作 |
|---|---|---|---|
| `pending` | 用户 `approve`（CAS：主体、`status='pending' AND expires_at > clock_timestamp() AND payload_sha256=$hash`） | `committing` | 同事务保存批准事实、决议 ID 与待提交意图；提交后才可发起 Python 请求。过期作业不再直接改状态。 |
| `committing` | `commit_plan_draft` 返回成功 | `applied` | 落盘 `revision_id` 与完整 `warnings[]`；推送 `hitl_resolved{applied, revision_id}` |
| `committing` | Python 返回持久化的 `not_applied` 决议 | `expired` | 记录原因（`STALE` / `CONFLICT` / `DEADLINE` 等）；透传违规项，修改必须新建草案。SSE 不带 `revision_id`。 |
| `committing` | 调用超时、5xx、进程重启、暂时查无回执 | 保持 `committing` | 用同一授权/决议 ID 查询或重试。超过截止仍先调用权威收口端口；只读查无记录不是终态。 |
| `pending` | 用户 `reject`（CAS：`status='pending' AND expires_at > now()`） | `rejected` | 记录拒绝；未签发提交授权。 |
| `pending` | 过期作业（CAS：`status='pending' AND expires_at <= now()`） | `expired` | 仅未进入 `committing` 者可直接过期；不带 `revision_id`。 |

- **权威终态互斥（待实现）**：Python 的提交与截止收口必须拿同一决议锁，在同一事务查询既有终态；有 `applied` 就返回原回执，有 `not_applied` 就拒绝迟到写入。无终态时，仅在权威时钟未过提交截止且通过全部校验才落库；截止收口写入持久 `not_applied`，并禁止之后再次写课。规则失败时回滚课表写入所用的保存点，在同一个外围事务且仍持有决议锁时持久化否定结果；不能在释放锁之后另起事务补写。已过期的提交凭据不能发起新写，但独立授权的只读查询和截止收口不依赖它续期。Agent 端 CAS 同时绑定决议 ID；长期未收口则告警，不猜测状态。
- **故障验收**：覆盖批准与过期同时触发、第一次查询无记录但先前请求随后提交、截止收口后迟到请求、已提交后断线、重复投递与旧事件乱序。`plan_committed` 是对账唤醒信号，不能代替校验权威回执；其他计划事件也仅触发权威重读，用当前基线判断是否失效，不能按接收顺序覆盖状态或作废更新草案。

## 4. 账户删除传播、持久 ACK 与防复活（Phase 1 · `jobs/account-purger.ts`）

因 Phase 1 即持久化 `agent_sessions`、`agent_messages` 与 `agent_runs`，账户删除**必须提前至 Phase 1**：

1. **持久 ACK 前先完成清除与墓碑**：`/internal/events` 收到 `account_deleted` 时，**在单个本地事务内**完成：① 写入 `deleted_accounts(user_id, deleted_at)` 墓碑（无健康/对话 PII）；② 删除该 `user_id` 全部 `agent_sessions`、`agent_messages`、`agent_runs`、`inbound_events`（及 Phase 2+ 表 `user_preferences`、`user_memories`、`user_memory_vectors`、`plan_drafts`、`proactive_deliveries`、`agent_evals`）；③ 将在途未完成 `agent_runs` 置为强制取消/清零并撤销租约。**事务提交成功后才向 Python Outbox 返回 200 ACK**（确保 Python 仅在 Agent 持久清库与落墓碑后才删除 `account_deleted` 外箱行）。
2. **取消在途作业与防复活（Anti-Resurrection）**：
   - 删除与所有个人数据写入使用同一用户级事务锁，先获取锁、再用新语句检查墓碑；所有会话、任务入队/回写、事件落库路径都遵循此顺序，且用户锁先于会话锁。单纯 `NOT EXISTS` 不能阻止另一事务先检查再写入。队列只存必要引用；清除队列副本，并让已经取出的任务在外发前重新校验、回写时受事务锁保护。
   - 墓碑是最小个人标识，不含健康数据或对话，不等于匿名数据。恢复备份必须先重放独立保留的删除账本，验证后才开放写入；墓碑保留覆盖备份、队列与重放窗口。运行中 SSE/外部请求尽力取消，不能撤回已送至供应商的数据。
3. **接收与失败语义**：以原始请求体验 HMAC、核对头与体 `event_id`；普通事实先持久化去重记录和处理意图再 2xx，状态消费失败可重跑，触达限额不参与 ACK。删除重复请求以已提交墓碑为幂等成功；必须监控未确认删除的年龄、重试和死信并可对账补投。未接通消费端不得接受带持久化的真实对话。验收含删除与迟到写入、ACK 丢失、停机恢复与备份恢复。
4. **外部服务与备份保留边界**：已发送至外部模型/嵌入供应商的请求受供应商零留存（ZDR）/协议留存期约束，数据库物理备份/WAL 与不含正文的 OTel 遥测受各自轮转 TTL 约束，均无法由应用级联即时回溯抹除（见 [09 §9.6](09-extensibility.md) 与 [Q23](12-open-questions.md)）。
