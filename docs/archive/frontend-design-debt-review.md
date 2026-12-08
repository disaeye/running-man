# 前端设计债：诊断（症状 · 根因 · 追溯）

> 本文是 `docs/frontend-root-cause-and-refactor-plan.md` 的诊断分册。
> 方案（目标架构 / Phase 0–7 / 门禁同步 / 验收 / 风险）见 `docs/frontend-refactor-plan.md`。
> 所有数字均为实测，度量方法见 §1，可复现。

## 1. 审视基线与方法

### 1.1 样本

- 视口：390×844，`devices["iPhone 14"]`，DPR 3；主题：light / dark（`localStorage["rm.theme"]`）。
- 页面：7 条路由（见上文范围），全部使用只读 QA 令牌（`scripts/bootstrap_web_qa_auth.py`）登录真实数据。
- 截图与原始数据：`/home/ubuntu/qa-shots/`（`m-*-full.png`、`d-*.png`、`chrome-*.png`）。

### 1.2 可复现的 8 项度量

| 度量 | 方法 |
|---|---|
| 字号分布 | 遍历文本节点读 `getComputedStyle().fontSize`（SVG `<text>` 需再乘 `viewBox→CSS` 缩放比） |
| 盒子样式数 | 对每个"有背景或边框且有圆角"的元素取 `borderWidth｜borderColor｜background｜radius｜shadow` 指纹去重 |
| 圆角同心性 | 子半径 > 父半径 − 父 padding + 1.5px 记为违规 |
| 卡片边界可见性 | 边框色按实际 alpha 合成到**它实际绘制的表面**（卡片边框 → 画布），与该表面算亮度比 |
| 像素色相占比 | 整页截图 → canvas 读像素 → 按 HSL 色相分桶（chroma < 0.045 记为中性/白） |
| 色盲模拟 | token → OKLCH → sRGB → Viénot 矩阵（protan/deutan/tritan）→ ΔE76 |
| 图表清点 | 统计 `canvas` / `svg`（宽 > 60）尺寸、viewBox、DPR |
| JS 体积 | Playwright `response` 监听 `.js` 响应体字节数 |

**「盒子样式数」的口径（2026-12-05 补记）**：本行说的是**指纹去重后的样式种数**，不是页面上被涂色的盒子个数。两者差别很大：首页 16 个涂色盒子只构成 9 种样式，`/goals` 27 个盒子只构成 11–12 种。指标预算（≤12）约束的是前者，因为「同一个样式被重复 27 次」是正常的列表渲染，而「27 种互不相同的盒子样式」才是设计债。`scripts/check_box_styles.mjs` 同时输出两个数字，避免二者被互相误认；`borderColor` 只读取**实际绘制**的边（未绘制的边会返回元素文字色，若计入会让两个视觉相同的盒子因文字颜色不同而算成两种）。

**「像素色相占比」的口径（2026-12-05 补记）**：依据 `DESIGN.md` D4，品牌紫仅用于「可交互 + 当前态 + 每页唯一一张主角卡的氛围光晕」，长页面折叠区以下若涂紫会违背职责边界。因此 `scripts/check_color_area.mjs` 对 5 条主路由 × 明暗两套采用双口径校验：（1）**首屏（viewport）品牌紫强制落在 5%–8% 区间**（出界即失败）；（2）**整页品牌紫作不回退下限**；（3）**警告杏色在首屏与整页双口径均强制 ≤2%**（超过即失败）。

整页下限是**快照**而不是指标：页面组成变动（例如把浅色底换成中性底色、把首屏数字从 28px 提到 40px）会如实抬降该值，所以 `scripts/color_area_baseline.json` 在该类改动后重录，并把改动理由写在提交说明与本节；**首屏 5%–8% 与杏色 ≤2% 不随快照调整**，它们才是强制预算。

### 1.3 已达标、**不要回退**的项

- 全站 **0 处** Tailwind 原生色板泄漏；tsx 内仅 5 处硬编码色值；`hex-ban` / `check_web_tokens` / `check_contrast` 均 0 findings。
- 文本对比度：4 页 × 明暗 **无一处低于 WCAG AA**（正文 4.5:1 / 大字 3:1）。
- 无横向溢出（`scrollWidth − innerWidth = 0`）；输入框 16px（不触发 iOS 聚焦缩放）；底部栏留白 65px；触控目标 ≥40px（仅 skip-link 例外）。
- ECharts 按 DPR3 正确渲染（332×220 CSS → 996×660 画布）；ECharts 已拆为独立 chunk（仅 `/analysis` 加载）。

---

## 2. 症状全景

### 2.1 页面展示

1. **字号体系在移动端失效**。首页 56 个文本节点是 12px（训练 65、分析 55）；全页最大 24px（就绪度 82），三个核心指标（VDOT / 阈值配速 / VO2max）仅 **20px**，2×2 次级指标 17px。`theme.css` 里的 `--text-metric-xl: 2.5rem`、`--text-display-*`、`--text-conclusion` 在移动端**一次都没用上**。iOS 大标题是 34px。
2. **没有"页面的脸"**。6 个页面除首页顶部外，全是同一种白卡 + 灰底；`public/` 内只有图标，无插画/照片/纹理；头像是一个字母 "X"。
3. **首屏被控件条吃掉**。训练页 4 层控件（标题 → 周历/月历/记录 → 同步/目标/力量 + 添加训练 → 全部/跑步/力量 + 日期）占约 195px（首屏 23%）；分析页 2 层（4 tab + 4 周期 chip）。
4. **底部栏透字**。`BottomTabBar` 为 `bg-rail/88 + blur(24px)`，实测（backdrop-filter 生效）底下的大字仍清晰可辨，与 tab 标签叠成双层文字；`StrengthSaveDock`（`bg-rail/95`）同样透出"单腿与骨盆稳定"。

### 2.2 卡片与容器

1. **容器原语没有收敛**：首页 53 个盒子 / **32 种**样式；训练 47/27；目标 45/28；我的 55/27。
2. **卡片几乎没有边界**（渲染层面最严重的一条）：
   - 边框 = `1px` + `border-border-subtle/45` → 实际 alpha **7.65%** → 与画布对比 **1.154:1**；
   - 填充 vs 画布 = **1.129:1**；阴影 = `rgba(20,20,38,0.03) + 0.045`；
   - 三条"实体感"手段**全部低于可见阈值**。户外强光 / 低亮度 / OLED 下卡片会整个消失，只剩文字浮在灰底上。
   - `DESIGN.md` 明确写着"去重边框，仅靠柔和阴影与画布反差建立实体感"——**意图正确，但参数全部在可见阈值以下**。
3. **圆角没有同心规则**：同页出现 2/4/8/12/14/20/full 七档；2px、4px 来自 `rounded-xs`/`rounded-sm`，**在 token 尺度（md 8 / lg 12 / xl 14 / 2xl 20 / 3xl 28）之外**。嵌套不同心：首页 10 处、目标 10 处、训练 7 处、我的 4 处（典型：14px 面板内放 12px 圆角内层，padding 12px，理论应为 2px）。
4. **`Card` 的 API 是空的**：`accent`、`indicatorTone` 被 `_accent` / `_indicatorTone` 丢弃；`variant="action"` 仅 hero 使用。features 内 **17 处**（13 个文件）手写 `rounded-2xl + bg-surface-card` 绕过 `Card`；`rounded-2xl` 在 features 里只出现 25 次，而 `rounded-lg` 124 次、`rounded-md` 33 次——**容器半径是少数派**。
5. **空态容器 6 种写法**（半径/线宽/颜色全不同），无统一原语；边框粗细整体 1px，但有 3 处 `border-2`、1 处 `border-x-2`、1 处 `border-t-2` 离群。

### 2.3 文字与图形表达

1. **文案是机器生成的**：活动详情先是一排重复 chip（"连续跑·有氧耐力"×2），紧接着一段散文把同样的数字再念一遍，再出现"识别依据与校准指标 / 证据等级 B"这类内部术语；图表标注"已知峰值 35""移动均 3'57"/km"无人能懂。
2. **单位与标签不统一**："4'26”/km" / "3.04 km" / "20:50 4'10”/km" 三种写法混用；"0 / 3 次"带空格的等宽数字像表格；层级全靠 12px + 灰度区分。
3. **灰阶分不开**：`text-secondary` 与 `text-muted` 的 ΔE 仅 **7.0**——三档灰里有两档在视觉上几乎相同，这是"层级扁平"的技术原因。
4. **图标全是 Lucide 线性通用图标**，运动语义靠 `Footprints / Flame / Dumbbell` 硬凑；力量页动作图标是三个含义不明的抽象色块。
5. **SVG 文字字号失控**：`RunningVisuals.tsx` 的 `DistanceMedalSvg` 用 `fontSize="10"`，而 SVG 以 `size-8`（32px）渲染 36 单位 viewBox → **实际约 8.9px**；`GpsTrack.tsx` 用 `fontSize="9"`。均低于 `DESIGN.md` 的"11px 仅限纯英文数字"下限。

### 2.4 图表

1. **七套实现、三种渲染技术**：

   | 页面 | canvas(ECharts) | 自绘 SVG | 纯 div |
   |---|---|---|---|
   | 今日 | 0 | 雷达 332×289、就绪度弧 142×142 | 2×2 仪表 |
   | 训练 | 0 | 完成度环 68×68 | **7 日 TSS 脉冲**（`DailyLoadPulse.tsx`） |
   | 分析 | 2（332×220） | sparkline 80×24 ×3 | — |
   | 目标 | 1 | — | 冲刺时间轴 |
   | 活动详情 | 0 | 流图 332×75 ×3、mini 144×36 ×2、地图 330×220 | 分段条 |
   | 我的 | 0 | — | 心率区间条 |

   `TelemetryChart`（"全站唯一 ECharts 遥测图表原语"）实际只覆盖 3 页。
2. **最好的移动端交互在"违规"的组件里**：`StreamMiniChart` 有 pointer 手势、三图共享时间轴、crosshair 持久化（`streamGesture` / `hoverTimeSec` / `source: "selection"`）；而"唯一原语"只有 `tooltip.triggerOn: "mousemove|click"`、12px 提示、无持久选中态。
3. **图例被硬编码关闭**：`buildTelemetryOption` 里 `legend: { show: false }`，多序列图只能靠顶部"最新读数"小字辨认。
4. **高度没有尺度**：220 / 76 / 36 / 24 / 289 / 142 / 68。76px 高的 12 分钟配速曲线读不出趋势。
5. **颜色取自"数据语义 token"但语义错位**：配速 = `--color-ctl`（体能）、心率 = `--color-hr-rest`（静息心率）、海拔 = `--color-weight`（体重）。
6. **选型问题**：
   - 五维雷达：1px 细线、无填充、标签远离，半屏面积只表达"力量弱"；5 维比较应用横向条形（长度可比，角度/面积不可比）。
   - 0/3 完成度环：空环像未加载完的 spinner。
   - `LinearGauge` 注释写"**严格遵循几何克制原则，禁止自绘圆环表盘**"，实际存在 2 个自绘环 + 1 个雷达——系统自相矛盾。
   - 阈值配速趋势用 `invertY`（越快越高）无一句说明；EF 曲线无平滑、无极值标注。
   - 只读仪表长成滑杆（首页 2×2、活动页 IF/rTSS），与可拖动滑块无法区分。
7. **原语没人用**：`shared/ui/Sparkline.tsx` **0 次引用**，analysis 用的是 `features/analysis/components/InlineSparkline.tsx`（4 处）；`ChartDataSummary` 只在 `TelemetryChart` 内部用 1 次，7 套图表里只有 1 套有数据摘要。

### 2.5 配色

1. **3 个色相扛 42 个角色**：紫 17（品牌/主按钮/当前 tab/链接/图表主色/数据强调/今日/负荷热力/跑步/zone-4/ATL/info…）、蓝 12（success/恢复良好/达标/就绪度弧/CTL/zone-1·2/越野跑…）、杏 13（warning/恢复一般/落后/TSB/zone-5/骑行/缺测/系统估算/未完成/短板…）。用户学不会任何颜色语言。
2. **品牌色几乎不存在**（整页像素占比）：今日 1.40%、训练 1.59%、分析 0.84%、我的 0.38%、活动 0.21%；暗色首页 1.83%。全站 86%–97% 是白与中性灰，**"Mist Violet" 只是按钮和链接的颜色**。
3. **警告色成了训练页主色**：训练页杏色 **8.83%** > 蓝 3.44% + 紫 1.59%，因为 7 个日程行里 3 个"未完成"都是整行杏色底 + 杏色胶囊；分析页杏色 0%，两页冷暖基调对立。
4. **色盲用户看到单色页**（ΔE76）：

   | 色对 | 正常 | 红弱 | 绿弱 | 蓝弱 |
   |---|---|---|---|---|
   | 链接紫 vs 达标蓝 | 23.5 | 6.7 | **3.2** | 19.1 |
   | 紫底 vs 蓝底 | 5.7 | 1.3 | **0.1** | 6.5 |
   | zone-2 vs zone-3 | 19.0 | 7.5 | 10.0 | 15.7 |
   | zone-3 vs zone-4 | 16.5 | 10.7 | 8.5 | 14.7 |

   约 8% 的男性分不出"可点击的紫"和"状态好的蓝"；两种最常用底色对绿弱完全相同。
5. **暗色模式不是为暗色设计的**：bg `#08090d` → card `#15151c` 亮度比 **1.099**；card → well **1.050**；card → tint **1.10**。只靠 16% 白描边分层；bg 比 `DESIGN.md` 声称的 `#0B0B0F` 更黑，OLED 户外会糊成一片。浅色侧同样：画布 `#f0f1f5` 与卡内灰槽 `#eceef3` 的 ΔE 仅 **1.6**——嵌套灰底没有信息量，这正是"盒子套盒子"读作噪声的量化解释。
6. **图表/地图脱离系统**：活动页出现红 0.66% + 青 0.26%（全站唯一）；`speedToColor` 是 红→杏→蓝（慢=红），`hrToColor` 是 紫→杏→红——**同一页相邻两图里红色含义相反**；地图硬编码 `CARTO dark_all`（`app/tiles/[...tile]/route.ts`），不随主题切换，浅色页面里唯一的大面积非白元素是一块近黑矩形，而 `--color-gps-map-bg` 这个浅色 token 定义了却未被使用。
7. **零绿色的代价**：好 = 蓝，而蓝同时是链接色/信息色/最常见图表色，"状态良好"没有独占身份；且没有"优秀"档（良好与一般都落在蓝系）。杏色被摊到 10 个角色，最弱的信息（未完成/缺测）用了最强的颜色。

### 2.6 动效

| 原语 | 使用处 |
|---|---|
| `tactile` | 43 |
| `row-press` | 7 |
| `content-arrival` | 4 |
| `view-swap` | 3 |
| `bar-grow` | 2 |
| `motion-indicator` / `arc-sweep` / `skeleton-shimmer` / `pulse-dot` / `route-arrival` / `week-shift` | 各 1 |
| `fill-motion` | **0** |

无 `framer-motion` / `gsap`。用户可感知的动效只有：按压缩放、tab 胶囊滑动、就绪度圆弧扫一次、骨架屏闪光、页面淡入。**数字变化瞬间跳变**（无 count-up）、**图表无入场描绘**（`chart-preset` 有 240ms 基础动画但无定制）、**列表无错峰**、**列表→详情无共享元素**（view-transition 只给了两个导航栏）、**无下拉刷新**、**无数据更新高亮**、**无触感反馈**。

### 2.7 渲染与性能

1. **首页 1482KB JS（19 文件，最大 chunk 726KB），只画了 2 个内联 SVG**；我的 1656KB、训练 1654KB、分析 2032KB（多一个 572KB ECharts chunk）。全站 **0 处 `dynamic()`**：弹窗/抽屉/表单（`TodayWorkoutExecuteDialog`、`ShareDialog`、`ManualActivityForm`、`Drawer`…）全部静态进基础包。
2. **死依赖与死代码**：`uplot` 仍在 `package.json`，`motion.css` 末尾仍有 `.uplot / .u-legend / .u-cursor-x / .u-select` 一整段样式，全站 0 引用。
3. **主题切换销毁重建**：`useECharts` 在明暗切换时 `dispose()` + `init()`，配合 `lazyUpdate: true`，切换会有一次画布闪空。

### 2.8 明确缺陷清单（bug，与设计取向无关）

| # | 缺陷 | 位置 |
|---|---|---|
| B1 | 底部栏 / 吸底条透字 | `shared/layout/BottomTabBar.tsx`（`bg-rail/88`）、`features/strength/components/StrengthSaveDock.tsx`（`bg-rail/95`） |
| B2 | 当前 tab 标签带下划线（全局 `a.text-accent-strong { text-decoration: underline }` 命中） | `app/styles/motion.css` + `BottomTabBar.tsx` |
| B3 | 地图底图硬编码 dark，浅色页出现黑块；`--color-gps-map-bg` 未使用 | `app/tiles/[...tile]/route.ts`、`tokens-*.css` |
| B4 | 图表颜色语义错位（pace=ctl、hr=hr-rest、altitude=weight） | `features/activity/components/ActivityStreamCharts.tsx` |
| B5 | `Card` / `PageCard` 的 `accent`、`indicatorTone` 为空实现 | `shared/ui/Card.tsx` |
| B6 | SVG 文字 8.9–9px（低于 11px 下限） | `shared/ui/RunningVisuals.tsx`、`features/activity/components/GpsTrack.tsx` |
| B7 | 路线色带"慢=红"与状态色"红=危险"冲突 | `features/activity/components/map/map-data.ts` |

---

## 3. 根因

### RC1 · 设计系统缺少"层级"维度

**命题**：系统定义了"值"，没有定义"谁主谁次"。容器只有一种样式（`Card` = 白底 + 20px + 极淡描边），文字只有三档灰（其中两档 ΔE 7.0），字号虽有 17 档但移动端只用了 12/14/15/17/20/24。缺少"主角 / 常规 / 无框"三级容器，缺少"展示级字号在移动端必须使用"的约束。

**解释的症状**：§2.1-1/2、§2.2-1/2/3/4、§2.3-3、§2.5-2（品牌色无处安放，因为没有"主角"容器）。

**为什么门禁没拦住**：`check_web_tokens.py` 只检查"面板是否用 `bg-surface-card` + 正确圆角"，不检查层级是否存在；`type-scale.test.ts` 只禁 `text-[Npx]` 与 CJK@11px，不检查"展示级字号是否被使用"。

### RC2 · 颜色 token 是"颜色名"而不是"职责"

**命题**：token 按色相命名（`--color-primary` / `--color-success` / `--color-ctl`），而不是按职责命名（`brand` / `interactive` / `series-2` / `status-good` / `chart-pace`）。同一个 token 因此可以被 17 个用途复用而无人负责；语义冲突（红=慢 vs 红=危险）也无法在 token 层被发现。

**解释的症状**：§2.5 全部、§2.4-5、§2.3-4（图标语义靠硬凑）、B3/B4/B7。

**为什么门禁没拦住**：`hex-ban` 只禁裸 hex；`check_contrast` 只校验对比度，不校验"职责唯一性"与色觉可达性。

### RC3 · 内容模型是"数据区块堆叠"，不是"结论 → 依据 → 行动"

**命题**：页面由"卡片 + 卡片 + 卡片"构成，每张卡片等权；没有"每屏一个结论"的原则，因此也没有"结论用大字号、依据用小字号、行动用主按钮"的排版后果。控件条被逐层堆在内容之上，因为没有"折叠次要控件"的规则。文案由模板拼接生成，没有"一句人话"的写作规范。

**解释的症状**：§2.1-1/2/3、§2.3-1/2、§2.2-1（32 种盒子 = 每个区块各自表达"我是什么"）、§2.4-6（雷达/空环 = 有数据就画，没考虑"该画什么"）。

### RC4 · 移动端是 PC 的响应式降级，不是原生重设计

**命题**：同一套组件做断点适配，缺少一组**移动端预算**：最小字号、控件密度、可见性阈值（户外/低亮度）、触控语义、JS 体积。字号被压到 12px、图表被压到 76px、卡片边界低于可见阈值、首页为两个 SVG 付出 1.5MB JS，都是"降级"的直接后果。

**解释的症状**：§2.1-1/3、§2.2-2、§2.4-4、§2.7-1、§2.5-5（暗色阶梯）。

### RC5 · 动效被当作装饰，而不是状态传达

**命题**：`motion.css` 写了一套原语，但没有把"数据变化""层级转换""视图切换"绑定到动效上；没有"哪些变化必须有时间维度"的清单。于是原语使用率 0–1 次，数字跳变、图表瞬现、列表硬切。

**解释的症状**：§2.6 全部。

### RC6 · 缺少"原语唯一性"守卫，且门禁有 4 处盲区

**命题**：没有机制阻止"绕过原语再写一份"：7 套图表、2 套 sparkline、17 处手写卡片、6 种空态、死依赖。门禁覆盖了"值是否来自 token"，但有 4 处盲区：

| 盲区 | 事实 | 后果 |
|---|---|---|
| **G1** `check_contrast.py` R3 不解析 className 的 `/NN` alpha modifier | R3 检查 token 原始值 `border-subtle`（17%）→ 1.389:1 **通过**；`Card.tsx` 实际用 `border-border-subtle/45`（7.65%）→ **1.154:1** | 卡片边界不可见被判为合规 |
| **G2** R3 的参考表面取错 | 卡片边框实际绘制在**画布**上，规则却与 `surface-card` 比较 | 即使修 G1，参考面仍错 |
| **G3** `type-scale.test.ts` 不扫 SVG `fontSize=` | `DistanceMedalSvg` 实际 8.9px、`GpsTrack` 9px | 低于 11px 下限仍合规 |
| **G4** `type-scale.test.ts` 的 `TOKEN_PX` 与 `theme.css` 已漂移 | 11 档中 5 档不一致（body 16↔15、subheadline 13↔14、title3 20↔17、title2 22↔20、title1 24↔22、largeTitle 28↔26）；`--text-display-*` / `--text-metric-*` / `--text-conclusion` 完全未纳入 | 字号守卫与真实尺度脱节，且展示级字号无人看守 |

另：`check_web_tokens.py` docstring 写"面板半径 16px（`rounded-2xl`）"，实际 `--radius-2xl: 1.25rem` = 20px（与 `DESIGN.md` 一致），注释已过期。

**解释的症状**：§2.2-2/4/5、§2.4-1/7、§2.7-2、§2.3-5。

---

## 4. 症状 → 根因 → 方案 追溯矩阵

| 症状 | 根因 | 方案 |
|---|---|---|
| 移动端最大字号 24px、12px 泛滥 | RC1 + RC4 | P1（字号阶梯）+ P4（内容模型） |
| 页面无"脸"、品牌色 1.4% | RC1 + RC2 | P1（主卡）+ P2（HeroCard）+ P4 |
| 4 层控件条占首屏 23% | RC3 + RC4 | P4 |
| 底部栏透字 / tab 下划线 | RC6 | P0 |
| 32 种盒子样式、17 处手写卡片 | RC1 + RC6 | P2 |
| 卡片边界 1.154:1 | RC1 + RC6(G1/G2) | P0（门禁）+ P1（token）+ P2 |
| 7 档圆角、嵌套不同心 | RC1 + RC6 | P1 + P2 |
| `Card` accent 空实现 | RC1 | P2 |
| 6 种空态 | RC6 | P2 |
| 机器文案、术语、重复 chip | RC3 | P4 |
| 灰阶 ΔE 7.0 | RC1 | P1 |
| SVG 文字 8.9px | RC6(G3) | P0 |
| 7 套图表、图例关闭、高度 7 档 | RC6 + RC3 | P3 |
| 图表交互割裂（ECharts 无持久 crosshair） | RC6 | P3 |
| 图表颜色语义错位 / 路线色带冲突 | RC2 | P1 + P3 |
| 雷达、空环、只读仪表像滑杆 | RC3 | P3 |
| `Sparkline` 0 引用 | RC6 | P3 |
| 3 色相 42 角色 | RC2 | P1 |
| 训练页杏色 8.83% | RC2 + RC3 | P1 + P4 |
| 色盲 ΔE 3.2 / 0.1 | RC2 | P1 |
| 暗色阶梯 1.05–1.10 | RC4 | P7 |
| 地图黑块、`--color-gps-map-bg` 未用 | RC2 + RC6 | P0 + P3 |
| 动效原语 0–1 次使用 | RC5 | P5 |
| 首页 1482KB JS、0 动态 import | RC4 + RC6 | P6 |
| `uplot` 死依赖与死 CSS | RC6 | P0 |
| 主题切换画布闪空 | RC6 | P3 |

---

## 附录 A · 证据索引

| 主题 | 证据 |
|---|---|
| 字号 / 12px 泛滥 | 4 页 `getComputedStyle` 文本节点统计；`m-*-full.png` |
| 盒子样式 / 圆角 / 嵌套 | 4 页盒子指纹统计（53/32、47/27、45/28、55/27）；同心性检查 |
| 卡片边界 | `Card.tsx` 的 `border-border-subtle/45`；实测合成 `rgb(224,225,230)` vs 画布 `rgb(240,241,245)` = 1.154:1；R3 最小 alpha 11.8% |
| 配色占比 | 整页像素色相分桶（7 页 × 明暗） |
| 色盲 | token → OKLCH → sRGB → Viénot → ΔE76（10 组色对 × 4 种视觉） |
| 暗色阶梯 | 表面亮度比（1.099 / 1.050 / 1.102 / 1.112） |
| 图表 | 每页 canvas/svg 清单与尺寸；`buildTelemetryOption` 的 `legend.show: false`；`StreamMiniChart` 手势实现 |
| 性能 | 各路由 JS 响应体字节数（1482 / 1656 / 1654 / 2032KB）；`dynamic()` 0 处 |
| 门禁 | `check_contrast.py` 0 findings（baseline 空）；`check_web_tokens.py` 0 findings / 850 files；`type-scale.test.ts` 的 `TOKEN_PX` 与 `theme.css` 逐项对比 |
