# 前端设计债：重构方案

> 本文是 `docs/frontend-root-cause-and-refactor-plan.md` 的方案分册。
> 诊断（症状 / 根因 / 追溯矩阵 / 证据索引）见 `docs/frontend-design-debt-review.md`。

## 5. 目标架构

### 5.1 三层

```
① Token 层（职责化 + 可见性阈值）
   surface 0..3（画布/卡/内嵌/浮层）· text 3 档（明度差拉开）
   brand = 仅"可交互 + 当前态"
   status = good / warn / bad（必须配图标或文案）
   series 1..6（数据序列，色相间隔 ≥60° + 明度递进）
   chart-*（pace / hr / altitude / load …，不再复用 status/ctl/weight）
   radius = 20 / 14 / 12 / full（同心规则：内层 = 外层 − padding）
   type = 移动端阶梯（display 34/28/22 · title 17 · body 15 · label 13 · 12 仅辅助）

② 原语层（收敛 + 补齐能力）
   容器：HeroCard（主角）/ Card（常规）/ InsetGroup（无框）· EmptyState 单一变体
   图表：ChartFrame（标题+最新读数+图例+空态+高度档+手势 crosshair+数据摘要）
         └ 渲染适配器：ECharts / SVG / div
   仪表：Gauge（只读，指针+刻度）≠ Slider（可操作，拇指+轨道）
   动效：count-up / draw-in / stagger / shared-element / press / pull-to-refresh

③ 页面层（每屏一个结论）
   结论（一句人话 + 一个大数字）→ 依据（2–3 个支撑）→ 行动（1 个主 CTA）
   次要控件折叠为 1 行 + 1 个"筛选"入口
```

### 5.2 关键设计决策（含取舍）

| # | 决策 | 取舍 |
|---|---|---|
| D1 | **已决策（2026-12-04）** 卡片**恢复可见边界**：`border-border-subtle/75`（12.75%，1.28:1）或 1px 实色 + 可见阴影；画布与卡片填充亮度比提到 ≥1.20 | 与 `DESIGN.md`"去重边框"意图冲突 → **已修订 `apps/web/DESIGN.md` §3.1 / §3.1.1**（记录实测值与理由）；token 数值在 Phase 1 落地；理由是"去边框"在户外/低亮度不成立 |
| D2 | 移动端**禁用 12px 作为正文/标签**，仅允许辅助信息；展示级字号必须出现在每页首屏 | 页面变长（内容需要重新分组） |
| D3 | 圆角只留 **20/14/12/full**，删除 `rounded-xs`/`rounded-sm`/裸 `rounded`；同心规则写成 lint | 少量"小标签"需要重新设计 |
| D4 | **已决策（2026-12-04）** 品牌紫只做"可交互 + 当前态"；数据序列另立 6 色（已验证调色板，见 `DESIGN.md` §4.3 与本文附录 B） | 现有图表/徽标配色全部要重映射 |
| D5 | 状态色严格 3 档，且**必须**配图标或文案（不靠颜色单独承载语义） | 组件需要补图标位 |
| D6 | "未完成 / 缺测 / 未记录"降级为**中性灰 + 虚线描边**；杏色只留给需要决策的警告 | 训练页视觉基调从"报错"回到"平静" |
| D7 | 图表**技术栈可以多套，交互必须一套**（ChartFrame） | 一次性投入较大，但避免重写全部图表 |
| D8 | 只读仪表与可操作滑杆在视觉上必须可区分 | 需要重画 LinearGauge 与 IF/rTSS |
| D9 | 动效只用于"状态变化"与"层级转换"，不用于首屏关键数据的首次出现（避免 CLS 与延迟） | 牺牲一部分"开场炫技" |
| D10 | 移动端 JS 预算：首页 ≤700KB（未压缩）；低频组件（弹窗/抽屉/表单）一律 `next/dynamic` | 需要梳理依赖边界 |

---

## 6. 解决方案（分阶段）

### Phase 0 · 度量、门禁盲区与明确缺陷（1–2 天，无视觉风险）

**目标**：先把"看不见的规则"修好，再动设计。

1. **修 7 个 bug（B1–B7）**：
   - B1 底部栏/吸底条：`bg-rail/88 → /96`，或加一层自上而下的遮罩渐变；`StrengthSaveDock` 同理。
   - B2 关闭当前 tab 下划线：把 `BottomTabBar` 的 active 类名从 `text-accent-strong` 改为不触发全局 `a.text-accent-strong` 规则的写法，或给该规则加 `:not([data-indicator-key])`。
   - B3 地图：`app/tiles/[...tile]/route.ts` 按主题选 `light_all` / `dark_all`（主题经 cookie 或 query 传入）；`--color-gps-map-bg` 接入或删除。
   - B4/B7 图表与路线色带改用新的 `chart-*` token（Phase 1 完成后回填，Phase 0 先建立映射表）。
   - B5 `Card` 的 `accent` / `indicatorTone` 要么实现要么删除（Phase 2 决定，此处先标 `@deprecated`）。
   - B6 SVG 文字：`DistanceMedalSvg` 的 `fontSize="10"` → 12 且 viewBox 改为 1:1（`size-8` 对应 32 单位），`GpsTrack` 的 9 → 11。
2. **修 4 个门禁盲区（G1–G4）**：
   - `scripts/check_contrast.py`：解析 className 中的 `/NN` alpha modifier；R3 的参考表面改为"边框实际绘制的表面"（卡片边框 → `--color-background`）；把 `Card` 纳入检查。
   - `apps/web/scripts/type-scale.test.ts`：同步 `TOKEN_PX` 与 `theme.css`（5 处漂移）；纳入 `--text-display-*` / `--text-metric-*` / `--text-conclusion`；新增 SVG `fontSize=` 扫描（有效渲染字号 ≥11px）。
   - `scripts/check_web_tokens.py`：docstring 16px → 20px；新增圆角白名单（禁 `rounded-xs`/`rounded-sm`/裸 `rounded`）；新增"手写面板"检查（`bg-surface-card` 必须来自 `Card`）。
3. **新增 3 个度量脚本**（纳入 `scripts/run_gates.py` 的 fast 档）：
   - `scripts/check_cvd.py`：token → Viénot → 关键色对 ΔE ≥12。
   - `scripts/check_color_area.mjs`：整页截图色相占比（品牌 5–8%、警告 ≤2%）。
   - `scripts/check_bundle_budget.mjs`：各路由 JS 体积上限（首页 700KB）。
4. **删除死代码**：`uplot` 依赖 + `motion.css` 末尾 `.uplot/.u-legend/.u-cursor-x/.u-select` 段。

**验收**：7 个 bug 关闭；4 个盲区有对应失败用例（先写"能抓住"的断言）；3 个度量脚本在当前代码上**如实报警**（作为基线）。

**风险**：门禁收紧会立刻产生一批 findings → 需要一次性 triage 并决定"修代码"还是"进 baseline"。

---

### Phase 1 · Token 职责化与可见性（3–5 天）

**目标**：把"值"改成"职责"，并把所有可见性参数拉到阈值以上。

1. **颜色重整**（`tokens-light.css` / `tokens-dark.css` / `theme.css`）：
   - 拆成 `brand` / `interactive` / `status-{good,warn,bad}` / `series-{1..6}` / `chart-{pace,hr,altitude,load,ctl,atl,tsb}` / `surface-{0..3}` / `text-{primary,secondary,muted}`；
   - 保留旧 token 作为别名一个迭代周期（`--color-ctl` → `--chart-load`），用脚本批量替换后删除；
   - **明度差**：`text-secondary` 与 `text-muted` 的 ΔE 拉到 ≥12；紫/蓝明度差从 0.09 拉到 ≥0.2（色盲安全）；`series` 色相间隔 ≥60° 且明度递进；`zone` 改为明度递进而非色相递进；
   - **暗色阶梯**：bg → card ≥1.25，card → well ≥1.15，card → tint ≥1.15；bg 从 `#08090d` 提到 `#0B0B0F` 以上。
2. **可见性阈值**：
   - `--color-border-subtle` 的实际合成 alpha ≥12%（`/75` 或直接改 token）；
   - 卡片填充 vs 画布亮度比 ≥1.20（画布降到 `oklch(0.955 …)` 或卡片保持纯白 + 可见阴影）；
   - 阴影从 `0.03/0.045` 提到可见档（或改为"描边 + 轻阴影"组合）。
3. **字号阶梯**（移动端）：`display 34/28/22 · title 17 · body 15 · label 13 · 12 仅辅助`；`--text-caption1` 保留但仅允许辅助信息；每页首屏必须出现一个 display 级字号。
4. **圆角**：删除 `rounded-xs`/`rounded-sm`/裸 `rounded` 的使用，统一 20/14/12/full。

**验收**：色盲脚本全绿；卡片边界 ≥1.25:1；灰阶 ΔE ≥12；暗色阶梯达标；圆角档位 = 4；`check_design_tokens.py` / `check_contrast.py` / `check_web_tokens.py` / `type-scale.test.ts` 全绿。

**依赖**：Phase 0 的门禁修复必须先完成（否则新阈值无法被验证）。

**风险**：全站视觉基线大面积变化 → 需要重录 `.omo/evidence/visual-audit-v1/visual-baseline`；`DESIGN.md` 表格必须同步（`check_design_tokens.py` 会校验）。

---

### Phase 2 · 容器收敛（3–5 天）

**目标**：把 32 种盒子收敛到 3 级容器 + 1 个空态。

1. `shared/ui/Card.tsx`：
   - 实现 `accent` / `indicatorTone`（语义边框 + 极淡语义底，仅预警/危险可用）；
   - 新增 `HeroCard`（主角卡：可深色/渐变底、display 级字号、承载"结论 + 大数字 + 主 CTA"）;
   - 新增 `InsetGroup`（无框分组：细分割线 + 12px 内边距，替代"卡内灰卡"）;
   - `Card` 保持单一常规样式，禁止外部覆盖 `bg-*`/`rounded-*`（由 `check_web_tokens.py` 守卫）。
2. 替换 features 内 **17 处**手写 `rounded-2xl + bg-surface-card`。
3. 统一空态：`EmptyState` 提供 `dashed` / `inline` / `chart` 三个变体，删除其余 5 种写法。
4. 嵌套规则：卡内只用 `rounded-xl`(14) 或 `InsetGroup`；14px 面板内不再放 12px 圆角内层。
5. 移动端容器密度：`Card` padding 从 `p-4` 调整为 `p-4`（保持），但 `InsetGroup` 用 `p-3`，让"主角/常规/分组"在密度上也可区分。

**验收**：单页盒子样式 ≤12 种；手写面板 0；空态写法 1 个原语；嵌套不同心 0；首页首屏出现 1 个 `HeroCard`。

**依赖**：Phase 1 的圆角与边框 token。

---

### Phase 3 · 图表框架（5–8 天）

**目标**：技术栈可以多套，**交互 / 高度 / 图例 / 空态 / 摘要 / 颜色**必须一套。

1. 新增 `shared/ui/ChartFrame.tsx`：
   - 头部：标题（结论式）+ 最新读数 + **图例**（多序列时必须显示）；
   - 高度档：`compact 40` / `stream 76` / `standard 220`（删除其他档位）；
   - 空态：统一 `EmptyState chart` 变体；
   - 交互：pointer 手势 + 持久 crosshair + 共享时间轴（把 `StreamMiniChart` 的 `streamGesture` / `hoverTimeSec` / `selection` 提升为共享能力，ECharts 侧通过 `axisPointer` + `tooltip.triggerOn: "mousemove|click"` + 自定义 pointer 事件对齐）；
   - 无障碍：统一挂 `ChartDataSummary`；
   - 颜色：只接受 `chart-*` token。
2. 适配器：`EChartsAdapter`（`TelemetryChart` 改造）、`SvgAdapter`（`StreamMiniChart` / `InlineSparkline` / `CapabilityRadar`）、`DivAdapter`（`DailyLoadPulse`）。
3. 选型替换：
   - 五维雷达 → 横向条形（保留"短板"高亮）；雷达组件删除或降级为 PC 端可选；
   - 0/3 完成度环 → 数字 + 细进度条（删除 `TrainingSummary` 的 68px SVG 环）；
   - 只读仪表（首页 2×2、活动页 IF/rTSS）改为"刻度 + 指针"造型，与滑杆区分；
   - `LinearGauge` 的"禁止圆环"注释与实际实现对齐（Phase 0 已删 2 个环后，此注释成立）。
4. 删除 `shared/ui/Sparkline.tsx` 或让 analysis 改用它（二选一，禁止两套）。
5. `useECharts`：主题切换改为 `setOption` + 主题色替换（不 dispose），消除画布闪空。

**验收**：图表实现 = 1 框架 + 3 适配器；高度档 = 3；`Sparkline` 0 引用；每张图都有图例或单序列标识、数据摘要、手势 crosshair；图表颜色全部来自 `chart-*`。

**依赖**：Phase 1 的 `series` / `chart-*` token。

---

### Phase 4 · 内容模型与文案（3–5 天）

**目标**：每屏一个结论；文案说人话。

1. **内容模型**：每个页面/卡片按"结论 → 依据 → 行动"重排：
   - 结论：一句人话 + 一个 display 级数字（例："今天适合跑质量课" + "21 分钟 · 4'04"–4'10"/km"）；
   - 依据：2–3 个支撑（去掉等权堆叠）；
   - 行动：1 个主 CTA（其余降级为文字链）。
2. **控件折叠**：训练/分析页的 4 层控件条合并为 1 行（主视图切换）+ 1 个"筛选"入口（Drawer/Sheet）；周期 chip 收进筛选面板。
3. **文案规范**（写进 `DESIGN.md` 或 `docs/`）：
   - 删重复：活动详情不重复 chip 与散文；
   - 删术语：建立"内部术语 → 用户语言"映射（证据等级 B、rTSS、IF、已知峰值、移动均…）；
   - 图表必须有结论式标题（"比上周快 4 秒"），不只写指标名；
   - 单位写法统一（`4'26"/km`、`3.04 km`、`20:50`）；
   - 列表标题截断规则（单行 + ellipsis + 完整值可展开）。
4. **状态降级**（配合 D6）：未完成/缺测/未记录 → 中性灰 + 虚线描边；杏色仅用于需要决策的警告。

**验收**：每页首屏有 1 个结论句 + 1 个 display 数字；控件条 ≤2 行；活动详情无重复叙述；训练页杏色像素占比 ≤2%；无内部术语。

**依赖**：Phase 2（HeroCard）、Phase 3（图表结论标题位）。

---

### Phase 5 · 动效（3–5 天）

**目标**：补齐"时间维度"，且只用于状态变化与层级转换。

1. 数字 count-up（`StatStrip` / `HeroCard` / 指标卡），首屏首次渲染**不**播放（避免延迟与 CLS），仅在数据更新/切换周期时播放。
2. 图表 draw-in（线从左到右生长、柱从基线生长），由 `ChartFrame` 统一触发。
3. 列表错峰入场（40ms 步进，上限 8 项），用于筛选/周期切换后的重排。
4. 列表 → 详情共享元素（view-transition-name 绑定卡片的标题与关键数字），补齐目前只给导航栏的现状。
5. 卡片按压回弹（复用 `tactile`，统一到 `HeroCard` / `Card` / 列表行）。
6. 下拉刷新（移动端）+ 数据更新时的行高亮（1.2s 淡出）。
7. 触感反馈（`navigator.vibrate(8)`，仅主 CTA 与完成训练）。
8. 清理 `motion.css`：删除 0 引用原语（`fill-motion`）或补齐使用；所有动效遵守 `prefers-reduced-motion`。

**验收**：数字/图表/列表/转场四类动效全覆盖；`prefers-reduced-motion` 下全部降级；首屏 LCP 不劣化；`motion-contract.spec.ts` 扩展覆盖。

**依赖**：Phase 2（容器）、Phase 3（ChartFrame）。

---

### Phase 6 · 移动端性能预算（2–3 天）

1. 低频组件 `next/dynamic`：`TodayWorkoutExecuteDialog`、`ShareDialog`、`ManualActivityForm`、`Drawer`/Sheet 内容、筛选面板、图表重组件（`TelemetryChart` 在非图表页）。
2. 路由级预算：`scripts/check_bundle_budget.mjs` 纳入 gates（首页 ≤700KB）。
3. 图表按需加载：`ChartFrame` 的 ECharts 适配器动态 import（当前 572KB chunk 已独立，但确保只在图表页加载）。
4. 检查 `shared/ui` 是否有未被引用的重组件被打进基础包。

**验收**：首页 JS ≤700KB；弹窗/抽屉/表单不在首屏 chunk；Lighthouse 移动端 TBT 下降。

**依赖**：Phase 3（ChartFrame 边界清晰后才好拆）。

---

### Phase 7 · 暗色重做（3–4 天）

1. 表面阶梯按 Phase 1 的目标值重做（bg → card ≥1.25，card → well ≥1.15）。
2. 暗色下的语义底色（tint-*）与卡片填充拉开 ≥1.15；避免"暗色只是把浅色调暗"。
3. 暗色下阴影改为"内描边高光 + 更深投影"组合（`--shadow-card` 暗色档）。
4. 地图与图表主题联动（Phase 0 B3 已接入）。
5. 暗色下品牌色占比与浅色对齐（5%–8%）。

**验收**：暗色阶梯达标；暗色截图与浅色同样有焦点；色盲脚本在暗色下同样全绿。

---

## 7. 组合与相互参考

### 7.1 五个"一石多鸟"组合

| 组合 | 一次改动同时解决 |
|---|---|
| **A · 层级体系**（D1 + D2 + 灰阶拉开 + HeroCard） | 卡片不可见、12px 泛滥、灰阶不可分、品牌色 1.4%、每屏无焦点、户外不可读 |
| **B · 色彩职责**（token 职责化 + D4 + D5 + D6 + series 色） | 3 色相 42 角色、警告色 8.8%、色盲 ΔE 3.2/0.1、图表语义错位、路线色带冲突 |
| **C · 图表框架**（ChartFrame + 选型替换 + chart-* token） | 7 套实现、读不出数值、高度 7 档、多序列不可辨、雷达/空环/滑杆式仪表 |
| **D · 时间维度**（count-up + draw-in + stagger + shared element） | 动效缺失、数字跳变、图表瞬现、列表硬切、层级转换无过渡 |
| **E · 移动端预算**（字号下限 + 可见性阈值 + JS 预算 + 拆包） | RC4 的全部症状 |

**A 与 D 是同一套设计语言的两种媒介**：A 定义空间层级（谁大谁小、谁亮谁暗），D 定义时间层级（谁先谁后、谁变谁不变）。只做 A 不做 D，界面仍然"死"；只做 D 不做 A，动效会变成噪音。

**B 是 C 的前提**：token 未职责化前改图表颜色，只会增加新的语义错位。

### 7.2 顺序依赖

```
P0（门禁 + bug）
 └─> P1（token）──┬─> P2（容器）──┬─> P4（内容）──> P5（动效）
                  └─> P3（图表）──┘                  └─> P6（性能）
P1 ──> P7（暗色，可与 P2/P3 并行）
```

### 7.3 互斥与注意

- **不要**用"加大按钮面积"提升品牌色占比 → 会挤压内容并强化"后台感"；品牌存在感应来自主角卡与氛围层。
- **不要**为层级牺牲 AA 对比度：当前对比度全部达标，任何重排必须保持。
- **不要**在 P1 之前改图表颜色；**不要**在 P3 之前做图表动效。
- **不要**给首屏关键数据加首次入场动效（CLS / LCP 风险）。
- **不要**继续增加圆角档位或新的容器变体来"解决"层级问题——层级靠大小、明度、密度，不靠新样式。

---

## 8. 门禁与基线同步清单

| 门禁 / 基线 | 需要改什么 | 阶段 |
|---|---|---|
| `scripts/check_contrast.py` | 解析 `/NN` alpha modifier；R3 参考表面改为实际绘制表面；纳入 `Card` | P0 |
| `apps/web/scripts/type-scale.test.ts` | 同步 `TOKEN_PX`（5 处漂移）；纳入 display/metric/conclusion；新增 SVG `fontSize=` 扫描 | P0 |
| `scripts/check_web_tokens.py` | docstring 16→20px；圆角白名单；"手写面板"检查 | P0 |
| `scripts/check_design_tokens.py` | `DESIGN.md` 表格同步（`--radius-*`/`--text-*`/`--color-*`/`--shadow-*`）；D1 与"去重边框"表述**已于 2026-12-04 修订**（§3.1 / §3.1.1 / §4.3），token 数值待 Phase 1 落地 | P1 |
| `scripts/check_cvd.py`（新） | 关键色对 ΔE ≥12 | P0 |
| `scripts/check_color_area.mjs`（新） | 品牌 5–8%、警告 ≤2% | P0 |
| `scripts/check_bundle_budget.mjs`（新） | 首页 ≤700KB | P0 |
| `scripts/check_box_styles.mjs`（新，2026-12-05） | 单页盒子样式 ≤12（按诊断分册 §1.2 指纹去重）；同时输出「样式种数」与「涂色盒子个数」两个数字，避免二者被互相误认 | P2 |
| `scripts/check_chart_contract.mjs`（新，2026-12-05） | 每张图必须有数据摘要（`ChartDataSummary`）；图例作为报告项而非强制（单序列可用标题自我标识）。补上 §9「图表有图例/摘要/手势」此前只有 `TelemetryChart` 成立的弱验证 | P3 |
| `scripts/check_type_budget.mjs`（收紧，2026-12-05） | 首屏最大字号从「≥28px」改为**强制 34–40px 区间**，且 12px 占比越界直接失败（此前两个标志位不计入退出码） | P1/P4 |
| `.omo/evidence/visual-audit-v1/visual-baseline` | P1/P2/P7 后重录 | P1/P2/P7 |
| `apps/web/e2e/motion-contract.spec.ts` | 扩展覆盖 count-up / draw-in / stagger / shared element / reduced-motion | P5 |

---

## 9. 度量与验收（前后目标值）

| 指标 | 现状 | 目标 | 阶段 |
|---|---|---|---|
| 移动端最大字号 | 24px | 34–40px（5 路由实测均 40px；`check_type_budget.mjs` 强制区间，越界即失败） | P1/P4 |
| 12px 文本节点占比 | 首页 56 个（>50%） | ≤15% | P1 |
| 卡片边框 vs 画布 | 1.154:1 | ≥1.25:1 | P0/P1 |
| 卡片填充 vs 画布 | 1.129:1 | ≥1.20:1 | P1 |
| 单页盒子样式组合 | 32 | ≤12（实测 `/` 9、`/training` 8、`/analysis` 6、`/me` 9、`/goals` 12；门禁 `check_box_styles.mjs`） | P2 |
| 圆角档位 | 7（含 2 档 token 外） | 4 且同心 | P1/P2 |
| 嵌套不同心 | 10（首页） | 0 | P2 |
| 手写面板 | 17 | 0 | P2 |
| 空态写法 | 6 | 1 | P2 |
| 品牌紫像素占比 | 0.21%–1.83% | 5%–8%（5 路由 × 明暗首屏强制 5%–8%，整页不回退；门禁 `check_color_area.mjs`） | P1/P2/P4 |
| 警告色像素占比（训练） | 8.83% | ≤2%（全路由 × 明暗首屏与整页双口径均 ≤2%；门禁 `check_color_area.mjs`） | P1/P4 |
| 色盲关键色对 ΔE | 3.2 / 0.1 | ≥12 | P1 |
| 灰阶 secondary vs muted ΔE | 7.0 | ≥12 | P1 |
| 暗色阶梯 | 1.05–1.10 | ≥1.15 / 1.25 | P7 |
| 图表实现 | 7 | 1 框架 + 3 适配器 | P3 |
| 图表高度档 | 7 | 3 | P3 |
| 原语 0 引用数 | 1（`Sparkline`） | 0 | P3 |
| 图表有图例/摘要/手势 | 部分 | 全部 | P3 |
| SVG 文字有效字号 | 8.9–9px | ≥11px | P0 |
| 首页 JS | 1482KB | ≤700KB | P6 |
| `dynamic()` 使用 | 0 | 弹窗/抽屉/表单/图表重组件 | P6 |
| 动效覆盖 | 仅按压/tab/弧/骨架 | 数字/图表/列表/转场/刷新 | P5 |
| 底部栏透字 | 可辨 | 不可辨 | P0 |
| 每屏结论句 + display 数字 | 无 | 每页首屏 1 组 | P4 |
| 内部术语 | 若干 | 0 | P4 |

---

## 10. 不改什么（避免回退）

- Token 纪律：继续禁止裸 hex 与 Tailwind 原生色板（`hex-ban` / `check_web_tokens`）。
- 对比度：任何重排不得引入低于 AA 的组合。
- 移动端输入框 ≥16px（防 iOS 聚焦缩放）；触控目标 ≥44px（主操作）/ ≥40px（次要）。
- 底部栏安全区与 65px 留白；无横向溢出。
- ECharts 独立 chunk 与 DPR 正确性；`ChartDataSummary` 的无障碍摘要能力。
- 4 tab 中文 IA 与沉浸页隐藏底栏的现有路由规则。

---

## 11. 风险登记

| 风险 | 影响 | 缓解 |
|---|---|---|
| P1 触发全站视觉变化，视觉基线大面积失效 | 回归评审成本高 | 分两批（先 token 后组件），每批重录基线并人工走查 7 页 × 明暗 |
| 门禁收紧产生大量 findings | 阻塞 CI | P0 一次性 triage：能修则修，确实是设计取舍则进 baseline 并注明理由 |
| 图表框架化触及 7 套实现 | 回归风险最高的一阶段 | 先只做"包一层 ChartFrame"（不改渲染），再逐个替换选型；保留 e2e `chart-access.spec.ts` |
| `DESIGN.md` 与代码冲突（D1 恢复边框） | 文档权威性 | 同步修订并保留决策记录（为何"去边框"在移动端不成立） |
| 动效增加导致 CLS / LCP 劣化 | 性能回退 | 首屏关键数据不做入场动效；动效只挂在更新与转场；加 Lighthouse 移动端门禁 |
| 拆包引入加载态闪烁 | 体验回退 | 弹窗/抽屉用 `next/dynamic` 的 `loading` 骨架；图表用固定高度占位避免 CLS |
| 色盲安全与品牌色冲突（紫/蓝需拉开明度） | 品牌识别变化 | 用"紫更暗、蓝更亮"的方向，保持品牌紫不变、调整蓝 |

---

## 附录 B · 已决策的调色板（2026-12-04）

详见 `apps/web/DESIGN.md` §4.3。摘要：

| 序列 | 色相族 | 日间 | 夜间 |
|---|---|---|---|
| 1 | 赭橙 40 | `oklch(0.38 0.16 40)` `#820500` | `oklch(0.76 0.16 40)` `#ff8a5e` |
| 2 | 梅紫 330/350 | `oklch(0.44 0.13 330)` `#783274` | `oklch(0.52 0.16 350)` `#a83876` |
| 3 | 青绿 185 | `oklch(0.50 0.13 185)` `#00796d` | `oklch(0.82 0.16 185)` `#00e4d2` |
| 4 | 暗金 90 | `oklch(0.56 0.16 90)` `#996d00` | `oklch(0.58 0.16 90)` `#9f7300` |
| 5 | 青蓝 220 | `oklch(0.62 0.16 220)` `#0099c8` | `oklch(0.64 0.10 220)` `#349ab6` |
| 6 | 亮紫 288 | `oklch(0.68 0.16 288)` `#9585f4` | `oklch(0.70 0.16 288)` `#9b8bfb` |

| 约束 | 日间 | 夜间 | 门槛 |
|---|---|---|---|
| 序列两两 ΔE（15 对，4 种视觉取最小） | 17.8 | 22.9 | ≥12 |
| 序列 vs 品牌紫 | ≥17 | ≥19 | ≥15 |
| 序列 vs 三个状态色 | ≥12 | ≥11 | ≥10 |
| 序列 vs 卡片表面对比度 | ≥3.0:1 | ≥3.0:1 | ≥3.0:1 |
| 色相族间隔 | ≥35° | ≥35° | ≥35° |

搜索方法：候选网格 `L∈{0.38…0.68}×C∈{0.10,0.13,0.16}×12 个色相`，约束 = 上表全部 + 明度阶梯步长 ≥0.05 + 色相族间隔 ≥35°，随机贪心 30 万次取最优。零绿边界：允许 teal(185)，排除 120–160 纯绿。
