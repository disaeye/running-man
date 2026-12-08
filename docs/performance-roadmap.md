# Running Man 性能演进：单机、零新增容器

本页是性能 goal 的执行参照；发布前汇总见[七维验收账本](performance-results.md)。原始蓝图为 `perf_100x_blueprint.md`（Antigravity 调研工件）；本页按当前代码、已有实测与用户确认过的边界重排优先级。原蓝图中未复测的毫秒数和周数是探索假设，不是承诺，也不能作为发布验收证据。

## 边界与衡量方法

- 不改宿主机 OpenResty、systemd、系统依赖、Docker 配置或缓存；不用宿主机 tmpfs 新起 PostgreSQL，不增 Valkey、PgBouncer、测试或其他容器。继续使用现有 `api`、`web`、`jobs`、`postgres`。生产只用不可变镜像；未经另行授权不迁移生产、不重启、不清理生产数据、不创建数据库/角色、不对生产压测，也不触碰 5432 退役库。
- 环境允许时用现有隔离测试库 `wind_runner_test`，明确校验 DSN 和 `current_database()`；测试数据回滚或由夹具清理。需要空库迁移演练、镜像构建或移动端浏览器而当前没有合规环境的，记录阻塞，不绕过。现有 Docker/CI 能力需单独确认。
- 运行时预算按仓库配置：API/Web 各 1 GiB，Jobs 256 MiB，PG 512 MiB。不能用 Python 分配量或单进程 RSS 代替容器峰值；记录测量范围、连接配额、磁盘、WAL、锁等待和失败率。现状运行值未知时标明。
- 分开测开发热反馈、初始/增量构建、全量测试/受影响测试、冷/暖/失效静态门禁、数据库计划和 HTTP/浏览器、后台最终可见及远程同步。固定提交、输入、输出质量、并发、版本、缓存/连接状态与网络条件；报告样本数、P50/P95/P99（尾部无足够样本不报）、错误率及资源峰值。并发链不能用阶段 P99 相加；首屏概览与完整数据不是同工作量；热命中不能代替回源，不能把跨层加速相乘。
- ≥100× 是高放大场景的验证目标。用相同工作量下前后结果证明；达不到时记录实测收益、不可消减部分和最小可行后续方案，不造数字或降低质量门槛。现有 schema、数据契约、API/权限、Design System 4.0、图表无障碍和 LOC 门禁保持有效。

## 已有工作：核验后记账，不重做

测量归档：基于 `acf80d2` 的工作区改动，Python 3.12.15、Node 24.21.0。数据库数据为同机现有 `wind_runner_test` 中的回滚合成样本；没有生产部署、迁移或压测。没有整站冷/暖尾延迟或容器峰值证据，不从下列微基准外推。

| 实现与回归 | 证据和口径 |
| --- | --- |
| [上传 COPY](../apps/api/src/infrastructure/repositories/activity_sql.py)，[事务/覆盖/空流回归](../apps/api/tests/integration/test_upload_invalidation.py) | 1,000 行、3 轮交替、逐轮回滚：中位 1,228.4 → 25.2 ms，48.7×，只测写入，新的测量包含规范化校验。183 s 为历史行级触发器值，不作为对照。Binary COPY 仅在复测值得时再做。 |
| [上传海拔](../apps/api/src/presentation/api/_upload_helpers.py)，[GPX/缺值/范围回归](../apps/api/tests/parsing/test_upload_altitude.py) | 已校验海拔独立流、零值与缺失值的区分；属于正确性修复，不计倍率。 |
| [图表取值](../apps/web/features/activity/lib/stream-time-lookup.ts)，[取值等价](../apps/web/features/activity/lib/stream-time-lookup.test.ts)与[无障碍回归](../apps/web/features/activity/components/StreamMiniChart.test.tsx) | 5 万个有序点，20 次预热、200 次纯查找，校验和一致，803 → 1.69 ms（含建索引）。只代表该函数，不代表浏览器帧或页面。 |
| [重算轮询](../apps/web/features/data/hooks/useRecomputeStatus.ts)，[时钟和状态回归](../apps/web/features/data/hooks/useRecomputeStatus.test.tsx) | 空闲 2 s → 30 s（稳定可见标签页的定时频率降低 15×，不含焦点等触发）；活跃仍为 2 s，仍会发现后台任务。 |
| [对比度门禁](../scripts/check_contrast.py)，[扫描自测](../scripts/check_contrast_selftest.py) | 3 轮交替收集，中位 3.37 → 2.15 s；完整发现列表和基线输出一致。不是 `make check` 全程。 |
| [首页 VO₂max](../apps/api/src/infrastructure/repositories/wellness.py)，[日期/空值/账户隔离回归](../apps/api/tests/integration/test_home_vo2max.py) | 在迁移头函数定义下与原序列查询逐值一致（边界日期、他人隔离、注册表门控）；同输出暖态 7 轮交替中位 8.36 → 1.70 ms。隔离库现存函数文本早于迁移头（读 `activity_summary`、不投影 VO₂max），差分在回滚事务内安装迁移头实际安装的文本（`w9x0y1z2a3b4` 再应用手动 weight/soreness 覆盖）；未据此判断生产。 |
| 门禁 | 1272 项后端广域回归通过（按名排除 7 个会 TRUNCATE 隔离库的夹具文件与既有挂起的 test_pool.py）、前端全量 333 项、`make check` 通过；未运行容器化全量后端/浏览器发布审计。原有非性能改动保持不变。 |

## 已完成：Vitest 按实际依赖分流 + setup 惰性导入

**分流（已落地，按实际依赖而非后缀）。** `vitest.config.ts` 默认 `node`，需要 DOM 的测试在首行用 `// @vitest-environment jsdom` 自己声明。57 个文件里 **11 个需要 DOM**（9 个 `.tsx` + **2 个 `.ts`**——`StrengthWorkoutEditorParts.test.ts`、`data-completion.test.ts` 都调 `render`），按后缀分流会漏掉这 2 个。**Vitest 4.1.9 已移除 `environmentMatchGlobs`**（蓝图建议的方案不可用，配置会被静默忽略，导致 40 个 `document is not defined`），控制注释是官方替代。

**setup 惰性导入（已落地）。** `vitest.setup.ts` 顶部 4 行无条件 import（`vitest-canvas-mock`、`jest-dom`、`@testing-library/react`）即使纯 node 测试也要付 **~250 ms/文件**。改为 `if (typeof window !== "undefined")` 内动态 `await import`，node 下真正空操作；加 `export {}` 使顶层 await 合法。

**等价全量计时（59 文件 / 331 用例全过，暖态）：**

| 指标 | 基线 | 分流+惰性 setup |
| --- | --- | --- |
| `environment`（jsdom） | 59.19 s | **14.78 s（−75%）** |
| `setup` | 13.53 s | **4.48–6.87 s（−49% 到 −67%）** |
| 总耗时 | 35.97 s | 23.97–27.79 s |

**诚实结论：总耗时只降 ~25%，没到蓝图说的 4–5 s。** 瓶颈已从 jsdom 转移到 `transform`/`import`（并行 worker 累积），再往下需要 `happy-dom` 或 Vite 转换缓存，属 P1。**正确性验证**：331 用例全过；两个探针直接确认 jest-dom matchers（`toBeInTheDocument`、`toHaveTextContent`）和 canvas mock 在 jsdom 下仍生效，而非仅「碰巧没用到」。LSP 在扫描时生成的瞬态 `pi-lens-seed-*.test.tsx` 曾被 Vitest 遍历撞上导致一次假失败，复跑消失，非代码问题。

## 已完成：开发启动的 SQLAlchemy 惰性导入；镜像构建不可测

**SQLAlchemy 惰性导入（已落地）。** `infrastructure/db/__init__.py:3` 在包初始化时急切 `from sqlalchemy.orm import DeclarativeBase`，而 SQLAlchemy **只有 ORM 模型和 Alembic 需要**——运行时所有 repo 走 raw psycopg，从不碰它。实测 `import infrastructure.db.pool` 单独就会加载 SQLAlchemy（**250 ms**），纯浪费。改为 PEP 562 模块级 `__getattr__` 惰性解析 `Base`，首次访问时才创建并缓存（保证 13 个 `models/*.py` 和 Alembic `env.py` 共享同一 `MetaData`）。效果：`import infrastructure.db.pool` 不再加载 SQLAlchemy；`import main` 冷启动 **2.0–2.1 s → 1.68–1.78 s**。验证：`Base` 两次解析是同一对象、模型共享 metadata；**21 个 schema/迁移测试全过**（含 `test_alembic_upgrade_head_succeeds`），ruff/mypy/LOC 通过。`-X importtime` 的剩余热点是 `fastapi.openapi.models`（115 ms，框架自身）和 `presentation.api.activities`（self 68 ms），前者不可控，后者需路由懒加载，属 P1。

**既有挂起（非本改动引入）。** `tests/infrastructure/test_pool.py` 的 3 个测试通过但 pytest 进程不退出（`timeout 124`）。A/B 对照确认 HEAD 上**同样挂起**，是 `AsyncConnectionPool` 后台 worker 未清理的既有问题，与 SQLAlchemy 导入时机无关。

**镜像构建（不可测，明确标注）。** 当前用户不在 `docker` 组，`/var/run/docker.sock` 返回 `permission denied`，所以 BuildKit 缓存、`output: "standalone"`、`COPY --chown` 层去重、Turbopack 文件缓存**均无法实测**。蓝图里 web 1.89 GB→330 MB、api 863 MB→410 MB 等数字是 `docker history` 的历史读数，不是本轮证据。需要 Docker 权限或 CI 环境才能验证，本任务未改任何 Dockerfile/compose 配置（符合「不改部署」）。

## P2 工程：保留全量门禁，使用已有快速反馈

- **Watch / TIA。** Vitest 4.1.9 的临时两文件试验：watch 首次通过 0.97 s；修改依赖到预期失败 0.35 s；还原到通过 0.35 s。仓库内 `vitest related --run features/activity/hooks/useActivityStreams.ts --maxWorkers=2`：1 文件 / 3 用例，14.19 s；同一工作区 `vitest run --maxWorkers=2`：59 文件 / 333 用例，34.99 s。单次且有并行测量干扰，工作量不同，不能算等价加速；依赖图不能担保动态发现和全局配置覆盖，只用于编辑器反馈。
- **验证缓存。** 按仓库命令用 ESLint `--cache-strategy content --max-warnings=0` 在临时副本上冷跑、重复、插入未使用变量：7.55 / 4.86 / 2.41 s，退出码 0 / 0 / 1。证实源内容变更未被缓存吞掉，未验证各类跨文件解析、环境与配置失效；不推广为全量验证 DAG 缓存。
- **契约生成。** 临时副本用 `npm run api:generate`，同输入两轮全部 384 文件内容哈希一致（4.55 / 3.55 s），修改流接口 summary 再全量生成（2.39 s），仅 activities endpoint 和全局 barrel 两个哈希变化。`tags-split` 是输出布局，不是增量；单 Orval project 同时共享模型和 barrel，删改 tag/引用的失效账未证明，不引入缓存跳过生成。正式 `api:check` 保留。
- **薄镜像不采用。** API 已分依赖、runtime、test 层；Web runtime 仍拷贝完整 `node_modules`。没有获准的镜像构建运行环境，未做冷/暖镜像或 `standalone` A/B，也不改 Dockerfile。AST 热替、Zygote、常驻 daemon 无额外收益证据，不实现。

## P2 运行时：不切换读取，不执行归档或清理

- **页快照、SSE、Service Worker：暂不采用。** 暖态 75 ms 是首页服务端，不是浏览器指标；现有轮询已按活跃度降频。本轮未测出足以支撑新推送或离线层的负载。若重启实验，先在隔离环境记录页面首屏、常开连接和重连峰值；推送按用户鉴权、登出断连，丢事件后重新拉取当前状态并保留轮询回退；离线层先限公开静态资源，不缓存私有 API，验证跨账户/登出/版本更新再扩围。快照也须按账户和版本隔离，失败回源。
- **归档：不启用。** [归档脚本](../scripts/archive_old_streams.py)处理活动摘要，不是原始遥测；[恢复脚本](../scripts/restore_archive.py)按活动 ID 操作。`wind_runner_test` 的回滚临时表探针显示：源行 1,100 m、同键归档只有 1,000 m 时，键存在检查仍判定可删。现有单行往返用例不覆盖这种变更。隔离库观测到约 414 万流点但仅 4 条计算 run，不能据此外推生产增长。发布指针存在删除级联，不能按 run 年龄直接删。未来须先限定账户及完整键、校验内容与引用、明确保留窗并评估锁、WAL、磁盘，随后做独立备份及隔离恢复演练；验证正确前不切读、不 detach、不删。没有运行归档 CLI，也没有修改已有测试数据。

## 已完成：Rust 原生算核原型对照；距离输出一致，未采纳

**合规构建路径（已验证，修正蓝图）。** 蓝图说宿主机缺 `rustc`/`cargo`，**实测两者已预装**（`rustc 1.99.0`，`aarch64-unknown-linux-gnu`），能在 **`--offline` 下 0.53 s 编译出 470 KB 独立二进制**，不需网络、不需安装。但 `maturin` 不存在，Docker 不可用——所以 **PyO3 集成不合规**（需新增依赖），本原型改用**独立进程 + 二进制文件交换**，不碰 FFI。

**热点选择与对照结果。** 选了 `pace_streams._distance_series` 的 speed 分支（梯形积分 + 30 s 间隙钳位），因为它有真实数值语义。测试向量由 **Python 生产函数**生成：3,600 样本、1 Hz、真实速度噪声、含 90 s 暂停（超过钳位）和随机丢包。

| 指标 | Python（生产函数，进程内） | Rust（独立进程，含 spawn+文件 I/O） |
| --- | --- | --- |
| 耗时 | 4.20 ms | 2.64 ms（纯算核估 <0.1 ms） |
| 累计距离逐位一致 | — | **True，0 处不匹配**（3,473 个有速样本） |
| 构建 | — | 0.53 s，470 KB，离线 |

**本样本的距离结果一致，不代表完整函数等价。** 探针未重建海拔/时间输出，也没有同口径 CPU/RSS 或 PyO3 集成数据，不能从 4.20 / 2.64 ms 宣称加速倍率。318 ms 是整段 Python 组装而非此核的独立耗时；现有证据优先支持减少 SQL 传输和重复工作，不采用原生替换。

**`fingerprint_inputs` 更值得但也不能动。** 拆分测量：`f"{v:.3f}"` 格式化 **1.270 ms（98%）**，`sha256` 仅 0.030 ms。Rust 确能把 165 ms 降到近零，但指纹值存进 `computation_runs.input_fingerprint`，`reusable_publication` 靠它判跳过——**换实现会改变指纹**，升级后所有运动员历史都被判「已变」，触发一次全量重算。这是一次性但可观察的契约变更，需单独审批；且 Rust 必须逐位复刻 Python 的 `.3f` 舍入/负零/特殊值语义，否则指纹永久不一致。本任务未动。

## 已完成：oxlint 等价性差分证明与 ESLint 不等价；tsgo/ty/xdist 需新增依赖未评估

**oxlint 1.66.0 差分。** 同一路径参数（`app features shared`）下，一次未带正式缓存参数的 ESLint 为 144.34 s，oxlint 默认 0.34 s。规则行为不同，不记等价倍率：

| oxlint 配置 | 耗时 | 与 ESLint 的差异 |
| --- | --- | --- |
| 默认规则 | 0.34 s | 多报 `shared/api/generated/model/*.zod.ts` 的 `no-useless-escape`（Orval 生成代码，当前 ESLint 配置未全局忽略该目录） |
| `-D shared/api/generated` | 0.16 s | **仍报生成文件**；`-D` 实为 `--deny`，不是忽略路径，不能用此运行推导 ignore 语义 |
| `--react-plugin --import-plugin` | 1.09 s | 多报 `unicorn/no-new-array`（`gps-simplify.ts:46`），ESLint 未启用该规则 |

**结论：不替换。** 默认规则的诊断已不同；未证明全量规则、跨文件语义或忽略范围相同。

**tsgo / ty / pyrefly / pytest-xdist——未评估，需新增依赖。** 四者都不在 `node_modules` 或 `.venv` 里，未为本轮安装工具或改依赖；它们没有本轮差分证据。蓝图对它们的毫秒数（tsgo 150–400 ms 等）是外部引用，不是本轮证据。

**并行测试隔离。** 没有 `xdist` 无法做进程级并行；`test_pool.py` 的既有 teardown 挂起（见 P0）也说明后台任务清理尚未隔离，贸然并行会放大。当前串行是安全的选择。

## 已完成：列式流编码已测；双写/回填/回滚因需改 schema 未采纳；精准同步已存在

**列式编码（已测，仅标准库）。** 蓝图的 `rm_col_v1_delta_zstd` 需要 `zstandard`，但它**不在依赖里**，新增依赖要过供应链审查。用 `struct`+`zlib` 在有真实噪声的 1h × 5 通道负载上复现：EAV JSON **2,338 KiB → 39 KiB，59× 更小**，编码 43 ms，与蓝图「1h 含噪约 25 KB」同量级（Zstd 会更小）。**精度**：唯一有损步是定点量化（scale=1000），最大绝对误差 **0.0005**（HR/配速/海拔/步频均为单位原生的 1e-3），整数层往返**精确**，输出字节**确定性**（可哈希作缓存键）。

**双写 / 回填 / 回滚——未验证，不切读。** 生产 schema 迁移未获授权；本轮只做编码探针，未在隔离库实现上述链路。39 KiB 是有损合成原型，对照是未压缩 JSON，未完整包含生产格式的时间轴、缺值和元数据，也不等于压缩 HTTP 字节、PG 占用或等价吞吐。以后先对照现有压缩传输与无损完整数据，再做有版本的格式、事务回填、生命周期和旧读回退。

**精准外部同步——已存在，蓝图诊断不成立。** 审计 `sync_streams.py:39` 有 `if not force and has_streams(...)` 跳过已有流；`sync_laps.py` 的 `activity_ids_in_window` 按窗口精准筛选，`upstream_activity_id` 做了账户隔离。蓝图说的「每次重拉 14 天全部 intervals」只剩 `sync_activity_intervals` 一处可能重复，但验证它必须对 Intervals.icu 发真实请求，合同禁止对外部系统压测，**不可测**。限流器 `AsyncTokenBucket`（5 req/s）是项目默认配置，不是已验证的官方配额；`client.py` 已正确处理 429/Retry-After。

## P1 页面契约：保留活动流读校验，未采用新 BFF 和首屏种子

**活动流读校验保留。** 18,000 行合成负载单项微基准：Zod 45.5 ms，另测 `JSON.parse` 13.6 ms；不是页面耗时，不将独立测量相加或推算占比。后端 Pydantic 验证不能覆盖浏览器实际收到的响应。撤回直接类型断言，仅保留稳定空数组，并在模块级复用原生成 schema 的数组包装。三个 hook 用例覆盖稳定引用、合法响应缺失坐标归一化以及不合法读响应不会流入图表。其他读/写校验不变。

**BFF——首页已经是 BFF，蓝图诊断错误。** 静态统计组件树：首页 `AthleteHomeView` 只挂 **1 个数据 hook**（`useAthleteHome` → 单一 `/home/summary` 聚合接口）。蓝图说首页有「4–12 路并发 API 请求」，实际是服务端聚合接口内部的 34 次 checkout（见 P0），不是浏览器侧。`/analysis` 确有 ~12 个独立请求，是 BFF 真正可能有价值的地方，但**当前没有运行中的隔离 app**（`perf_baseline.py` 需要它），无法实测 TTFB/LCP/TBT；蓝图给的 TBT 1678 ms 是 Lighthouse 历史读数，不是本轮证据。在没有基线的情况下做 BFF 是无测量支撑的架构改动，违反 P1 合同「每项架构改动有剩余瓶颈」的前提，故未采纳。

**首屏种子 / 图表适配——同上，无基线不动。** 首屏种子（RSC/SWR fallback）需要先测出 CSR 水合确实是最慢段，而首页只有 1 个请求，瀑布不成立。图表侧（`groupStreams` 记忆化、二分 `valueAt`、轮询降频）已在 P0 落地并有回归；Canvas2D/Worker 属 P2 范畴，且需交互、滚动、断线恢复测量后才选。

## 已完成：启动清扫重叠修复；投影表与版本缓存经测量未采纳

**重叠修复（已落地）。** `sweep_abandoned()` 原用字面量 `"TRUE"` 无条件失败所有活跃任务，而它在 `api` lifespan 每次启动时调用——所以 `api` 每次重启都会把 `jobs` 容器正在跑的同步误杀（P0 已用最小复现确认）。根因是同步**并非**完全迁到 `jobs`：`api` 仍保留 3 处手动触发的 `run_sync_job`。修复：`queued` 和 `running` 均仅在心跳或创建时间过期时清扫，避免误杀其他进程刚创建但尚未启动的 queued；定时同步扫描前也清理过期任务。执行者接管以 `queued` 为条件，进度与终态只写 `running` 行，检查点发现被清扫即回滚并以 superseded 收尾；每运动员+来源的会话级咨询锁让替代任务等旧执行者停下后再开始（等待上限 300 秒），重试路径共用该锁，每 20 个活动上报一次心跳（intervals 阶段仅在单活动成功后计数；连续 10 次 30 s 客户端超时会触及 300 s 清扫窗，旧执行者仍在检查点安全停下，只是存活判定风险）。顺手把 `_fail_active` 的 f-string 拼 SQL 改为 psycopg `sql.SQL` 安全组合。新增 `test_startup_sweep_spares_a_running_job_with_a_fresh_heartbeat`，**突变测试确认**（恢复 `TRUE` 后测试变红）；原有 7 个 sync_jobs 测试不变，新鲜 queued/运行心跳保留，旧 queued 和过期运行任务可清扫；心跳仍是超时近似，不是所有权租约。

**发布投影表——未采纳，读路径不是瓶颈。** 蓝图说 `current_daily_facts` 的 `DISTINCT ON` + `OR` 会「阻断下推、每次读扫排序全部历史 run」，需建 `published_daily_load` / `published_activity_facts` 投影表。实测（60 场 + 3 次重算累积 3,283 条事实）：PMC 60 天范围读 **13.87 ms**，活动 `list_by_range`（三重自连接）**16.05 ms**。暖态首页 75 ms（见 P0）。建投影要改 schema、走生命周期门禁、加写放大，收益是从 14 ms 降到可能 2 ms——对 75 ms 的页面不是瓶颈，不值得。**这与 P0 的三重自连接结论一致**：蓝图的查询诊断在小/中规模上不成立。

**PG 版本缓存 / Valkey——未采纳，收益小于一致性风险。** `p0-query` 已测首页暖态 75 ms、池等待中位 9 ms。加一层版本化缓存要把延迟从 75 ms 压到可能 20 ms，但引入「版本丢通知 / 重连后读到旧值 / 读后写」三类一致性风险，且需要改 schema 存版本源。在当前规模下不划算。若将来读路径成为瓶颈，应以 **PG `LISTEN/NOTIFY` + 进程内 L1** 起步，而非新增 Valkey 容器（符合「无新增基础设施」）。

**Worker 所有权。** 当前保持单 worker；`claim_next` 使用 `FOR UPDATE SKIP LOCKED` 和 token 来隔离队列完成状态，但这本身不证明过期 worker 的计算发布、同步 outbox 等副作用均被隔离。增加 worker 前仍须验证全链所有权、进程缓存、超时恢复及总连接预算。

## 已完成：HTTP 中间件冗余移除；序列化切换已测量但未采纳

**中间件冗余（已移除）。** `ApiVersionHeaderMiddleware` 是一个 `BaseHTTPMiddleware`，唯一作用是盖 `X-API-Version` 章；而外层纯 ASGI 的 `ErrorHandlingMiddleware` 在 `send_with_ids` 里已用 `setdefault` 做了同一件事。用 `TestClient` 做 A/B（3,000 次/轮，4 轮交替）：移除后每请求省 **220 µs（10.4%）**，且 `X-API-Version` 在正常/500/404 三条路径上全部保留。`main.py` 和 `test_error_envelope.py` 同步只保留 `ErrorHandlingMiddleware`；24 个版本头/错误信封测试全过。`BaseHTTPMiddleware` 的成本来自每请求创建 anyio task group 和流包装，这与蓝图诊断一致。

**序列化（已测量，未采纳）。** 活动流 `get_streams` 走 FastAPI 默认路径（逐行 `model_validate` → `jsonable_encoder` → stdlib `json.dumps`），在 18,000 行（1h × 5 通道）上实测 **455 ms / 2062 KiB**。pydantic 自带的 `TypeAdapter.dump_json`（Rust 内核，已在依赖里）只需 **31 ms**，**14.5×**，且**不需要新增依赖**——蓝图建议的 `orjson`/`msgspec` 边际收益很小，还要过供应链审查。但**未采纳**：`dump_json` 把时间戳从 `+00:00` 输出为 `Z`，语义相同但**字符串不同**，是可观察的 API 输出变化，会影响 OpenAPI 示例和任何依赖精确字符串的客户端。前端 Zod（`zod.iso.datetime({offset: true})`）实测两种格式都接受，所以不会破坏校验，但契约变更需单独审批。建议作为 P1 的 BFF/流改造一并评估。

## 已测量并否定三个蓝图方向：首页与活动查询

对首页聚合 `get_home_summary` 和活动读取 `ActivityReadRepo` 做了执行计划、扇出和池等待的实测，**三个蓝图建议的优化方向都被数据否定**，因此本任务未改生产代码。

**1. 三重自连接合并——会慢一倍，不采纳。** `list_by_range` 对 `current_activity_facts` 做三次 `LEFT JOIN`。蓝图说这很贵，应合并为单次聚合。实测（203 场活动、12,831 条事实、3 次重算累积，12 轮交替）：三重自连接中位 **6.75 ms**，改成 `LATERAL jsonb_object_agg` 后 **13.26 ms**。PG 优化器对三个同视图 join 的处理远好于逐行聚合。

**2. 「21 个任务击穿 max_size=15」——错误诊断。** 实测首页单次请求：34 次 pool checkout，但**峰值并发只有 8–14，始终低于 15**。蓝图把任务数当成了连接数。暖态首页只需 **75 ms**，不是蓝图推算的 1,200–3,500 ms。

**3. 提高 `min_size` 预热连接——无效，不采纳。** 池等待的真实根因是**冷启动建连**而非槽位耗尽：第 1 次请求等待中位 70 ms，随池变暖降到 9 ms。但把 `min_size` 从 2 提到 12 后，首次请求等待仍为 73 ms（264 vs 239 ms）——`open=False` 的池是懒建的，`min_size` 只把建连成本从「按需」挪到「首次借出」，没有消除它。真正的预热需要 lifespan 里 `await pool.wait()`，会拖慢启动，是另一个权衡。PG 配额不是约束（`max_connections=100`，当前用 11）。

**SQL 扇出实测（首页）：** 34 次 checkout，4 次 `conn.execute`（其余走 cursor）。首页本身在暖态是健康的；真正的成本在重算链（见上方基准），不在读路径。

## 已完成：维护死引用修复、重叠与内存复核

**死引用（已修复）。** `scripts/maintain_database.py:122` 导入的 `run_stale_computations` 在仓库里从未存在，`stale-recompute` 的非 dry-run 路径一执行就 `ImportError`。现有测试只测 `--dry-run`，而 dry-run 在导入之前就 return，所以从未触发。已改为调用真实存在的 `recompute_after_activity_change`，并新增 `test_stale_recompute_real_pass_imports_and_runs_the_chain` 直接走导入路径；突变测试确认（恢复死引用后测试变红）。`jobs.py` 只调用 `partitions` 和 `stale-audit`，不调用 `stale-recompute`，所以生产调度没踩到，但手动运行会直接崩溃。

**任务重叠（历史复现，后续已修复）。** `SyncJobRepo.sweep_abandoned()` 用字面量 `"TRUE"` 无条件把所有 `queued`/`running` 任务标记失败，而它在 `api` 的 lifespan 每次启动时被调用。最小复现：一个心跳仅 1 秒、正在 `jobs` 容器运行的任务，被 `api` 重启清扫为 `failed`。根因是同步**并非**完全迁到 `jobs`——`api` 的 `presentation/api/integrations.py` 还保留 3 处手动触发的 `run_sync_job`，所以「本进程遗留的任务」和「别的容器正在跑的任务」必须区分。注释「No sync executor survives a restart」只在旧架构下成立。`sync_job_records.py` 会更新 `heartbeat_at`；当前启动和定时清扫已改用 300 秒过期条件，不再直接清扫新鲜 queued/running。心跳只能近似判断存活，不能证明任务所有权。

**Jobs 内存（已在基准中测出，本任务未改）。** 见下方重算链基准：20 场活动峰值 RSS 174→327 MiB，超过 `jobs` 256 MiB 预算；`gc.collect()` 后三轮趋平、`tracemalloc` 存活 0.0 MiB，说明是单轮工作集而非泄漏。`jobs.py` 本身是三个子进程顺序拉起、共享一个初始延迟，容器层面的峰值需要 cgroup 数据，当前约束下**不可测**（无 Docker 权限，不新增容器）。

**上传分段计时（已具备）。** `scripts/bench_recompute.py` 把整链和各阶段分开计时；上传语句段由 `test_upload_invalidation.py` 的 COPY 对照覆盖（1,000 行 1,228→25 ms）。HTTP 与「最终可见」是两个不同边界，前者需要运行中的隔离 app，当前**不可测**。

## 已落地：受校验保护的 PMC 追加切片

独立审计指出，仅清理脏范围并不能算首个增量。现已让 worker 将 claim 时的最早脏日传给 PMC；仅在旧完整发布存在、时区/版本及历史 TSS 指纹匹配、范围严格晚于旧末日、事实数/形状和完整性摘要匹配时复制前缀。复制结果再次核对摘要，任何不确定情况走全量。新 run 仍保存并发布**完整**数据；历史 CTL/ATL、ACWR 状态仍从头轻量重放，不把事实写入或输入扫描称为增量。701 天加 1 天、6 轮交替完整发布中位 **1054.95 → 605.92 ms（约 1.74×）**，所有事实等价；摘要覆盖全部复制字段，窗口末日按 UTC 取日期；不代表整个重算。更多测试、队列与数据健康 SQL 执行计划口径见[验收账本](performance-results.md)。

## 历史探索：不改 schema 的活动流增量未采纳

对「新增一场、已有 20 场」做了逐步计时，结论是**在不改 schema、不改数值结果的前提下，增量路径的收益有限**，因此本任务未改生产代码。

| 步骤 | 耗时 | 占比 | 可否不改 schema 减量 |
| --- | --- | --- | --- |
| `pace_streams` SQL 传输 144,000 行 | 1,090 ms | 77% of pace_streams | 否——行数由历史数据决定 |
| `pace_streams` Python 组装 | 318 ms | 23% | 小，重构复杂度高 |
| `_metric_samples`（HR 流） | 565 ms | — | 否——同上 |
| `fingerprint_inputs` 哈希 | 165 ms | — | 可，但会改变指纹 |
| `_insert_facts` | 69 ms | — | — |

**被否定的三个方向及原因：**

1. **「在读取前短路」不可行。** 指纹必须包含流摘要（`fingerprint_inputs` 的文档注释说明：只记 `has_pace_streams` 布尔值曾导致 GPS 修正被静默忽略）。而「新增一场」时指纹必然变，skip 路径根本不会走。之前在路线图里写的「读取前短路」结论是错的，已在此更正。
2. **「按活动选指标减传输」不成立。** FIT 文件会同时写 `distance` 和 `speed`（`fit_sample_metrics`），所以两者确实可能并存，不能假设只用其一。
3. **「SQL 预聚合摘要」会改变数值结果。** `pace_streams` 的输出被原样送进 NGP/GAP 和指纹，逐样本序列不能预聚合。

**真正能减量的方案属于 P1：** 按活动缓存流摘要（需改 schema，走 schema 生命周期门禁），这样新增 1 场只需读 1 场的流而非全部 21 场。这是后续 `p1-query-workers` 的候选，不在本任务范围。

**当时该探索只交付回退安全网，未实现活动流增量；后续已另行实现上文的 PMC 追加切片。** 审查现有测试后发现，合同要求的回退场景（删除、清空重导、时区变化、发布失败、空结果重发、阈值变化、ACWR 尾部传播）已有测试覆盖；**唯一缺失的是算法版本升级**：版本变化后，即使输入字节不变，也不能复用旧版本的发布结果。新增 `test_algorithm_version_bump_recomputes_despite_unchanged_input` 守住 `reusable_publication` 的 `algorithm_version` 谓词，并用突变测试验证（去掉该谓词后测试变红）。这正是以后做「按活动缓存摘要」的安全网。13 个相关测试全过，ruff/mypy/LOC/diff 通过。

## 已完成：无丢失的脏范围消费与有界上传范围

**脏范围消费**（`recompute_jobs.py`）：claim 记录 `dirty_id` 高水位；完成以 token 和 generation 在队列行锁内决议，只有当前代成功才消费该高水位。写入者在同一事务按「先队列、后账本」的锁顺序推进 generation，即使范围去重、ID 未变，也不能被旧任务消费。六个专门用例（含同范围去重、失败重试、过期租约和跨账户）通过。

**有界上传范围**（`activity_sql.py`、`upload.py`、`activity_models.py`）：upsert SQL 在同一条语句里返回新旧两个本地日，`record_upload` 用它们算出有界范围，不再默认写无界。生产路径因此少一次数据库往返；`UploadRow` 与 `ActivitySyncStats` 移到 `activity_models.py`，让 `activity.py` 回到 250 LOC 以内。

开发中真实数据库测试抓到了两个 SQL 可见性 bug（`RETURNING` 看不到 join 表），均已修复；mock 测试的 fake 仓库也跟上了新的 `UploadRow` 契约。相关 44 个测试全过，ruff/mypy/LOC/diff 通过。未改 schema，未部署。

## 重算链基准：约 500 场历史 + 新增一场

工具：`scripts/bench_recompute.py`（种子与计时拆在 `bench_recompute_seed.py`）。它原样调用生产 `recompute_after_activity_change`，从外部包裹各阶段计时，只在 `wind_runner_test` 上跑，结束后删除运动员。**实际只跑了 20 场**：单进程 RSS 高水位已超过 `jobs` 256 MiB 参考预算，因此没有继续向 500 场加压；没有实测 500 场容器峰值。所有数字来自一次运行，没有重复样本，不能当尾延迟。

| 场景 | 整链耗时 | 关键阶段 | 峰值 RSS |
| --- | --- | --- | --- |
| 冷启动（20 场首次） | 6.0 s | activity_load 2.75 s；classification 2.06 s；pmc 0.61 s；physiology 0.55 s | 174.5 MiB（种子后 65.6） |
| 暖（历史未变） | 4.4 s | activity_load **2.09 s 但结果为 skipped**；classification **2.15 s 且无跳过机制** | 253.4 MiB |
| 新增一场 | 5.8 s | activity_load 2.82 s；classification 2.19 s | 326.8 MiB |

结论（均来自上述运行）：

1. **新增一场仍重读全部历史流。** 两轮成功写入只差 6 条活动事实（120 → 126）；这表明重复工作显著，但现有计时不足以精确断言其中 93% 的归因。
2. **`activity_load` 的 `prepare()` 在检查指纹之前就读完全部流并构建嵌套字典**，所以暖轮虽然正确 `skipped`，仍花 2.09 s。读取前短路需要等价、事务化的输入版本或摘要；现有证据不支持直接绕过。
3. **`classification` 没有任何跳过或增量机制**，每轮都全量重算，是稳定的第二大成本。
4. **内存峰值由单轮工作集决定，不是跨轮泄漏。** `gc.collect()` 后三轮仅 144 → 150 → 154 MiB 趋平，`tracemalloc` 显示轮末存活分配为 0.0 MiB。第一轮从 66 → 144 MiB 的约 80 MiB 增量在 `close_pool()` 后不回落（153 → 153），是 glibc 保留的堆页；cgroup 仍计入，所以容器预算下真实存在。按 20 场约 80 MiB 工作集线性外推，500 场约 2 GiB，与 256 MiB 硬限不符。

该样本将后续工作指向按活动减量和分类候选缩小；不能把算法替换或跨轮泄漏归为已证实根因。

## P0：先测对，再删掉确定的重复工作

| 执行单元 | 代码抓手和出口 |
| --- | --- |
| 可重复基准 | 改进 `scripts/perf_baseline.py`（输出实际 TTFB、每次状态、超时/样本有效性、可选隔离目标与真实页面路径），修正 `scripts/bench_pmc.py` 已删 `daily_load` 基线；给上传、重算和主要 SQL 留可复跑的合成工作负载。先测新增 1 场、已有约 500 场历史的排队、流读取、计算、发布与内存。先小规模，受限则停止并记录。 |
| 上传与任务串行化 | 在等价输入下用更大但安全的样本复核 COPY；`apps/api/scripts/jobs.py` 与 `maintain_database.py` 先查现有重任务重叠和死引用，拆分对照；有界内存/并发，理由充分才合并进程。线程卸载先测事件循环等待；不把线程数当纯 Python 吞吐倍数。 |
| 安全失效消费 | `record_upload()` 当前故意写无界范围，以覆盖旧/新日期。盘点同步、上传、删除、阈值、时区各写入者；只有日期范围能证明才细化。依照 `derived_dirty_ranges.py`、`recompute_jobs.py` 的锁顺序、generation 和 claim token 设计快照及确认；不直接按 athlete 清空。测试同范围新写入、并发、更换 lease、失败重试和旧任务完成。 |
| 首个增量计算 | 优先活动追加或独立分类等可证明安全的切片。`recompute.py` 和 `pmc_facts.py` 对照全量/增量，旧结果未变部分不丢，删除/历史改值/阈值/时区/算法升级走安全回退。PMC 不只接 CTL/ATL，还验证 ACWR、预热长度、零负荷日期和历史传播。旧完整发布指针不能直接指向稀疏 run。先试运行或对照，不擅自切换生产。 |
| 查询止血 | 从 `home_summary.py`、`activity_reads.py`、`data_quality_streams.py`、`physiology.py` 与事实视图抓 SQL 计数、池等待及 `EXPLAIN`。先合并真实重复读、补安全的 UTC 粗界（保留本地日语义）、保留 run 兼容分支及索引密度；视图改写、覆盖/部分索引、prepare/pipeline/只读池与 PG 参数均做前后对照，不批量盲加。PG 参数只出建议和证据，不执行生产变更。 |
| HTTP 和前端止血 | 维持单 worker；评估冗余 ASGI 中间件、真实分段耗时、可裁剪字段、序列化、压缩和条件请求。保持 API 版本头、错误、访问控制和完整导出。图表复测帧、请求、字节；只删已证实的冗余校验，不把移除唯一的 Zod 校验叫去重。 |
| 工程闭环 | 重复 `import main`、ORM 导入、类型检查图、重生成输入和测试环境分别测；清理兼容性可证的慢路径。Vitest 按实际 Node/DOM 使用分流、用假时钟；pytest 去无谓连接和子进程前，首先保证绝不回落到业务库，保留真实生产 bcrypt 参数测试。OpenAPI/静态扫描和设计浏览器共享数据时保持所有规则。 |
| 镜像与构建 | 评估 Web standalone、Docker 忽略、BuildKit/Turbopack 缓存、API `COPY --chown` 和运行/迁移依赖；冷/热分开测。禁用重复类型门禁只有当前置等价验证可证明才可行。此处不运行 `make up` 或 prune。 |

## P1：只有瓶颈实测和正确性足以支持才改变架构

- **投影/缓存/并发**：复用 `published_metric_results` 的发布语义，按证据只做需要的活动、日负荷、质量/分析或首页投影，计入写放大和回填。新 schema 要可逆，更新 ORM 与 lifecycle/catalog 门禁，不在 `activity_summary` 加派生列。缓存仅现有 API 内有界 L1；PG 事务化版本源及 `LISTEN/NOTIFY` 仅作失效提示，处理断线、遗漏通知、读后写和权限。API 增 worker 前先处理 lifespan 中 abandoned-job 清扫、队列及 outbox 的单实例所有权，核实 PG 总连接预算。
- **传输/页面**：比较窄 BFF、RSC/SWR 首屏种子、指定活动分类、最新健康值和分级流。视图仍能查看完整数据、导出和异常；保留 ChartFrame、十字线、数据摘要和键盘/触屏。Canvas/Worker 和 SSE 均须通过交互、滚动、断线恢复与认证测量后才选。开放新路由不改变原契约。运行时代理差异须测 auth cookie、上传、webhook 和仅 web 直连路径；无必要不替换。
- **流存储/外部同步**：先测代表性 FIT/GPX/TCX 和低/高噪遥测的文本/列式、全量/预览。定义可读版本、缺失值、时间/单位/精度、哈希及回退；写入 EAV 和 blob 的事务一致性、回填检查点、附加磁盘成本须有证据后才切读。先去重复下载或精确同步，HTTP 并发必须有界且遵守 429/Retry-After；5 req/s 是项目默认令牌桶，不是已验证的官方配额。
- **工具与测试**：Orval 纯 TS 迁移保留生成漂移检查及必要读/写校验；以等价项目图和规则比较 `tsgo`、`oxlint`、`ty`/`pyrefly`。改快反馈不替代全量正式门禁，动态依赖或工具行为不同要回退。并行测试须隔离数据库夹具、全局状态和文件；E2E 不用固定 sleep 代替就绪等待，不靠宿主机新建测试 PG/模板库。

## P2：把昂贵技术作为有退出条件的实验

- **本地数据上限**：用实测热点选择 FIT 解析或计算内核做 Rust/PyO3 `aarch64` 原型；不在宿主机装 Rust，构建只在授权的既有/CI 路径内。差分覆盖合法/坏样本、精度、重复与缺失时间、异常和可逆回退；比较 CPU、真实吞吐、内存和构建成本。NEON、Rayon 和预计算只有通过应用级对照才升级，不能将原型时间当产品速度。
- **数据库和浏览器的后续试验**：页快照、UUIDv7、旧 run/旧流保留与清理、SSE/SW/Worker 均以 P1 后剩余瓶颈和正确性为前提。服务端/浏览器私有数据按账户和版本隔离；未经生产迁移、备份与回滚批准，不删 EAV 或生产表、不切生产读路径。
- **工程高速通道**：按证据试 watch、OpenAPI 按 tag 增量、缓存键完整的静态 DAG、TIA 影子比对和薄镜像；冷全量仍保留。AST 热替、Zygote、常驻 daemon 等高维护成本方案必须证明一致性、资源收益和失效回退，否则保留常规方案，不为达倍率硬上。

## 完成标准

七个维度都要有核查结论，逐项写明已实现、测量失败/不采纳、或需要授权的真实阻塞；对所有采用的改动有可复跑对照、回归、资源边界及回滚说明。按当前条件能安全执行的项目继续推进；生产部署、迁移和销毁性清理由另行批准的发布计划处理，不能因代码已写就标成已执行。最终只在同口径证据支持时宣称 ≥100×。
