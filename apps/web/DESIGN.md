# Running Man 设计系统 4.0 — Mist Violet & Clear Horizon

> 唯一代码真源是 `apps/web/app/globals.css`。本文档中每个 `--color-*`、`--text-*`、`--radius-*`、`--shadow-*` 与动效 token 表都与样式表中的 `:root`（浅色）和 `.dark`（深色）逐行对应，由 `scripts/check_design_tokens.py`、`scripts/check_web_tokens.py`、`scripts/check_contrast.py` 与 `apps/web/scripts/hex-ban.test.ts` 联合校验。组件代码中严禁出现裸十六进制色值或 Tailwind 原生色板类名。

---

## 1. 产品定位与视觉世界（Mobile-First Athlete Telemetry）

Running Man 是一套以移动端原生 App 体验为首要场景、同时兼顾桌面深度复盘的个人跑步与专项力量工作台，采用 **Mist Violet & Clear Horizon**（1 品牌主色 + 2 清透语义色 · 零绿色方案）：

- **浅色日光工作台（`:root`，默认启动主题）**：冷静浅云灰画布（`#F5F6FA`）+ 纯白内容卡 + 通透极浅侧栏（`--color-rail`）+ **克制薄雾紫品牌主色（`#645C8F`）** + **晴海蓝正向达标色（`#2884C4`）** + **暖杏琥珀预警短板色（`#D47F24`）**。
- **夜间遥测模式（`.dark`，一键切换）**：极暗曜石画布（`#0B0B0F`）+ 深墨紫灰内容卡（`#16161D`）+ 柔雾紫（`#A39BC9` / 主按钮 `#6A6196`）+ 清亮海蓝（`#60B2EE`）+ 柔暖杏（`#F0AD59`）。

### 色彩层级原则（`1 + 2` 与三阶微承载面）
1. **严格 1 主色 + 2 语义色，全站不用绿色**：薄雾紫（`--color-primary`）专注锚定品牌徽标、导航当前指示、90 天跑力曲线与主行动按钮（以及间歇结构图的 T 阈值峰值）；晴海蓝（`--color-fill-recovery` / `--color-domain-recovery`）统一负责就绪度弧仪、个人安全走廊、半马等效吻合、E 有氧热身与正维达标；暖杏琥珀（`--color-fill-warm` / `--color-domain-warm`）专职点亮轻微越界与唯一能力短板（如 ACWR、动力链缺项、跑鞋寿命）。
2. **三阶轻柔承载面（拒绝“白纸黑字表格感”与 AI 吵闹）**：每个语义色均拆分为极浅承载面（`--color-tint-recovery` / `--color-tint-warm`）、中阶安全带（`--color-band-recovery` / `--color-band-warm`）与高对比正文墨色（`--color-domain-*`），仅在「适度施压」胶囊、唯一短板行与跑鞋磨损卡使用轻底容器，避免大面积霓虹渐变。
3. **中性分段控件与开放式统计行**：`SegmentedTabs` 采用冷静云灰槽配白/深卡滑块；关键读数行采用 `StatStrip` 细分割线与无边框内嵌子卡 `rounded-xl`，告别 `1px` 密集网格。

### 文案与数据纪律
1. **以人为本、零虚构基准**：所有指标（VDOT 4 Distance Equivalence、就绪度、HRV/RHR/TSB/ACWR 个人 90 天基线走廊、80/20 极化、五大动力链、计划达成率）均严格源于真实 PostgreSQL 记录与运动生理学算法，禁止编造群组百分位排名或默认填充值。
2. **数值带单位、缺值藏单位**：统一 `NO_VALUE = "未记录"`；缺值不渲染 `0`、不写 `--` 或 `—`，也不拼接单位（如不可出现 `未记录 bpm`）。
3. **Mobile-First 原生 App 规范**：移动端去除了跨页 Web 品牌横幅，改为集成在「今日」单层顶栏中的跑者称呼、目标入口、同步按钮与主题切换；将「90 天基线就绪度 + 2×2 个人安全走廊 + E/T 磨砂间歇图 + `≥ 44px` 行动按钮」放进首屏；底栏固定 4 项中文原生 Tab（`今日 / 训练 / 分析 / 我的`），并在 `/activities/[id]` 与 `/strength` 二级沉浸页自动隐藏。

---

## 2. 信息架构：4 栏中国跑者原生模型

全站采用 **4 个核心一级 Tab（今日 · 训练 · 分析 · 我的）** + 聚焦子页与二级详情页，桌面端与移动端共享唯一真源 `apps/web/shared/config/nav-config.ts`：

| 层级 | 页面名称 | 路由 | 核心职责与排版骨架 |
|---|---|---|---|
| 一级 1 | **今日** | `/` | 跑者个人主驾驶舱（3 大内聚模块）：移动端首屏即达 VDOT 摘要条 + 240° 开放弧形就绪度（含扣分解释与待确认微调）+ 2×2 个人安全走廊 + E/T 双色磨砂间歇处方与分离行动按钮（记录打卡 / 本周课表）；下滑呈现 90 天 VDOT 趋势 + 四距离耐力等效对比表（含 `[ 耐力等效 \| 五区标尺 ]` 切换）、五维真实能力剖析与主目标里程碑 + 跑鞋磨损条；桌面端 7:5 + 8:4 等高并览。 |
| 一级 2 | **训练** | `/training` | 页头切换 `[ 周历 \| 月历 \| 记录 ]`（`?view=week \| month \| log`）并含「目标 / 力量 / 添加训练」快捷入口。周月双历首屏直达周期完成度与日程排课，台账页支持移动端紧凑筛选抽屉（下辖活动详情 `/activities/[id]` 与力量工作台 `/strength` 沉浸二级页，以及目标规划页 `/goals`）。 |
| 一级 3 | **分析** | `/analysis` | 四子镜头 `[ 能力演进 \| 负荷与恢复 \| 力量平衡 \| 身体基线 ]`（默认落地 **`能力演进`**）+ 周期切换，每视图配结论置顶与可追踪 ECharts 图表。 |
| 一级 4 | **我的** | `/me` | 个人中心与系统配置一体化工作区：整合跑者画像/PB 与生理参数分区校准、Intervals.icu 数据源同步与动作库导入、跑鞋装备与赛事台账、外观主题与账号安全（PC 侧栏与移动端底栏直达，保留 `/settings` 与 `/profile` 兼容 308 跳转）。 |
| 规划子页 | **目标** | `/goals` | 赛事目标制定、周期化分期时间轴（基础 / 进阶 / 专项 / 减量）、当前预测、里程碑推进与新手一键预设模板（从今日目标胶囊、训练工具栏与桌面侧栏进入）。 |
| 外围 | **认证 / 分享** | `/login` `/register` `/share/[token]` | 居中单卡极简认证；免登录只读单课复盘战报。 |

兼容性路由：`/calendar` → `/training`；`/activities`（精确索引）→ `/training?view=log`；`/settings`、`/profile` → `/me`（其中 `?section=strength` → `/strength`）。

---

## 3. 画布、表面层级与同心几何约束

### 3.1 表面层级与对比规范
严禁在标准内容卡上叠放厚重 `1px` 表格笼网或单侧彩色竖条装饰，严禁玻璃模糊修饰正文内容卡（毛玻璃仅限顶栏与底部原生导航壳层）：

| 级别 | 用途 | 表面处理 |
|---|---|---|
| L0 画布 | `--color-surface-sunken` 底层工作区背景 | 冷静浅云灰 `#F5F6FA` / 极暗曜石 `#0B0B0F` |
| L1 侧栏 / 色调容器 | `--color-rail` / `--color-surface-subtle` / `--color-surface-overlay` | 通透侧栏与 `12px–14px` 无框内嵌区 |
| L2 标准卡 | `--color-surface-card` 常规内容卡 | `rounded-2xl`（`16px–20px`），轻盈漫反射微影 `--shadow-card` + 细微 `--color-border-subtle` |
| 焦点英雄卡 | `--color-surface-dark` 特殊深色容器 | 深曜雾紫暗板配高对比亮字 |
| L3 悬浮层 | `--color-surface-raised` 对话框、下拉菜单、侧滑抽屉 | `--shadow-elevated` / `--shadow-sheet` |
| L4 激活态 | `--color-surface-active` 悬停按压态与刻度轨底 | 冷静中性灰轨道底 |

### 3.2 同心圆角与全胶囊信号规律
- **外卡片容器**：`rounded-2xl`（`20px`）搭配轻柔漫反射微影。
- **卡内色调容器 / 生理走廊微卡 / 短板高亮块**：`rounded-xl`（`14px`），仅预警块可配极细语义边框。
- **交互控件**：`rounded-lg`（`12px`，桌面按钮 `≥ 40px` / 移动端主触控与底栏 Tab `≥ 44px`，分段滑块 `8px`）。
- **状态胶囊、移动 Tab 激活衬底、线性进度与安全走廊带**：全圆角胶囊（`rounded-full`）。

---

## 4. 色彩 Token 契约（`:root` 浅色 | `.dark` 深色）

### 4.1 表面、浅底洗色、文字、边框与品牌域色

| Token | 日间值 | 夜间值 | 用途 |
|---|---|---|---|
| `--color-surface-sunken` | `oklch(0.971 0.006 268)` | `oklch(0.148 0.012 282)` | 全局浅云灰或极暗曜石画布底 |
| `--color-rail` | `oklch(0.990 0.003 270)` | `oklch(0.175 0.013 282)` | 桌面侧栏与移动底栏壳层底 |
| `--color-surface-overlay` | `oklch(0.952 0.008 270)` | `oklch(0.238 0.016 282)` | 分段槽与次按钮底 |
| `--color-surface-card` | `oklch(1 0 0)` | `oklch(0.205 0.015 282)` | 标准内容卡与激活滑块 |
| `--color-surface-raised` | `oklch(1 0 0)` | `oklch(0.285 0.018 282)` | 浮层抽屉与弹出菜单 |
| `--color-surface-active` | `oklch(0.930 0.011 272)` | `oklch(0.275 0.018 282)` | 按下态与进度轨道底 |
| `--color-surface-base` | `oklch(0.986 0.004 270)` | `oklch(0.188 0.014 282)` | 顶栏与基础容器底 |
| `--color-surface-subtle` | `oklch(0.968 0.007 268)` | `oklch(0.222 0.016 282)` | 生理走廊微卡与表头底 |
| `--color-surface-dark` | `oklch(0.245 0.032 288)` | `oklch(0.235 0.028 288)` | 深曜雾紫焦点容器底 |
| `--color-surface-dark-elevated` | `oklch(0.300 0.036 288)` | `oklch(0.295 0.032 288)` | 深色容器内嵌提升子块 |
| `--color-surface-dark-soft` | `oklch(0.205 0.026 288)` | `oklch(0.195 0.022 288)` | 深色容器内部过渡轨道 |
| `--color-tint-strain` | `oklch(0.958 0.014 290)` | `oklch(0.242 0.026 290)` | 薄雾紫微浅承载底 |
| `--color-tint-recovery` | `oklch(0.958 0.020 242)` | `oklch(0.242 0.036 242)` | 晴海蓝正向微浅承载底 |
| `--color-tint-sleep` | `oklch(0.960 0.016 268)` | `oklch(0.242 0.028 268)` | 静靛域微浅承载底 |
| `--color-tint-warm` | `oklch(0.966 0.026 65)` | `oklch(0.252 0.038 66)` | 暖杏琥珀短板或预警浅底 |
| `--color-band-recovery` | `oklch(0.591 0.129 244.1 / 24%)` | `oklch(0.736 0.119 242.4 / 26%)` | 个人安全走廊晴海蓝区带 |
| `--color-band-warm` | `oklch(0.674 0.143 61.5 / 25%)` | `oklch(0.795 0.127 70.3 / 26%)` | 个人走廊暖杏警戒区带 |
| `--color-text-primary` | `oklch(0.192 0.013 282)` | `oklch(0.970 0.006 282)` | 主标题正文与核心读数 |
| `--color-text-secondary` | `oklch(0.395 0.020 282)` | `oklch(0.840 0.015 282)` | 次级说明与表格辅字 |
| `--color-text-muted` | `oklch(0.455 0.018 282)` | `oklch(0.755 0.018 282)` | 标签单位图注与时间戳 |
| `--color-text-inverse` | `oklch(0.996 0.002 270)` | `oklch(0.165 0.014 282)` | 反白文字 |
| `--color-ink` | `oklch(0.192 0.013 282)` | `oklch(0.970 0.006 282)` | 高对比主墨色 |
| `--color-on-dark` | `oklch(0.985 0.004 275)` | `oklch(0.975 0.006 280)` | 深色容器主文字 |
| `--color-on-dark-soft` | `oklch(0.885 0.014 282)` | `oklch(0.845 0.015 282)` | 深色容器副说明与单位 |
| `--color-primary` | `oklch(0.504 0.080 290.4)` | `oklch(0.525 0.076 291)` | 薄雾紫主行动按钮与品牌标识 |
| `--color-accent` | `oklch(0.504 0.080 290.4)` | `oklch(0.525 0.076 291)` | 强调填充与当前项标识 |
| `--color-accent-strong` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 交互文本与选中文字强调 |
| `--color-on-primary` | `oklch(0.996 0.002 270)` | `oklch(0.996 0.002 270)` | 主按钮前景白字 |
| `--color-on-accent` | `oklch(0.996 0.002 270)` | `oklch(0.996 0.002 270)` | 强调块前景白字 |
| `--color-chart-accent` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 图表主趋势重点线 |
| `--color-ring` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 键盘焦点环 |
| `--color-primary-active` | `oklch(0.448 0.078 290)` | `oklch(0.470 0.075 291)` | 主按钮按压态 |
| `--color-primary-disabled` | `oklch(0.860 0.025 288)` | `oklch(0.320 0.032 288)` | 主按钮禁用态 |
| `--color-chrome-accent` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 导航壳层激活细标 |
| `--color-domain-strain` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 薄雾紫负荷或阈值文本 |
| `--color-domain-recovery` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 晴海蓝正向达标文本 |
| `--color-domain-sleep` | `oklch(0.445 0.088 265)` | `oklch(0.785 0.085 268)` | 静靛夜间恢复域文本 |
| `--color-domain-warm` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 暖杏琥珀短板预警文本 |
| `--color-fill-strain` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 薄雾紫非文本进度填充 |
| `--color-fill-recovery` | `oklch(0.591 0.129 244.1)` | `oklch(0.736 0.119 242.4)` | 晴海蓝弧仪与进度填充 |
| `--color-fill-sleep` | `oklch(0.560 0.105 268)` | `oklch(0.720 0.095 268)` | 静靛非文本进度填充 |
| `--color-fill-warm` | `oklch(0.674 0.143 61.5)` | `oklch(0.795 0.127 70.3)` | 暖杏琥珀短板进度填充 |
| `--color-border-subtle` | `oklch(0.24 0.015 275 / 17%)` | `oklch(1 0 0 / 16%)` | 卡片细边与分割线 |
| `--color-border-default` | `oklch(0.24 0.015 275 / 24%)` | `oklch(1 0 0 / 23%)` | 输入框与控件边框 |
| `--color-border-strong` | `oklch(0.24 0.015 275 / 35%)` | `oklch(1 0 0 / 34%)` | 聚焦高亮边框 |
| `--color-border-dark` | `oklch(1 0 0 / 20%)` | `oklch(1 0 0 / 18%)` | 深色容器分割线 |

### 4.2 数据语义色（晴海蓝 × 薄雾紫 × 暖杏琥珀 · 零绿色五区热力渐进）

| Token | 日间值 | 夜间值 | 含义 |
|---|---|---|---|
| `--color-ctl` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 体能或稳态达标（晴海蓝） |
| `--color-atl` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 疲劳或阈值负荷（薄雾紫） |
| `--color-tsb` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 状态与预警趋势（暖杏琥珀） |
| `--color-ctl-blue` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 体能曲线别名 |
| `--color-atl-magenta` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 疲劳曲线别名 |
| `--color-tsb-gold` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 状态曲线别名 |
| `--color-hr-rest` | `oklch(0.455 0.155 15)` | `oklch(0.785 0.135 16)` | 静息心率与极值风险 |
| `--color-sleep` | `oklch(0.445 0.088 265)` | `oklch(0.785 0.085 268)` | 睡眠曲线与夜间恢复 |
| `--color-weight` | `oklch(0.445 0.095 220)` | `oklch(0.805 0.095 220)` | 体重趋势曲线 |
| `--color-success` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 正向达标与在轨状态 |
| `--color-warning` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 轻微偏高与短板提示 |
| `--color-error` | `oklch(0.455 0.155 15)` | `oklch(0.785 0.135 16)` | 错误与高风险提示 |
| `--color-info` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 信息状态标识 |
| `--color-recovery-good` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 恢复良好 |
| `--color-recovery-moderate` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 适度注意 |
| `--color-recovery-poor` | `oklch(0.455 0.155 15)` | `oklch(0.785 0.135 16)` | 恢复不足 |
| `--color-goal-on-track` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 目标在轨 |
| `--color-goal-behind` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 目标略滞后 |
| `--color-goal-at-risk` | `oklch(0.455 0.155 15)` | `oklch(0.785 0.135 16)` | 目标风险 |
| `--color-zone-1` | `oklch(0.740 0.065 242)` | `oklch(0.540 0.060 242)` | 轻松恢复区（浅云蓝） |
| `--color-zone-2` | `oklch(0.591 0.129 244.1)` | `oklch(0.736 0.119 242.4)` | 有氧耐力区（晴海蓝） |
| `--color-zone-3` | `oklch(0.565 0.095 272)` | `oklch(0.710 0.088 270)` | 马拉松节奏区（靛紫蓝） |
| `--color-zone-4` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 乳酸阈值区（薄雾紫） |
| `--color-zone-5` | `oklch(0.674 0.143 61.5)` | `oklch(0.795 0.127 70.3)` | 最大摄氧与重复区（暖杏） |
| `--color-data-emphasis` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 重点数据强调 |
| `--color-load-heatmap` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 负荷热力条 |
| `--color-calendar-today` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 日历今日指示 |
| `--color-active-phase` | `oklch(0.504 0.080 290.4)` | `oklch(0.712 0.067 292.6)` | 当前备赛阶段指示 |
| `--color-sport-run` | `oklch(0.437 0.074 289.8)` | `oklch(0.790 0.068 292.6)` | 跑步 |
| `--color-sport-virtualrun` | `oklch(0.445 0.088 265)` | `oklch(0.785 0.085 268)` | 室内跑 |
| `--color-sport-trailrun` | `oklch(0.455 0.112 245.5)` | `oklch(0.818 0.095 241.5)` | 越野跑 |
| `--color-sport-ride` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 骑行 |
| `--color-sport-virtualride` | `oklch(0.465 0.108 70)` | `oklch(0.840 0.100 76)` | 室内骑行 |
| `--color-sport-bike` | `oklch(0.465 0.116 59.5)` | `oklch(0.848 0.105 71.5)` | 自行车 |
| `--color-sport-swim` | `oklch(0.445 0.095 220)` | `oklch(0.805 0.095 220)` | 游泳 |
| `--color-sport-walk` | `oklch(0.455 0.085 240)` | `oklch(0.795 0.080 240)` | 步行 |
| `--color-sport-hike` | `oklch(0.450 0.095 230)` | `oklch(0.800 0.085 230)` | 徒步 |
| `--color-sport-alpineski` | `oklch(0.445 0.105 255)` | `oklch(0.805 0.095 255)` | 滑雪 |
| `--color-sport-workout` | `oklch(0.460 0.112 48)` | `oklch(0.835 0.105 56)` | 力量与体能训练 |
| `--color-sport-weighttraining` | `oklch(0.455 0.118 38)` | `oklch(0.825 0.110 46)` | 器械力量 |
| `--color-gps-map-bg` | `oklch(0.958 0.008 270)` | `oklch(0.175 0.013 282)` | 轨迹地图底板 |
| `--color-gps-map-grid` | `oklch(0.865 0.012 272)` | `oklch(0.275 0.018 282)` | 轨迹网格线 |

---

## 5. 字阶、间距、圆角与阴影 Token

### 5.1 字体与字阶
中文优先调用系统原生高质量无衬线字体（`PingFang SC` / `HarmonyOS Sans SC` / `MiSans` / `Hiragino Sans GB` / `Microsoft YaHei`，零额外 1 MB 中文网字包加载阻塞），拉丁正文与全站数值统一使用 `Space Grotesk` + 系统无衬线字体并开启 `tabular-nums` 等宽对齐特性（告别编程等宽字体的点状零与宽句点，仅技术日志使用系统 `ui-monospace`）。移动端输入控件保持 `≥ 16px` 防止 iOS 聚焦缩放；中文最小字体不低于 `12px`，`11px` 仅允许用于纯英文与数字刻度。

| Token | 值 | 行高 | 用途 |
|---|---|---|---|
| `--text-metric-xl` | `2.5rem` | 1.05 | 焦点倒计时与核心评分 |
| `--text-metric-lg` | `1.625rem` | 1.12 | 指标卡核心读数 |
| `--text-display-sm` | `1.5rem` | 1.25 | 桌面页面主标题 |
| `--text-title2` | `1.25rem` | 1.3 | 指标带读数与卡标题 |
| `--text-body` | `0.9375rem` | 1.55 | 常规正文 |
| `--text-subheadline` | `0.875rem` | 1.45 | 表格行筛选器与按钮文字 |
| `--text-caption1` | `0.75rem` | 1.4 | 中文最小标签单位与时间 |

### 5.2 同心圆角、阴影与动效

| Token | 值 | 用途 |
|---|---|---|
| `--radius-md` | `0.5rem` | 分段内滑块与小色标方点 |
| `--radius-lg` | `0.75rem` | 按钮输入框下拉框与子片 |
| `--radius-xl` | `0.875rem` | 无边框色调容器与生理走廊微卡 |
| `--radius-2xl` | `1.25rem` | 全站内容卡与工作台主面板 |
| `--radius-3xl` | `1.75rem` | 模态弹层与移动底部抽屉 |
| `--duration-instant` | `100ms` | 悬停颜色响应 |
| `--duration-press` | `80ms` | 点按微反馈 |
| `--duration-fast` | `180ms` | 分段滑动与路由淡入 |
| `--duration-normal` | `260ms` | 抽屉滑出与进度过渡 |
| `--ease-default` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 默认交互缓动 |
| `--ease-enter` | `cubic-bezier(0.16, 1, 0.3, 1)` | 进场与主题平滑过渡 |

| Token | 日间值 | 夜间值 | 用途 |
|---|---|---|---|
| `--shadow-card` | `0 1px 3px rgba(20, 20, 32, 0.045), 0 4px 12px rgba(20, 20, 32, 0.025)` | `0 1px 2px rgba(0, 0, 0, 0.34)` | 冷静漫反射卡片微影 |
| `--shadow-panel` | `0 8px 24px rgba(20, 20, 32, 0.08)` | `0 8px 24px rgba(0, 0, 0, 0.44)` | 焦点板与重要浮层 |
| `--shadow-elevated` | `0 18px 42px rgba(20, 20, 32, 0.14)` | `0 20px 56px rgba(0, 0, 0, 0.58)` | 对话框与下拉菜单 |
| `--shadow-sheet` | `0 -8px 28px rgba(20, 20, 32, 0.12)` | `0 -14px 40px rgba(0, 0, 0, 0.62)` | 侧滑或底部抽屉 |

---

## 6. 标准基础原语与线性遥测图件

全站 `shared/layout/` 与 `shared/ui/` 收敛为以下基础原语，图表统一基于 ECharts `TelemetryChart` 与线性微仪表：

- **壳层 (4)**：`AppShell`（PC 左 `SidebarNav` + 移动原生顶栏 & 带图标 `BottomTabBar`）、`PageHeader`、`PageGrid`
- **展示与微仪表 (7)**：`Card`、`InsetBlock`、`StatStrip`、`LinearGauge`（含个人安全走廊）、`ProportionBar`、`DataTable`、`Badge` + `ReadinessArcGauge`（240° 开放弧形仪表）
- **控件 (5)**：`Button`、`SegmentedTabs`、`Input` / `PaceInput`、`Select` / `Checkbox` / `Switch`、`FilterBar`
- **交互与图表 (5)**：`Drawer`、`Dialog` / `ConfirmDialog`、`EmptyState` / `Skeleton`、`Toast` / `MetricHelpTip` / `ThemeToggle`、**`TelemetryChart`**

---

## 7. 断点与响应式规则（Mobile-First）

| 断点 | 宽度 | 导航壳层 | 首屏优先策略 |
|---|---|---|---|
| 手机竖屏 / 横屏（主场景） | `< 768px` | 顶部原生用户状态条（带主题与设置图标）+ 底部 4 栏带图标 `BottomTabBar`（`64px`） | 首屏紧贴顶栏展示 VDOT 摘要条 + **就绪度开放弧仪 + 2×2 个人安全走廊 + E/T 双色磨砂间歇图 + 主按钮**（`ctaBottom ≤ 780px`），四距离表与五维剖析下滑直达 |
| 平板竖屏 | `768px – 1023px` | 顶部栏 + `BottomTabBar` | 居中流式双列自适应 |
| 桌面辅助复盘工作台 | `≥ 1024px` | 固定左侧 `SidebarNav`（`216px` 浅色壳层，底部收纳设置与同步状态） | 右侧 `max-w-[1320px]` 12 列等高栅格：上排 7:5（VDOT/四距离表 + 就绪度/处方），下排 8:4（五维剖析 + 主目标/跑鞋） |
