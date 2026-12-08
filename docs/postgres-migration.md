# PostgreSQL 迁移运行手册：从 1Panel 容器到 compose 集群

决策见 `docs/adr/0002-vector-store-host.md`。要点：老容器不动，新建 `compose.db.yaml`
（`pgvector/pgvector:pg18`，仅监听 `127.0.0.1:5433`，`make db-up` 启动），所有服务的库迁过去，再切流量。

## 现状

| | 老集群 | 新集群 |
|---|---|---|
| 容器 | `1Panel-postgresql-2bm6`（`postgres:18.6-alpine`，1Panel 管理，`/opt/1panel/apps/postgresql/`） | compose 服务 `postgres`（`compose.db.yaml`，外部命名卷 `running-man_postgres-data`，`down -v` 不会删） |
| 主机端口 | `5432`，绑在 `0.0.0.0` | `5433`，只绑 `127.0.0.1` |
| 超级用户 | `disaeye` | `postgres`（密码在根目录 `.env` 的 `POSTGRES_PASSWORD`，文件 `0600`，仅容器内 socket 使用） |
| 应用角色 | `wind_runner`（非超级用户） | `wind_runner`（非超级用户，密码与 `apps/api/.env` 一致，由 `infra/postgres/init/01-app-role.sh` 建好） |
| `pgvector` | 无（Alpine 镜像不含扩展文件，`CREATE EXTENSION` 报 `FeatureNotSupported`） | 有 |
| 数据 | `wind_runner` 516 MB（膨胀）、`wind_runner_test` 31 MB | restore 后 234 MB / 同测试库 |

其他角色（`disaeye`、`running`）与库 `running` 不属于本项目，不迁。

## 事实与坑

- **主机没有任何 PostgreSQL 客户端工具**（无 `pg_dump`/`psql`）。所有导出、导入、校验都在容器内经本地 socket 完成（trust 认证，命令行不出现密码）。`scripts/backup.sh` 在这台主机上跑不起来，备份用：
  `docker compose -f compose.db.yaml exec -T postgres pg_dump -U wind_runner wind_runner | gzip > backups/backup_$(date -u +%Y%m%d_%H%M%S).sql.gz`
- **迁移链不能在空库上从零重放**：`d8e9f0a1b2c3` 给 `training_calendar.deleted_by` 加约束时该列尚不存在（由 fresh-schema 路径先建）。新库只能从老库 dump/restore 得到。
- **测试库必须原样搬**：套件依赖 `sport_definitions`、`metric_definitions`、`source_definitions`、`exercise_library` 等参考行，它们不在任何迁移里。只克隆结构会让 60 多个用例外键失败。
- **restore 会改变引用动作的触发顺序**：`DELETE FROM athletes` 经 `goals → milestones`（CASCADE）和 `goals → training_phases`（CASCADE）两路级联，而 `milestones.phase_id` 原来是 NO ACTION。老集群碰巧先触发级联再检查，新集群反过来——同一账户删除在生产上也会失败（当时恰好没有同时有 phase 和 milestone 的运动员）。迁移 `c9d4e6f8a0b1` 把该外键改为 `ON DELETE CASCADE`，`tests/integration/test_account_deletion.py` 现在会种这条链。
- **alembic 回落到 `apps/api/.env` 就是生产库**：`tests/db/test_migration_003.py` 曾用未覆盖的 `DATABASE_URL` 跑 `alembic upgrade head`，每跑一次 pytest 就把生产库升到 head（2026-12-03 两条 Phase 0 迁移与 `c9d4e6f8a0b1` 落到老生产库都是它）。现在测试显式指向测试库，且 `alembic/env.py` 在 pytest 进程里拒绝 `.env` 回落（`test_dotenv_fallback_is_refused_under_pytest`）。
- 新集群里 `wind_runner_test` 由 `wind_runner` 拥有，`public` 归 `pg_database_owner`，建表权限天然具备；`docs/operations.md` 里那条 `GRANT CREATE` 只对老集群有意义。

## 脚本：`scripts/postgres_migrate.py`

只用标准库，`python3` 直接跑；所有库访问经 `sudo -n docker exec`（免密 sudo）。

| 命令 | 做什么 |
|---|---|
| `dump` | 老容器 `wind_runner` → `backups/postgres_migrate/wind_runner-<utc>.sql.gz` |
| `restore [file]` | 最新 dump → 新容器（删库重建），随后 `alembic upgrade head` |
| `test-db` | 老容器 `wind_runner_test` → 新容器（删库重建、原样恢复），随后 `alembic upgrade head` |
| `verify` | 新旧逐表精确行数、`alembic_version`、扩展；新库必须在 head |
| `all` | dump + restore + test-db + verify |
| `switch` | 预览 `apps/api/.env` 的改动；`--apply` 写入并留 `.env.before-pg-switch`，`--revert` 还原 |

容器名可用 `OLD_PG_CONTAINER` 覆盖。2026-12-03 演练：dump 8.0 MB、全流程 30 秒、`verify: identical`，完整 pytest 套件在新集群 1219 通过。

## 切换步骤

```bash
# 0. 一次性：起容器（已启动则跳过），确认健康
make db-up                                   # 确保外部卷存在并启动 compose.db.yaml
docker compose -f compose.db.yaml ps

# 1. 停写入方（API 与定时同步），保证最终 dump 与老库一致
systemctl --user stop running-man-auto-sync.timer running-man-auto-sync.service running-man-api.service

# 2. 最终迁移 + 校验（必须 identical）
python3 scripts/postgres_migrate.py all

# 3. 切环境变量并重启（重启即加载当前工作区代码——这是 Phase 0 上线）
python3 scripts/postgres_migrate.py switch --apply
systemctl --user start running-man-api.service running-man-auto-sync.timer

# 4. 冒烟
curl -fsS http://127.0.0.1:31001/openapi.json >/dev/null && echo "api ok"
curl -fsS http://127.0.0.1:31000/ >/dev/null && echo "web ok"  # 或运行 make smoke
```

## 回滚与收尾

- 回滚：`systemctl --user stop running-man-api.service` → `python3 scripts/postgres_migrate.py switch --revert` → start。老容器一直在线，数据停在切换时刻；切换后写入新库的数据需手工回灌。
- 回滚不能撤销已加载的新代码：如需同时回退代码，另按 git 处理。
- 收尾（观察数日后）：`systemctl` 无关；直接在 1Panel 里停止/删除老容器，或在确认备份后 `docker rm`。删除前先做一次最终备份。
- 新库的 `alembic` 版本比老库多一条（`c9d4e6f8a0b1`），这是预期的；`verify` 只要求新库在 head。
