# ADR-0002 · 向量检索与全文检索的宿主

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

知识库与情景记忆需要向量相似度检索。2026-12-03 在测试库核实：老集群为 PostgreSQL 18.6（`aarch64-unknown-linux-musl`，即 1Panel 管理的 Alpine 容器），`pg_available_extensions` 只有 `pg_trgm` 1.6，没有 `vector`；执行 `CREATE EXTENSION vector` 得到 `FeatureNotSupported`——扩展文件不在容器内，不是权限问题。`pg_search`（BM25）与 `zhparser` 同样不存在。

## 选项

- A 换老容器的镜像：对生产库容器的一次维护操作（备份 + 短暂停机）。
- A' 自建 Alpine + pgvector 镜像：自制镜像要自己维护，PG 小版本升级需重编。
- B 独立容器只给 Agent 用：数据服务的库仍在没有 pgvector 的老集群。
- C 暂不换：PG 数组暴力余弦 + `pg_trgm`，pgvector 留作替换点。
- D 外部向量库：物理设计已否决（500 万块以内 PG 足够）。

## 决定

所有者决定：老容器不动；新建 Docker Compose 起一个带 pgvector 的新 PG，所有服务的库都迁过去。落地为 `infra/docker/compose.yaml`（`pgvector/pgvector:pg18`，仅监听 `127.0.0.1:5433`，`wind_runner` 角色与两个库由 `init/01-app-role.sh` 建好）与 `scripts/postgres_migrate.py`（dump / restore / test-db / verify / switch），运行手册在 `docs/postgres-migration.md`。Agent 的 `running_man_agent` 库将来也建在这个集群里。全文检索用已启用的 `pg_trgm`（中文按字符三元组命中子串）+ 向量融合排序，BM25 推迟。

## 后果

正面：一个集群承载全部服务，pgvector 可用，CI 同步改为 `pgvector/pgvector:pg18`；老容器在线保留作为回滚。负面：主机多一个容器（约 450 MB 镜像；数据 restore 后 234 MB），切换需要停 API 与定时同步约一分钟；restore 改变了引用动作的触发顺序，暴露出 `milestones.phase_id` 级联缺失——已由迁移 `c9d4e6f8a0b1` 修正。后续：观察数日后在 1Panel 退役老容器。

> **2026-12-07 注记**：文中的 `infra/docker/compose.yaml` 与 `infra/docker/.env` 已由仓库根目录的 `compose.db.yaml` 与 `.env` 取代（`make db-up` 启动，外部卷 `running-man_postgres-data` 不随 `down -v` 删除）；决策本身不变。
