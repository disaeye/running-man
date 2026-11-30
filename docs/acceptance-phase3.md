# 第三阶段验收记录：外部同步、前端与数据运维

所有场景都在真实 PostgreSQL 上运行；门禁命令为 python3 scripts/run_gates.py，结果为 24 项通过、0 失败。

| 场景 | 真实数据库测试 | 断言要点 |
| --- | --- | --- |
| 同步取消 | tests/integration/test_sync_jobs.py::test_cancel_stops_the_job_at_the_next_boundary | 取消请求在下一阶段边界生效，终态为 cancelled，后续阶段不再运行 |
| 掉进程 | tests/integration/test_sync_jobs.py::test_startup_sweep_retires_abandoned_jobs | 启动清扫把遗留任务标为 failed 并写明原因，集成行同步为 failed |
| 断开清空 | tests/integration/test_clear_and_strength_invalidation.py、tests/integration/test_wellness_ownership.py | 清来源整体原子，入队失败全部回滚；另一来源与另一运动员零变更；手工健康值保留 |
| 换账号 | tests/integration/test_sync_job_outcomes.py | 旧连接代次的任务在下一边界终止且不写新连接的状态；新任务携带新代次 |
| 部分成功 | tests/integration/test_sync_job_outcomes.py::test_item_failures_end_the_job_as_partial | 有单项失败时终态为 partial，错误带阶段标签 |
| 分型重试 | tests/integration/test_sync_job_retry.py | 只重试该错误类型的失败项，单条与空目标均正确 |
| Webhook 重领 | tests/integration/test_webhook_reclaim.py | 失败或忙的投递保持 pending，下一次投递重新领取并完成 |
| 来源身份 | tests/integration/test_sync_activity_identity.py | 上游时间更正保留本地 ID；对账删除需窗口未触顶且单条确认 404 |
| 账户删除 | tests/integration/test_account_deletion.py | 删除后所有带 athlete_id 的基表零残留，另一账户零变更 |
| 归档往返 | tests/integration/test_archive_round_trip.py | 归档后恢复的行与原行一致 |
| 发布记录 | tests/test_release_check.py | 清单含 API 版本、Alembic head、客户端契约哈希与派生算法版本 |
| 前端失效 | apps/web/features/data/lib/data-completion.test.ts | 首页聚合键随同步与重算完成刷新；退出清理账户本地草稿与缓存 |

CI 工作流以目标分支的 OpenAPI 作为兼容基线，校验生成客户端，显式设置测试库 DSN，并启用跨页 Playwright 冒烟任务；scripts/verify_ci_workflow.py 对 ci.yml 的检查输出为 ok。
