# DESIGN.md — Material 3 Expressive 工程规范

> 唯一视觉与交互真源。适用于 `src/components/`、`src/index.css` 及任何界面文案改动。
> 与代码冲突时以 `src/index.css` 实际值为准，并回改本文件；两者不允许长期不一致。
> 新增视觉状态：先补 Token 与本文章节，再改组件。

**四条硬约束**：§2 文案铁律 · §5 组件映射表 · §6 导航栈与手势 · §8 禁用黑名单。违反任一条视为实现错误。

## 1. 适用范围与官方对齐

本项目是 Capacitor 打包的移动端 WebView 应用（Brawl Stars BP 助手），不是通用组件库。只落地 M3 Expressive 中与「原生手感 + 信息密度」直接相关的部分，其余裁剪。

| 维度 | M3 Expressive 官方 | 本项目落地 | 差异原因 |
| --- | --- | --- | --- |
| 形状 | 10 档圆角尺度：0 / 4 / 8 / 12 / 16 / 20 / 28 / 32 / 48 / full | 只用 4（组内角）、16（弹层顶）、18（独立卡）、20（组首末与分段）、9999（药丸） | 28 及以上会让信息密集卡片失去边界感 |
| 色彩 | `surface` + 5 级 container，primary / secondary / tertiary 三组角色 | `surface` + 4 级 container，primary / primary-container / secondary-container / outline(-variant) | 无 tertiary；业务语义色（阵营 / 评级 / `!!`）独立于动态色 |
| 动效 | motion physics：springs 分 spatial（带回弹）与 effects（不回弹），各三档速度 | CSS 双曲线近似：进场 `cubic-bezier(0.22, 1, 0.36, 1)`、退场 `cubic-bezier(0.4, 0, 1, 1)`，关键帧 72% 处做过冲 | WebView 无 spring API；曲线 + 过冲关键帧等价于 spatial spring 的落位手感 |
| 边到边 | targetSdk ≥ 35 强制 edge-to-edge，底栏绘制在系统导航栏之后 | `viewport-fit=cover` + `env(safe-area-inset-*)`，`--nav-h` 为底栏高度唯一来源 | 关于主 Tab 额外做「底栏与底板同色」的无缝融合 |

官方参考（改视觉前先读对应页）：[圆角尺度](https://m3.material.io/styles/shape/corner-radius-scale) · [色彩角色](https://m3.material.io/styles/color/roles) · [动效物理](https://m3.material.io/styles/motion/overview/how-it-works) · [Expressive 总览](https://m3.material.io/blog/building-with-m3-expressive) · [Android edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge)

## 2. 文案铁律（信息密度）

### 2.1 自解释原则

**凡是「图标 + 名称」已经说清的控件，严禁再加解释性副标题。** 这是本项目最高优先级的文案规则，优先级高于任何"补充说明"的冲动。

| 场景 | 正确 | 错误 |
| --- | --- | --- |
| 音量行 | 图标 + 「音效音量」+ 右侧 `92%` | 再加一行「拖动滑块调整音量大小」 |
| 开关行 | 图标 + 「色彩微染」+ 开关 | 再加一行「给卡片与强调色掺一点同色系」 |
| 导航行 | 图标 + 「外观」+ `›` | 再加一行「主题模式与强调色设置」 |
| 状态行 | 「数据日期」+ `2026-11-28` | 「数据日期」+「数据来自远程更新，每日同步」 |

判定方法：删掉副标题后，用户是否仍能 100% 知道这一行做什么？能，就删。

### 2.2 长度与语言

| 项 | 规则 |
| --- | --- |
| 可见标题 | ≤ 8 汉字 / ≤ 24 拉丁字符，超了改词不改字号 |
| 状态值 | ≤ 6 字符（`92%`、`未知`、`2026-11-28`），用 `tabular-nums` 对齐 |
| 分组标题 | ≤ 4 汉字（外观 / 数据 / 语言 / 关于） |
| 三语同步 | `src/i18n/locales/zh-CN.json` / `zh-TW.json` / `en.json` 必须同 key、同序、同语义；`zh-TW` 用繁体字形（設定 / 資料 / 戰績），`en` 用短名词短语 |
| 语气 | 陈述，不用「请」「您可以」「建议」；动词开头 |
| `aria-label` | 允许比可见文案长（供读屏），但不能塞技术细节 |

### 2.3 面向玩家只回答三件事

1. 数据是哪一天的
2. 能不能更新
3. 去哪里下载 / 反馈

**禁词**：算法、公式、贝叶斯、Log5、CDN、SHA、超时秒数、重试次数、降级顺序、schema、IndexedDB、缓存版本。失败提示只到「拉取失败，请检查网络后重试」为止。

### 2.4 存量待收敛（不在本次改动范围）

`settings.monetHint`、`settings.paletteOnlyDark`、`settings.accentOnlyMonet` 三处属于解释性副标题 / 说明句，后续 UI 迭代时按 §2.1 收敛。新代码不得再引入同类文案。

## 3. 色彩与动态主题令牌

### 3.1 `--m3-*` 角色表（`src/index.css` `:root`）

| Token | 深色 / OLED | 浅色 | 用途 |
| --- | --- | --- | --- |
| `--m3-surface` | `var(--app-bg)` | 同 | 页面底板 |
| `--m3-surface-container` | `var(--card-bg)` | 同 | 卡片面、底栏 |
| `--m3-surface-container-high` | `rgb(var(--c-raised))` `#262D36` / OLED `#20242A` | `#EDF1F7` | 内嵌面、浮层 |
| `--m3-surface-container-highest` | `rgb(var(--c-press))` `#333B46` | `#E2E8F0` | 滑块未激活轨、开关关闭轨 |
| `--m3-primary` | `#AECBFA` | `#24548F` | 实心强调、开关开启、新版本红点 |
| `--m3-on-primary` | `#0A2545` | `#FFFFFF` | primary 之上的字与图标 |
| `--m3-primary-container` | `#1B3A5C` | `#D7E3FF` | 分段选中填充 |
| `--m3-on-primary-container` | `#D7E3FF` | `#0A2E5C` | 分段选中字 |
| `--m3-secondary-container` | `#2E3A4A` | `#DDE3ED` | 底栏选中药丸 |
| `--m3-on-secondary-container` | `#C9D6E8` | `#2B3543` | 药丸内图标与标签 |
| `--m3-outline` | `#8A94A6` | `#747F91` | 开关关闭描边、底栏未选中 |
| `--m3-outline-variant` | `#414755` | `#C4CAD5` | 弱描边（不与 `outline` 混用） |

### 3.2 背景分层（微染关闭 → 开启）

| 层 | 变量 | 微染关 | 微染开 · 深 | 微染开 · 浅 |
| --- | --- | --- | --- | --- |
| 底板 | `--app-bg` | `rgb(var(--c-app))` | `color-mix(c-app 95%, accent 5%)` | 同 95/5 |
| 卡片 | `--card-bg` | `rgb(var(--c-card))` | `color-mix(c-card 91%, accent 9%)` | 94/6 |
| 浮层选单 | `--menu-bg` | `#242426` / `#FFFFFF` | `color-mix(#242426 92%, accent 8%)` | `#FFFFFF` 94/6 |
| OLED 底板 | `--app-bg` | `#000000` | `#000000`（恒定） | — |

卡片恒比底板亮一档，层级只靠明度差，不靠描边。

### 3.3 派生与兜底（改这条链前先读）

- **两行同属性**是有意为之：第一行纯色给老 WebView 兜底，第二行才是 `color-mix`。新增派生变量必须保留这个写法。
- **特异性**：`:root[data-monet='on']`（0,2,0）压过 `:root:not([data-theme='light'])`（0,2,0），靠源码顺序取胜；OLED 用 `:root[data-theme='oled'][data-monet='on']`（0,3,0）。
- **自定义色**：`--custom-accent-rgb` / `--custom-accent-alpha` / `--custom-accent-on` 由 `themeStore` 与 `index.html` 内联脚本双写；`--custom-accent-on` 按相对亮度 0.42 阈值在 `#101319` / `#FFFFFF` 之间选。
- **浅色压深**：预设色走 `--accent: color-mix(accent-rgb 58%, #0f172a)`；`data-accent='custom'` 不压深，用户选什么就是什么。
- **预设**：`mint 124 232 216` / `sky 122 162 247` / `violet 183 148 244` / `amber 246 173 85` / `sakura 246 135 179`。
- **对比度硬线**：正文与容器 ≥ 4.5:1（WCAG AA）。`--c-faint` 深色 `#888888`（卡片上 4.8:1）、浅色 `#6A707E`（4.96:1）已校准，**禁止再压暗**。
- 微染关闭时严格单色：分组标题 `#8E8E93` / `#6E6E73`，列表图标 `#E5E5EA` / `#1C1C1E`。

### 3.4 受保护业务语义色（不随 `--accent` 变）

| 类别 | Token / 类名 |
| --- | --- |
| BP 阵营 | `--c-ally` `#3B82F6`、`--c-enemy` `#EF4444`（浅色 `37 99 235` / `220 38 38`） |
| 复盘 9 档 | `.grade-brilliant` `.grade-great` `.grade-best` `.grade-good` `.grade-book` `.grade-inaccuracy` `.grade-mistake` `.grade-miss` `.grade-blunder` |
| `!!` 特效 | `.brilliant-glow`、`--c-brilliant` `#22D3EE`、`.animate-brilliant-sweep/-ring/-flash` |
| 语义固定 | `--c-gold` `#FCD34D`、`--c-strong` `#22C55E`、`--c-danger` `#F87171`、`.tone-orange`、`.ban-active-glow`、`--c-mark` `#C4B5FD` |

### 3.5 硬规则

**组件内禁止出现十六进制色值、`rgba()` 字面量、Tailwind 色阶（`sky-*` / `cyan-*` / `blue-*` / `slate-*`）。** 一律走 `--m3-*`、`--c-*` 或语义类（`bg-surface` / `text-muted` / `text-accent` / `bg-accent-soft` / `bg-app`）。

## 4. 空间、圆角与 Edge-to-Edge

### 4.1 圆角

| 值 | 用在哪 | 来源 |
| --- | --- | --- |
| `4px` | 组内相邻角（`.m3-item`、`.m3-segment` 默认） | `index.css` |
| `16px` | 底部抽屉 / 居中弹窗顶部（`rounded-t-2xl`） | 组件类 |
| `18px` | 独立卡 `.card` / `.list-card` | `--radius-card` |
| `20px` | 组首末角、`.theme-card`、分段选中药丸、主按钮 | `index.css` |
| `14px` | 二级页返回键 `.subpage-back` | `index.css` |
| `28px` | 预测性返回时前景子页的卡片圆角（手势内 `0 → 28px` 动态） | `SWIPE_BACK_RADIUS_PX` |
| `10px` | 调色盘色块 | `ThemeColorSheet.tsx` |
| `9999px` | 药丸、圆形、滑块轨道 | — |

`--radius-card-lg: 28px` 已声明但仍无 CSS 引用：手势那一档走 `SWIPE_BACK_RADIUS_PX`（同值），将来做 28px 大弹层时用变量，不要写死像素。嵌套圆角遵循光学圆角：外圆角 − 间距 ≈ 内圆角。

### 4.2 分段卡片

| 对象 | 数值 |
| --- | --- |
| `.m3-group` | `display:flex; flex-direction:column; gap:3px` |
| `.m3-item` | `background:var(--card-bg); border-radius:4px; overflow:hidden` |
| 首项 | 顶边 `20px` |
| 末项 | 底边 `20px`（`:last-child` 或「后面不再有 `.m3-item`」，兼容展开区插入） |
| 唯一项 | 四角 `20px` |
| 组内嵌行 | `.m3-item .m3-item` → 透明底 + `radius:0`，不再成卡 |
| State Layer | 仅 `button.m3-item`：`inset 0 0 0 9999px rgb(255 255 255/.06)`，浅色 `rgb(var(--c-press)/.45)`，仅 `@media (hover:none)` |

组内**不画 1px 分割线**，行与行只靠 3px 缝隙与卡片明度差分隔。

### 4.3 排版与间距标尺

**全局字体栈（唯一来源）**：`html` / `body` / `#root`（`src/index.css`）与 Tailwind `fontFamily.sans`（`tailwind.config.js`）必须同为

```css
font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
```

`system-ui` 必须排在最前：Android WebView 靠它完整遵循用户当前手机系统设置的默认字体（MiSans / Roboto / Noto Sans 等）。**禁止**在 `system-ui` 与 `sans-serif` 之间插入 `"Microsoft YaHei"`、`PingFang SC`、`Hiragino Sans GB`、`SimHei` 等具体中文字体名——一旦插入，用户系统字体的选择就会被顶掉；**禁止**用 `@font-face` 打包外部中文字体文件。等宽场景（数字、代码）沿用 `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`，保持不变。

| 对象 | 数值 |
| --- | --- |
| `.page-head` | `padding: calc(env(safe-area-inset-top) + 26px) 20px 20px`（设置页 `.settings-page-head` 左右内距归零） |
| `.page-title` | `30px / 600 / 1.18 / -0.02em`（设置页用 `font-medium`） |
| `.subpage-head` | `padding: calc(env(safe-area-inset-top) + 16px) 16px 20px`，`gap:12px` |
| `.subpage-back` | `40×40`，`radius:14px`，`margin-left:-8px` |
| `.subpage-title` | `32px / 500 / 1.18 / -0.02em` |
| `.section-label` | `14px / 600`，`margin: 0 0 10px`，`padding: 0 4px`（设置页 0） |
| `.list-row` / `ROW_BASE` | `min-height:64px`，`padding:16px`，`gap:14px` |
| `.list-title` | `17px / 500 / 1.25` |
| `.list-subtitle` | `13px`，`margin-top:3px`（仅在确有必要时使用，见 §2.1） |
| `.list-icon` | `22×22`，`flex:0 0 22px` |
| `.list-trailing` | `13px`，`gap:6px` |
| 触控热区 | 最小 `48px`；`--tap-sm:34px`、`--chip-h:26px`、`--avatar:38px` 需外扩后才可用于主操作 |

矮视口 `@media (max-height:660px) and (orientation:portrait)`：`--slot-h/--slot-avatar-w:44px`、`--slot-gap:3px`、`--ban-max:32px`、`--act-h:34px`、`--draft-pt/pb/gap:4px`。

### 4.4 Edge-to-Edge 与安全区

| 项 | 规则 |
| --- | --- |
| 视口 | `index.html` 必须有 `viewport-fit=cover` |
| 底栏高度 | `--nav-h: calc(68px + env(safe-area-inset-bottom, 0px))` 是**唯一**来源，禁止在别处再写 `68px` 或 `100vh` 估算 |
| 底栏自身 | `.m3-nav { height: var(--nav-h); padding-bottom: env(safe-area-inset-bottom) }`，无 `border-top` |
| 顶部 | `.page-head` / `.subpage-head` 自己吃 `env(safe-area-inset-top)`；`.safe-top` 仅供其他容器 |
| 顶部渐隐 | `.page-veil` 高 `calc(env(safe-area-inset-top) + 24px)`，`--app-bg` 42% → 72% 混透明 → 全透 |
| 版本提示条 | 出现时 `.has-update-banner`：`.page-head` 顶距 18px、`.subpage-head` 12px、`.safe-top` 归零 |
| 有底栏页面 | `.has-bottom-nav` 把 `--draft-pb` 收成 `8px`，避免重复垫安全区 |
| 滚动内容让位 | 底部留白 `calc(var(--nav-h) + 32px)`（`.about-foreground`），最后一张卡要能完整滚到栏上方 |

**无缝融合（关于主 Tab 的 edge-to-edge 特例）**：页面层 `marginBottom: calc(0px - var(--nav-h))` 让底板与氛围光画到屏幕最底端；`.about-main-tab .m3-nav` 背景改成 `var(--app-bg)`、`.m3-nav-dot` 描边改 `var(--app-bg)`、`.page-veil` 隐藏。**禁止**给底栏加顶线、描边或与底板不同色的实色块——那会在栏上沿留下一道硬截断线。

## 5. 组件映射表（强制复用）

### 5.1 需求 → 必须使用的组件 / 类名

| UI 需求 | 必须使用 | 位置 |
| --- | --- | --- |
| 任何滑块（音量、透明度、数值） | `M3ExpressiveSlider` | `src/components/M3ExpressiveSlider.tsx` |
| 设置 / 关于的分组列表 | `.m3-group` + `.m3-item`（`Group` / `ListRow`） | `src/components/SettingsView.tsx` |
| 开关 | `Toggle`（`.m3-switch` + `.m3-switch-thumb` + `-icon-on/off`） | `src/components/SettingsView.tsx` |
| 四档主题切换 | `.m3-segment-group` + `.m3-segment` | `src/index.css` |
| 一级底部导航 | `BottomNav`（`.m3-nav` / `-grid` / `-tab` / `-pill` / `-icon` / `-label` / `-dot`） | `src/components/BottomNav.tsx` |
| 一级页头 + 顶部渐隐 | `PageTitle` + `PageVeil`（`.page-head` / `.page-title` / `.page-veil`） | `src/components/PageHeader.tsx` |
| 二级页头 | `SubpageHeader` 或 `SettingsSubpage`（`.subpage-head` / `.subpage-back` / `.subpage-title`） | 同上 / `SettingsView.tsx` |
| 二级子页容器（卡片面） | `.subpage-layer` + `.subpage-surface`（`overflow:hidden` + `transform-origin:0 50%`） | `index.css` |
| 底部抽屉 / 居中弹窗 | `.m3-sheet-in/-out`、`.m3-dialog-in/-out`、`.m3-scrim-in/-out`、`.scrim` | 各 Sheet 组件 |
| 锚定浮层（语言 / 音效预设） | `lang-menu-up/down-in/-out` + `.lang-scrim-in/-out` | `SettingsView.tsx` |
| 手风琴展开 | `.theme-color-reveal` / `.map-reveal`（`data-open`） | `index.css` |
| 独立卡片 | `.card` / `.list-card`（18px） | `index.css` |
| 分组标题 | `.section-label` | `index.css` |
| 强调色 | `.text-accent` / `.bg-accent` / `.text-accent-on` / `.bg-accent-soft` / `.border-accent` | `index.css` |
| 全站底板 | `.bg-app`（透明变体 `/95` `/80` `/70` `/50`） | `index.css` |
| 安全区 | `.safe-top` / `.safe-bottom` / `.safe-top-banner` | `index.css` |
| 视口高度 | `.h-dvh`、`.max-h-dvh-86`、`.max-h-dvh-88` | `index.css` |
| 滚动容器 | `overflow-y-auto overscroll-contain no-scrollbar` | — |
| 分类筛选胶囊 | `ClassChip` | `SettingsView.tsx` |
| 评级角标 | `.grade-*` | `index.css` |
| 主题色抽屉 | `ThemeColorSheet` | `src/components/ThemeColorSheet.tsx` |

### 5.2 关键组件解剖

**M3 Switch**（`.m3-switch`）：`52×32` 全圆角轨；关 = `--m3-surface-container-highest` 底 + `2px solid var(--m3-outline)` 描边 + `--m3-outline` 圆点内嵌 `×`；开 = `--m3-primary` 实底无描边 + `--m3-on-primary` 圆点内嵌 `✓`。圆点 `24px`，位移 `translateX(20px)`，220ms Emphasized；按下 `scale(1.12)`（开启态写成 `translateX(20px) scale(1.12)`，不要覆盖位移）。`::before { inset:-8px 0 }` 把热区补到 48px。

**M3ExpressiveSlider**：透明原生 `range` 只取值不绘制（`opacity:0`），视觉层是左右分段轨道 + 竖条手柄。热区 `36px`、轨道 `16px`、手柄 `4×32`（按住扩到 `6px`，140ms）、手柄两侧断口 `6px`；已激活段用 `--accent`、外侧 `9999px` 圆角、靠手柄侧 `4px`；未激活段用 `--m3-surface-container-highest`；进度 < 95% 时右端内侧显示 `4px` 终点指示点（`rgb(var(--c-faint))`）。`onRelease` 只在指针抬起或方向键松开且值有变化时触发（音量试听靠它）。

**Bottom Navigation**（`.m3-nav`）：68px 栏体 + 底部安全区，4 Tab 顺序 `draft → history → settings → about`。选中 = 图标外包 `64×32` `--m3-secondary-container` 药丸 + `--m3-on-secondary-container` 图标与 `11px/500` 标签；切换药丸 `scaleX(0.45)→1` + 淡入，220ms。Tab 高 `min-height:48px`。

**分段按钮**（`.m3-segment-group`）：4 列 grid、`gap:3px`、单项 `min-height:64px` / `padding:8px 2px` / `12.5px/500` / `radius:4px`；首尾收 `20px`；选中整格变 `9999px` 药丸 + `--m3-primary-container` 填充 + `--m3-on-primary-container` 字，200ms。

**弹层**：底部抽屉与居中弹窗都从 `translateY + scale` 起步，72% 处轻微过冲再稳落；顶部圆角 `16px`；遮罩 `.scrim` 深 `rgb(0 0 0/.6)` / 浅 `rgb(15 23 42/.35)`。

### 5.3 横向交互控件的手势隔离

滑块、横向胶囊栏、横滑卡片列表必须同时做两件事：

1. 容器 `onTouchStart={e => e.stopPropagation()}`，阻止冒泡到一级切页 / 侧滑返回；
2. 容器加 `touch-none`（或 `touch-action: pan-y`），把横向手势留在控件内。

`useSwipeBack` 另有兜底：起点落在 `input[type="range"]` 或可横向滚动容器内时直接放弃接管。两条都要保留，不要只依赖其中一条。

## 6. 导航栈、手势与动效

### 6.1 多级子页栈（`settingsStack`）

| 项 | 规则 |
| --- | --- |
| 结构 | `App` 持有 `settingsStack: SettingsPage[]`，末尾 = 顶层；空数组 = 停在设置主界面 |
| 叠放 | 每层 `.subpage-layer`（`position:fixed; inset:0; overflow:clip`），`zIndex: 40 + depth` |
| 手势归属 | 只有顶层传 `enabled: true`；下层保持挂载但监听静默，一次侧滑只关一层 |
| 返回 | 只弹顶层；下层不重播入场动画，退场过程也不会露出设置主页 |
| 底层让位 | 子页打开时设置页加 `.settings-underlay`（`translate3d(-22px,0,0)`，260ms）；退场一开始（`settingsClosing`）立刻收回，避免露出偏移的主页 |
| 关于页 | 单层 `aboutPage`，与设置栈同一套 `subpage-layer` 与手势规则 |

### 6.2 侧滑返回（`useSwipeBack`）

| 项 | 规则 |
| --- | --- |
| 位移 | 1:1 跟手，`translate3d` 直接写 style，不走 state |
| 起点禁区 | 仅左侧 `SWIPE_BACK_EDGE_PX = 28`（安卓返回手势区）；右侧起滑允许 |
| 提交阈值 | 超过屏宽 `SWIPE_BACK_THRESHOLD = 0.3`，或轻扫（位移 ≥ `24px` 且速度 ≥ `0.35 px/ms`） |
| 曲线 | `260ms cubic-bezier(0.22, 1, 0.36, 1)`；`SWIPE_BACK_SETTLE_MS = 300`（多留 40ms 再卸载，防右侧闪边） |
| 轴向锁 | `8px`；竖向占优或向左划 → 本次手势作废，交回浏览器 |
| 跳过条件 | 起点是 `input[type="range"]`、可横向滚动容器内、多层时非顶层 |
| 视觉 | 前景缩放 / 圆角 / 投影与底层遮罩的进度映射见 §6.3「预测性返回」 |
| 样式复位 | 回弹 / 取消 / 卸载统一走 `resetSurface`（清 `transform` / `border-radius` / `box-shadow` / `transform-origin` / `overflow` / `will-change`，遮罩还原 `opacity: 1` 并清 `backdrop-filter`，`scrollLeft = 0`） |

### 6.3 一级 Tab 滑动（`useMainTabSwipe`）与预测性返回

**一级 Tab 滑动**：手势在 `App.tsx` 的 `useMainTabSwipe`，判定纯函数仍是 `swipeNav.decideSwipe`（`useSwipePager` 已随重构删除，不要再复活）。`SWIPE_EDGE_PX = 28`（左右双侧禁区）、轴向锁 `8px`（横向只需比纵向多 10% 即锁定）、跟手 1:1；首尾页没有相邻 Tab 时改阻尼 `0.32`、最多露 `56px`；松手过屏宽 `25%`，或位移 ≥ `24px` 且速度 ≥ `0.35 px/ms`（轻扫）即切页；切页 `190ms`、回弹 `200ms`，同走 `cubic-bezier(0.22, 1, 0.36, 1)`。`SWIPE_MIN_DISTANCE = 56` 只服务纯函数 `decideSwipe`，线上手势用上面的 `25%` / 轻扫判据。`MAIN_TABS` 是顺序唯一来源，禁止另立副本。

**五条禁用**：① BP 选人操作态 ② 任意弹窗 / 浮层打开 ③ 二级子页打开 ④ 屏幕左右 28px 边缘 ⑤ 横滑子容器或输入焦点内。

**横向不偏移**：`html / body / #root` 与 `.subpage-layer` 必须 `overflow-x: hidden; overflow-x: clip`。`clip` 不建立滚动容器（`scrollLeft` 恒为 0），`hidden` 给老内核兜底。子页入场与侧滑都从 `translateX(100%)` 起步，这段离屏位移必须就地裁掉，否则整页会左移贴边。

**清浏览器杂质**：`body { overflow:hidden; overscroll-behavior:none }`、`-webkit-tap-highlight-color:transparent`、`button { touch-action:manipulation }`、非输入禁选字、`input { font-size:16px }`、滚动条隐藏、`.h-dvh` 回退 `100vh`。

#### 预测性返回（`useSwipeBack`）

所有视觉只由 `progress = offset / 屏宽`（`0` = 原位，`1` = 整屏滑出）驱动，全部写内联 style，不新增 state：

| 项 | 规则 |
| --- | --- |
| 前景位移 | 1:1 跟手，`translate3d(offset, 0, 0)` |
| 前景缩放 | `scale` `1 → 0.90`（`SWIPE_BACK_MIN_SCALE`），`transform-origin: 0 50%`（锁左中，上下沿先收） |
| 前景圆角 | `border-radius` `0 → 28px`（`SWIPE_BACK_RADIUS_PX`）；内容裁剪靠 `.subpage-surface` 的 `overflow: hidden` |
| 前景投影 | `0 8px 28px rgb(0 0 0 / 0.32)` 随进度线性浮起，回弹结束清空 |
| 底层遮罩 | `opacity 1 → 0` + `backdrop-filter: blur(12px) → 0`：起手最虚最暗，拉满时前一级页面完全清晰 |
| 提交退场 | 过阈值后 `260ms` 同曲线滑出，同时缩到 `0.90`、圆角撑满 `28px`，播完再卸载 |
| 取消回弹 | `260ms cubic-bezier(0.22, 1, 0.36, 1)` 回到 `scale(1)` / 圆角 `0` / `translateX(0)`，随后清空内联样式 |
| 入口一致 | 返回箭头 / 系统返回 / Escape 走 `SettingsSubpage.requestClose`，退场形态与手势提交完全相同（关于页 `AboutSubpage` 只共用跟手手势，按钮退场仍是纯位移） |
| 不画箭头 | 不绘制边缘返回箭头胶囊；安卓系统自带的边缘指示器已经够了，叠一层会重影 |

`prefers-reduced-motion` 下 `.subpage-surface` 的 `transition` 被 `!important` 压掉，子页直接落位。

### 6.4 动效词典

| 场景 | 类 / 关键帧 | 参数 |
| --- | --- | --- |
| 进场主曲线 | `cubic-bezier(0.22, 1, 0.36, 1)` | 220–300ms，等价 spatial spring 的过冲落位 |
| 退场主曲线 | `cubic-bezier(0.4, 0, 1, 1)` | 170–185ms，不回弹 |
| 一级切页 | `.animate-page-in-next` / `-prev` | 200ms，`translateX(±26px)` + opacity `.4→1` |
| 二级子页推入 | `.animate-subpage-in` | 260ms，`translateX(100%)→0` |
| 预测性返回 | `useSwipeBack` 内联 | 跟手无过渡；提交 / 回弹 `260ms`，`scale 1↔0.90` + 圆角 `0↔28px` + 遮罩 `opacity/blur` 同步（见 §6.3） |
| 底部抽屉 | `.m3-sheet-in` / `.m3-sheet-out` | 300ms / 180ms；`32px + scale .96` → 72% 处 `-3px / 1.006` → 落位 |
| 居中弹窗 | `.m3-dialog-in` / `.m3-dialog-out` | 300ms / 180ms；`16px / .94` 起步，`-2px / 1.006` 过冲 |
| 遮罩 | `.m3-scrim-in` / `.m3-scrim-out` | 220ms ease-out / 180ms ease-in |
| 锚定浮层 | `.lang-menu-up-in` / `-down-in` | 280ms；`clip-path: inset(68% 0 0 0 round 20px)` 揭幕 + `scale .86→1.015→1` |
| 锚定浮层退场 | `.lang-menu-up-out` / `-down-out` | 170ms，`scale→.88` |
| 调色盘 | `.theme-color-in` / `-out` | 300ms / 185ms；`translateY(44px) scale(.94)` → `-4px/1.008` → 落位 |
| 手风琴 | `.theme-color-reveal` / `.map-reveal` | 240ms / 260ms，`grid-template-rows: 0fr↔1fr` |
| 底栏药丸 | `m3-nav-pill-in` | 220ms，`scaleX(.45→1)` + 淡入 |
| BP 视图互切 | `.animate-bp-view-in` / `-out` | 280ms / 180ms |
| BP 落子 | `.animate-slot-drop` | 220ms，`scale .8→1.04→1` |
| 按压态 | `button.m3-item:active` / `button.list-row:active` | 140ms，State Layer 6% 白 / `--c-press` 45% |
| 妙手联动 | `.animate-brilliant-sweep/-ring/-flash` | 900 / 850 / 520ms，仅 `!!` |

**退场硬规则**：浮层 / 子页 / 抽屉必须先播完反向动画再卸载 DOM。定时器：语言选单 180ms（> 170ms）、调色盘 190ms（> 185ms）、子页 300ms（`SWIPE_BACK_SETTLE_MS`）。`commitClose` 必须 `finished` 幂等；Escape 在 `document` 捕获阶段拦下（否则 App 抢先卸载）；关闭微染时用 `monetEnabled` 下降沿一并收起调色盘入口。

**降级**：`@media (prefers-reduced-motion: reduce)` 里把全部 `animate-*` / `m3-*-in/out` / `lang-*` / `theme-color-*` 置 `animation: none !important`，`transition` 置 `none !important`，只保留静态描边。

## 7. 开发自检表

| # | 自检 | 通过标准 |
| --- | --- | --- |
| 1 | 文案 | 无解释性副标题；可见标题 ≤ 8 汉字；三语 key 齐平；不含技术词 |
| 2 | 色彩 | 只用 `--m3-*` / `--c-*` / 语义类；无 hex、无 Tailwind 色阶；正文 ≥ 4.5:1；业务语义色未动 |
| 3 | 空间 | 组缝 3px、组首末 20px、独立卡 18px、弹层顶 16px；行 64 / 16 / 17 / 13 / 22 |
| 4 | 边到边 | `--nav-h` 是底栏高度唯一来源；`env()` 到位；底栏与底板无缝无硬线；滚动底部让出 `nav-h + 32px` |
| 5 | 组件 | 滑块走 `M3ExpressiveSlider`；开关走 `.m3-switch`；分组走 `.m3-group` + `.m3-item`；无裸 `input[type=range]` |
| 6 | 手势与动效 | 栈内仅顶层 `enabled`；横向控件已隔离 `touchstart`；退场播完再卸载；`reduced-motion` 生效；无 `scrollLeft` 偏移；预测性返回回弹后不残留 `transform` / 圆角 / 模糊层 |
| 7 | 字体 | 全局字体栈只有一处定义（`system-ui` 打头）；`grep` 不到 `Microsoft YaHei` / `PingFang` / `SimHei`；无 `@font-face` 外部中文字体 |

## 8. 禁用黑名单（硬拒绝）

| # | 禁止 |
| --- | --- |
| 1 | 业务组件里直接写 `<input type="range">`。唯一例外：`M3ExpressiveSlider` 内部那层透明原生控件 |
| 2 | 在设置项 / 状态行 / 评级条目下堆砌解释性副标题（见 §2.1） |
| 3 | 用固定高度（`68px`、`100vh` 估算）摆放底栏或页面底部，不处理 `env(safe-area-inset-*)`，导致遮挡 |
| 4 | 硬编码十六进制色值、`rgba()` 字面量、Tailwind 色阶或一次性动画时长 |
| 5 | 用 `divide-y` / `1px` 分割线替代 `.m3-group` 的 3px 缝 |
| 6 | 卡片加渐变、内高光、多层阴影、高对比描边；层级只能靠 Tonal 明度差 |
| 7 | 让业务语义色（阵营 / 评级 / `!!` / 金标）跟随 `--accent` 变色 |
| 8 | 自造底栏或 Tab 副本，绕过 `MAIN_TABS`；给底栏加顶线造成硬截断 |
| 9 | 横向控件不做 `stopPropagation` / `touch-none`，让拖动顺带翻页或触发返回 |
| 10 | 退场动画未播完就卸载 DOM，或忽略 `prefers-reduced-motion` |
| 11 | 文案暴露算法、网络链路、技术参数（见 §2.3 禁词） |
| 12 | 只写 `hover:` 作为移动端反馈；用 GIF / APNG 代替 State Layer |
| 13 | 在 `.m3-group` 里插入非 `.m3-item` 的兄弟节点当「分隔」——需要展开区时用内嵌 `.m3-item` |
| 14 | 微染掺色超过 5% / 9%（浅色 6%），或让文字对比度掉到 4.5:1 以下 |
| 15 | 在 `system-ui` 之前硬编码 `"Microsoft YaHei"` / `PingFang SC` / `SimHei` 等中文字体名，或用 `@font-face` 打包外部中文字体文件 |

## 9. 代码锚点

| 内容 | 文件 |
| --- | --- |
| Token、`--m3-*`、分组 / 开关 / 底栏 / 动效关键帧、降级 | `src/index.css` |
| 滑块 | `src/components/M3ExpressiveSlider.tsx` |
| 分组、开关、分段、锚定浮层、子页容器 | `src/components/SettingsView.tsx` |
| 底栏与 `MAIN_TABS` | `src/components/BottomNav.tsx` |
| 页头与顶部渐隐 | `src/components/PageHeader.tsx` |
| 子页栈（`settingsStack` / `aboutPage`） | `src/App.tsx` |
| 侧滑返回 | `src/utils/useSwipeBack.ts` |
| 一级滑动判定 | `src/utils/swipeNav.ts` |
| 主 Tab 横滑手势 | `src/App.tsx`（`useMainTabSwipe`） |
| 主题色抽屉 | `src/components/ThemeColorSheet.tsx` |
| 关于页 edge-to-edge | `src/components/AboutView.tsx` + `.about-main-tab` |
| 三语词条 | `src/i18n/locales/{zh-CN,zh-TW,en}.json` |
