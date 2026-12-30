# Elegant PDF Export（Obsidian 插件 · MVP）

一个「可预览 + 优雅排版 + 百分比缩放」的 Obsidian PDF 导出插件。核心解决两件事：

1. **全局页面缩放**：滑杆调 50%–150%，实时重排，解决「PDF 空白多 / 分页不合理」。
2. **Mermaid 图表自动适配**：打印前逐个测量 SVG，按「适应宽度 / 放大到满宽 / 固定百分比 / 原尺寸」缩放，矢量无损，解决「图表溢出被裁」与「小图留白」。

> 仅桌面端（依赖 Electron 的 `printToPDF` 打印管线）。

---

## 快速安装

```bash
# 1. 安装依赖（若 pnpm 拦截 esbuild 构建脚本，见下方说明）
pnpm install

# 2. 构建
pnpm build          # 或：node esbuild.config.mjs production

# 3. 复制到你的库
#    <你的库>/.obsidian/plugins/elegant-pdf-export/
#    需要三个文件：main.js  manifest.json  styles.css
```

然后在 Obsidian：`设置 → 第三方插件 → 已安装插件`，启用 **Elegant PDF Export**。

**esbuild 说明**：pnpm 默认会拦截依赖的构建脚本。若构建时报 `@esbuild/win32-x64 could not be found`，补装平台包即可：

```bash
pnpm add -D @esbuild/win32-x64@0.20.2
```

---

## 使用

- 打开一篇 Markdown 笔记；
- 命令面板 → **「导出当前笔记为 PDF」**，或右键文件 → **「导出 PDF（Elegant）」**；
- 在弹窗里调整参数，右侧实时预览；**改动即时保存为插件默认设置**，点「关闭」或按 Esc 不会丢弃修改；
- 预览工具栏可切换「适应宽度 / 100% / − / +」、用「上一页 / 下一页」或页码跳页（预览区聚焦时可用 PageUp / PageDown / Home / End）；
- 点「导出 PDF」选择保存位置；勾选「导出后打开 PDF」时成功后自动打开成品。

### 面板参数

| 分组 | 参数 | 说明 |
|---|---|---|
| 页面 | 尺寸 / 方向 / 边距 | A4、A5、B5、16 开、32 开、Letter、Legal、自定义；选「自定义」时出现宽/高（mm）输入框；边距支持默认/窄/无/自定义（mm），数字输入带范围校验 |
| **缩放** | **全局页面缩放** | 等效 Chromium 打印 scale。调大→内容变大、每页更少；调小→更省纸 |
| 缩放 | Mermaid 图表适配 | 适应宽度（默认）/ 放大到满宽 / 固定百分比 / 保持原尺寸 |
| 样式 | 预设 | 极简 / 学术 / 现代（字体、字号、行高、标题比例） |
| 页眉页脚 | 标题与日期 / 页码 | 通过 Chromium 打印模板渲染，支持中文；上下边距为 0 时对应开关禁用并提示；预览会叠加显示页眉页脚 |
| 结构 | 显示标题 / 大纲书签 / 元数据 / 导出后打开 | 书签基于标题层级；元数据读 frontmatter（title/author/keywords）；笔记自带 H1 时「显示标题」自动禁用 |
| 预览 | 适应宽度 / 100% / − / + / 上一页 / 下一页 / 跳页 | 预览缩放不会改变导出排版；重排、缩放时保持当前阅读位置 |

### frontmatter 支持

```yaml
---
title: 我的文档
author: 张三
keywords: [obsidian, pdf]
---
```

---

## 架构

```
src/
  main.ts         插件入口：命令 + 文件右键菜单
  modal.ts        导出对话框：配置、预览工具栏、状态机、异步分页与导出流程
  renderer.ts     MarkdownRenderer → 干净 HTML + 收集主题 CSS；标题打 af:// 锚点
  preview-view.ts 预览缩放与滚动锚点的纯函数
  sanitize.ts     打印前移除脚本/事件属性/危险 URL
  assets.ts       把库内图片读成 data URL 内联进导出文档；统计缺失图片
  scaler.ts       缩放引擎：测量每个 Mermaid SVG，按策略写入显式像素宽/高
  paginate.ts     预览分页引擎：同步/异步（可取消、进度、标题跟随后文、溢出检测）
  print.ts        隐藏 <webview> + printToPDF（页面尺寸/边距/scale/页眉页脚）
  postprocess.ts  pdf-lib：读取 af:// 锚点 → 生成 PDF 大纲书签；写元数据
  inspect.ts      导出后回读 PDF（页数、书签、图片、内嵌字体）
  presets.ts      样式预设 + 打印 CSS（预览与导出共用同一份）
  settings.ts     设置模型、页面尺寸/边距/布局度量、校验与归一化
  types.d.ts      Electron <webview> / printToPDF 的最小类型声明
```

关键设计：**预览与导出共用同一份 HTML/CSS**；全局缩放通过「预览 CSS `zoom` + 导出 `printToPDF.scale`」保持一致；Mermaid 宽度以布局坐标（scale=1）计算，再由缩放统一放大。预览把整篇文档先按「一页内容列宽」离屏排版一次（之后设置变化复用同一份 DOM，不重新加载图片），再按页高切分成多个 `.bp-page`；超出一页的段落、列表、代码块和表格会按行/子块继续切分。

分页先把结果写入一个挂在离屏舞台中的临时容器（`getBoundingClientRect` 只对已连接文档中的元素有效），完成后才一次性替换预览区，因此切换纸张/缩放时不会闪烁，并会恢复阅读位置。分页过程按时间片让出主线程，可被新设置取消；超过页高的内容会让页面框增高并在状态栏警告，而不是静默裁掉。标题仅在页底剩余空间不足 48px 时移到下一页，其余情况让后文填满当前页。

宽表格会按 0.92/0.84/0.76 三级缩小字号尝试适配正文宽度，仍放不下时明确警告。导出克隆会先经过 `sanitizeForPrint` 移除脚本、事件属性和危险 URL，再内联仓库内图片，最后送进隐藏打印视图。

图片与图表始终被限制在**一页高度以内**（超出等比缩小，而不是被裁切或跨页切断）；超过半页高度的代码块会允许跨页，避免在 PDF 里留下一整块空白。导出前会把库内图片读成 `data:` URL 内联，PDF 因此是自包含的，图片读取失败也会明确提示而不是静默丢图。

打印文档必须包在 `<div class="print">` 里：Obsidian 的 `app.css` 在打印媒体下执行 `body > :not(.print) { display: none !important }`，不包 `.print` 的正文会被整块隐藏（这正是旧版导出空白页的原因）。

---

## 已知限制（MVP 阶段）

- **仅桌面端**，移动端不可用。
- 预览按「页面尺寸 + 边距 + 缩放」真实切页，但分页由本插件计算，Chromium 打印时的断页点可能相差一两行（页数偶尔会差 1 页）。导出后会核对成品页数，相差 ≥2 页会提示。超出整页且无法切分的块（例如单张大图、单行超高表格）会独占一页并让页面框增高而不是裁掉内容；分页结束后的溢出自检也会把超出的页面框增高并在状态栏/导出警告中列出。宽表格会逐级缩小字号，仍超宽时同样警告。
- 预览与打印的断页策略仍非逐像素一致：预览用「48px 标题保护阈值」与内容填充规则，打印端依赖 Chromium 的 `break-after: avoid` / orphans / widows，标题与段落的换页位置可能有细微差别。
- 远程图片（https）仍依赖导出时的网络；超过 12 MB 的单张图片或超过 48 MB 总量会跳过内联并保留原始地址交给打印视图；仓库外路径的 `app://` 图片现在会被跳过。远程 SVG/网页 iframe 等仍可能在导出时联网加载。
- 书签依赖 Chromium 把 `af://` 链接输出为 Link 注解；若某个版本不输出，书签会缺失，导出后会检测并提示；缺失锚点的个别标题会从大纲剔除，不再指向第 1 页。
- 页眉页脚为对应边距 0 时不可见（Chromium 打印管线限制），面板会禁用对应开关并提示；预览页眉中的日期用系统本地格式近似，Chromium 打印模板的实际日期格式由 Electron 决定，可能略有差异。
- 打印 HTML 清洗是纵深防御：移除脚本、内联事件处理器、`srcdoc` 与危险 URL，保留 iframe 以支持嵌入内容，因此不是完整的 HTML 沙箱；仍建议只导出可信来源的笔记。
- 失败诊断包写入 `%TEMP%\elegant-pdf-export\`（包含设置快照、错误栈和去掉内联图片数据的打印 HTML，可能含笔记正文），仅保存在本机，反馈问题时请注意脱敏。
- 会收集当前主题的全部 CSS，超大主题下导出略慢；`ResizeObserver`、`CSS zoom` 需要 Obsidian 所用的 Chromium 支持（桌面版满足）。
- `printToPDF.scale` 与自定义边距的精确组合，建议在你的 Obsidian 版本上实测微调。

## 修复记录（本轮）

| 问题 | 根因 | 修复 |
|---|---|---|
| 导出的 PDF 只有一页空白 | Obsidian 的 `app.css` 在打印媒体下执行 `body > :not(.print) { display: none !important }`（Obsidian 自己的导出靠隐藏 `.print` 之外的节点实现）。旧代码把正文直接挂到 `<body>` 下且没有 `print` 类，于是正文被整块隐藏，PDF 里只剩 Chromium 生成的页眉页脚（实测导出文件的内容流只有标题与 `1 / 1`）。 | 打印文档整体包进 `<div class="print bp-print-root">`，并在 `presets.ts` 里追加优先级更高的 `@media print` 兜底规则；`print.ts` 注入后还会校验正文高度，失败时重试一次并给出明确报错，而不是静默产出空白 PDF。 |
| 预览不按页面尺寸分页 | 预览只有一个连续的 `.bp-sheet`，从未按页高切分。 | 新增 `src/paginate.ts`：先离屏按一页内容列宽排版，再按页高把块分配到固定尺寸的 `.bp-page` 页面框；长段落/列表/代码块按行二分切分，表格按行切分，超高图片等比缩到一页内。状态栏显示真实页数，分页异常时自动回退到连续预览。 |

## 修复记录（0.2.2）

| 问题 | 根因 | 修复 |
|---|---|---|
| 预览中 Callout 一片空白，但导出 PDF 里正常 | 深色主题下 Obsidian 设置 `--highlight-mix-blend-mode: lighten`，Callout 使用 `mix-blend-mode: var(--callout-blend-mode)`；预览页是白纸，`lighten` 与白色混合后整个 Callout（含文字与图标）变成纯白。PDF 因为打印时强制 `theme-light`（`darken`）所以正常 | 预览页与测量舞台统一加 `theme-light` 类（与 PDF 的浅色白纸一致），并强制 `.bp-document .callout { mix-blend-mode: normal !important }`；代码块、`==高亮==` 等主题色也随之与 PDF 对齐 |
| 表头单元格奇偶列灰/白不一致 | Obsidian 的 `.markdown-rendered thead tr > th:nth-child(2n+2)` 给偶数列套用 `--table-column-alt-background`（默认透明），优先级高于预设的 `th` 底色规则 | 表头底色改为 `.bp-document thead > tr > th { background-color: #f4f5f7 !important }`，所有表头统一 |

## 修复记录（0.2.1）

| 问题 | 根因 | 修复 |
|---|---|---|
| 折叠 Callout（`> [!note]-`）导出后只剩标题、内容丢失 | Obsidian 的打印规则是 `.print .markdown-preview-view .callout-content{display:inherit!important}`，要求 `.print` 与 `.markdown-preview-view` 是**父子关系**；旧结构把两个类放在同一元素上，所有 `.print .markdown-preview-view …` 规则（折叠 Callout、嵌入内容溢出、外链样式、打印配色）都不匹配 | 打印文档改为 `<div class="print"><div class="markdown-preview-view …">`，恢复全部 Obsidian 打印规则；预览侧同样展开折叠 Callout 并隐藏折叠箭头，保证预览与 PDF 一致 |
| 笔记自带 H1 时标题重复（正文两个同名标题、大纲两个根节点） | `MarkdownRenderer.render` 把正文包在容器元素里 append，旧的 `nextElementSibling` 判断拿不到 H1 | 渲染前按 Markdown 源码判断（剔除 frontmatter 后首行是否为 `# `），自带 H1 就不再生成标题；保留 DOM 兜底 |
| 标题孤零零占一页、下一页才放图片 | 媒体高度上限 0.98 页，"标题 + 图"必然放不下；Chromium 对 `break-after: avoid` 支持有限 | 媒体上限降到 **0.88 页**（`getMediaMaxHeightPx`），给标题留出空间；print 下所有标题层级都加 `break-after: avoid` |

## 优化记录（0.3.0）：导出自检

「导出成功」不该只是 `printToPDF` 没抛异常。本轮起，导出后会把成品 PDF 读回来核对，并保留失败现场。

| 能力 | 说明 |
|---|---|
| 页数对账 | 新增 `src/inspect.ts`，读取成品页数并与预览页数并列显示：`共 22 页 · 预览 22 页 · 2.4 MB · 书签 14 项 · 图片 9 张`。两者相差 ≥2 页时单独警告（预览只是 Chromium 分页的近似值） |
| 书签校验 | 勾选了大纲、笔记有标题、成品却有 0 个书签时明确告警，不再静默失败 |
| 体积提醒 | 成品超过 40 MB 时提示多半来自图片内联或字体内嵌 |
| 失败诊断包 | 导出抛错时把设置快照、Obsidian / Electron 版本、错误栈和**实际送印的 HTML**（已剥离内联图片数据）写到 `%TEMP%\elegant-pdf-export\export-fail-<时间戳>.log` 与 `.html`，Notice 里直接给出路径 |
| 参数护栏 | 新增 `validateSettings()`：边距合计超过纸张、自定义尺寸为 0 等组合直接拒绝导出并说明原因；内容区过窄只警告不阻断 |

## 优化记录（0.4.0）：界面、预览体验与稳健性

| 模块 | 内容 |
|---|---|
| 布局与组件 | ① 「自定义」纸张补齐宽/高（mm）输入；② 预览新增工具栏：适应宽度 / 100% / − / 百分比 / +、上一页 / 页码输入 / 总页数 / 下一页；③ 配置栏数字输入带单位、最小/最大/步长，超界值会被夹紧并回写显示；④ ≤900px 窗口改为上下布局；⑤ 预览页改为溢出安全居中（超宽时可横向滚动，不再丢失左侧）；⑥ 预览页叠加页眉（标题+日期）与页脚（n / N）；⑦ 标签关联控件、复选框整行为可点击 `<label>`、状态栏 `aria-live`、预览区可聚焦用键盘翻页 |
| 预览流畅性 | ① 舞台 DOM 只构建一次：设置变化不再重建 Markdown、不重新加载图片，Mermaid 徽标在比例恢复时移除；② 新增分块异步分页 `paginateDocumentAsync`（约每 30 块或 16ms 让出主线程，不依赖 rAF），支持 `shouldCancel` 与页数进度回调；③ 新设置立即取消旧分页任务（令牌 + 取消标志）；④ 分页结果先写入挂在离屏舞台内的临时容器，完成后原子替换预览并恢复「页序号 + 页内比例」锚点；⑤ 视图缩放（35%–200%）与 `ResizeObserver` 适应宽度；⑥ 结构类输入 160ms 防抖、滑块拖动只在停手或松手后重排；⑦ 预览滚动页码指示用 rAF 节流 |
| 交互清晰度 | ① 引入 idle/rendering/applying/exporting/error 状态机，导出按钮在准备、排版、校验错误、导出中均禁用并说明原因；② 导出中阻止关闭弹窗；③ 渲染失败显示原因与「重试渲染」；④ 设置修改即时保存（250ms 防抖，关闭时冲刷），底部按钮改名「关闭」；⑤ 新增实时校验区（错误/警告分色）；⑥ 参数校验新增负数边距、非有限值、自定义尺寸 10–2000mm 限制，新增「恢复默认」；⑦ 页眉/页脚在对应边距为 0 时禁用并提示，笔记自带 H1 时「显示标题」禁用并提示；⑧ 新增「导出后打开 PDF」选项（`electron.shell.openPath`）；⑨ 成功摘要与全部警告合并为最多两条 Notice |
| 正确性与安全 | ① 隐藏自动标题时不再留下指向首页的幽灵书签；② 缺失锚点的标题从大纲剔除，子标题提升到其父级（不再回退第 1 页 `/Fit`）；③ 新增 `sanitizeForPrint`：移除 `script/object/embed`、`on*`、`srcdoc`、危险 URL（`javascript:`/`vbscript:`/`data:text/html`），保留样式、SVG/Math 与 `data:` 图片；④ 仓库内图片内联限制在库根目录内（路径规范化，Windows 大小写不敏感）；⑤ 宽表格三级缩字号后仍超宽则警告；⑥ `.bp-document.bp-doc { display: flow-root }` 防止外边距塌陷影响测量 |

本轮深入真实 Obsidian（1.15.0 / Windows）验证时额外发现并修复的 4 个问题：

| 问题 | 根因 | 修复 |
|---|---|---|
| 插件无法加载、命令面板找不到命令 | PowerShell 写回 `manifest.json` 时带 UTF-8 BOM，Obsidian 1.15 用 `JSON.parse` 解析插件清单失败（报 `Unexpected token '\uFEFF'`） | `manifest.json` / `package.json` / `versions.json` 改为无 BOM UTF-8 |
| 分页结果只有 1 页、内容全部堆在一页 | 分页临时容器未挂到文档中，`getBoundingClientRect()` 对断开连接的元素返回 0，所有块都被判定为「放得下」 | 临时容器挂进离屏 `.bp-stage` 参与布局，完成后整体搬入预览区 |
| 第 1 页空白，只有页眉/页脚 | Obsidian 1.15 的 `MarkdownRenderer.render` 会输出隐藏的 `pre.frontmatter.language-yaml`；标题跟随后文规则把它当成「本页已有内容」，把开篇 H1 推到第 2 页 | 渲染后移除该隐藏元素；分页规则同时忽略零高度内容 |
| 页数虚高（51 页）、页面大片空白 | 标题规则只要「标题放得下」就无条件移到下一页，即使下方仍有大半页空白 | 仅当标题下方剩余空间小于 48px 时移动；余量充足时保留标题并让后文填满本页；纯标题页仍视为同一组标题 |

## 测试样张（`test/Elegant PDF 测试/`）

仓库里的 `test/Elegant PDF 测试/` 是一套可直接放进 Obsidian 的回归样张：

| 文件 | 用途 |
|---|---|
| `Elegant PDF 导出测试.md` | 主样张：长段落、长代码、长表格、宽表、公式、6 种 Mermaid、4 种图片用法、Callout、嵌入、分页压力测试、检查清单 |
| `测试嵌入笔记.md` | 被嵌入的笔记，验证整篇嵌入与标题嵌入 |
| `assets/wide.png` | 1600×500 宽图，左上绿块 / 右下洋红块（判断是否被裁切或缩放） |
| `assets/tall.png` | 500×2400 超高图，顶部绿条 / 底部洋红条（验证「一页内完整呈现」） |
| `assets/icon.png` | 小图标，验证 `![[icon.png|120]]` 指定宽度 |

用法：把整个 `Elegant PDF 测试` 文件夹放进库根目录，打开主样张导出，对照文末「导出检查清单」逐条核对。

## 优化记录（0.2.0）

| 优化 | 说明 |
|---|---|
| 图片 / 图表「一页内完整呈现」 | `presets.ts` 按所选纸张计算内容页高，给 `img / video / canvas / svg` 加 `max-height`；`scaler.ts` 新增 `clampWidthToHeight`，超高 Mermaid 图会等比缩到一页内 |
| 长代码块允许跨页 | 预览测量后给超过半页的 `pre` 打 `bp-long-block`，打印时改为 `break-inside: auto`，不再把上一页留空一大半 |
| 图片内联与缺失检测 | 新增 `assets.ts`：导出时把 `app://…` 资源还原为本地路径并以 `data:` URL 内联（单张 ≤12 MB、总计 ≤48 MB）；打印视图里再统计未加载图片，用 Notice 提示 |
| 中文常用纸张 | 新增 B5（176×250）、16 开（185×260）、32 开（130×184） |
| 嵌入与标题去重 | 渲染后等待 `![[…]]` 异步填充（最多 2.5 s，缺失/外链目标不等待）；笔记自带 H1 时不再额外生成标题，避免导出后标题重复；嵌入笔记里的标题不再进入 PDF 大纲 |

## 下一步

- [x] 在真实库中回归 A4 导出、Callout、表格底色、宽表、Mermaid、页数对账（Obsidian 1.15.0 / Windows）
- [ ] 再跑 B5 / 16 开 / 自定义尺寸 / 横向的真实导出并核对纸张尺寸
- [ ] 预览增加「分页缩略图」模式（可切换）
- [ ] 单图「一页内完整呈现 / 横排」
- [ ] 「智能压到 N 页」目标缩放
- [ ] 多文件合并 / 批量导出
- [ ] i18n（界面文案目前为中文）
- [ ] 对单个超大段落/超大表格的切分内部再加取消检查点（当前取消只在块/行之间生效）

---

## 验证状态（0.4.0）

**自动化测试**：`node scripts/test.cjs`（等价于 `npm test`）先执行 `tsc --noEmit`，再把可测试模块编译到 `.test-build` 并顺序运行 13 个测试文件，全部通过：

| 测试文件 | 覆盖内容 | 结果 |
|---|---|---|
| `smoke.js` | stub `obsidian` 后加载 `main.js`，导出 `{ default: PluginClass }`、`onload` 存在 | ✅ |
| `math-test.js` / `test.js` | 缩放数值模型、书签 / 锚点 / 元数据（合成 PDF） | ✅ |
| `paginate-test.js` / `paginate-dom-test.js` | 文本断点、迷你 DOM 分页切分与缩放 | ✅ |
| `pagination-async-test.js` | 异步分块让出、取消、进度、同步/异步一致、标题保持（含标题组）、溢出安全网与缩放阈值 | ✅ 44 项 |
| `markdown-text-test.js` | `startsWithH1` / frontmatter 标题去重 | ✅ 10 项 |
| `features-test.js` | 纸张尺寸、媒体约束、Callout、表头底色、嵌套 print 根选择器 | ✅ 27 项 |
| `guard-test.js` | 边距超页、自定义 0 尺寸、窄栏警告、横向 A5 | ✅ |
| `inspect-test.js` | PDF 页数 / 大纲 / 字体描述符 / Image XObject 回读 | ✅ 10 项 |
| `helpers-test.js` | `normalizeSettings`、校验边界、缩放/滚动锚点纯函数、危险 URL、路径包含判断、真实临时文件的图片内联限制 | ✅ 127 项 |
| `styles-test.js` | 工具栏 / 响应式 / 溢出安全 / 校验与页面 chrome CSS 规则、花括号与无背板规则 | ✅ 64 项 |
| `outline-test.js` | 缺失锚点剔除、子标题提升、隐藏标题无幽灵书签 | ✅ 8 项 |

**真实 Obsidian 1.15.0（Windows）CUA 实测**：

| 检查 | 结果 |
|---|---|
| 插件加载与命令面板入口 | ✅ 修复清单 BOM 后可加载并出现命令 |
| 默认 A4 弹窗（应用深色主题） | ✅ 白纸预览、标题与 Callout 正常、工具栏可见、配置栏独立滚动；状态栏 20 页 + 图表 6 个（1 个已缩放）+ 缩放 82% + 2 处超页块 + 1 页溢出提示 |
| 预览缩放与页面宽度 | ✅ 适应宽度 72%；切换 100% 后页面放大且出现横向滚动条（左侧未被裁掉） |
| 页码跳转 | ✅ 输入 5 回车跳到第 5 页，内容变为代码块页 |
| 重排保持位置 | ✅ 第 5 页为锚点从 A4（20 页）切到 A5（28 页）后仍停在第 5 页；切回自定义 210×297 后回到 20 页 |
| 自定义纸张输入 | ✅ 选择「自定义」出现宽/高 mm 输入；输入 0 时不再重排成窄柱，预览保持上次有效结果、状态栏显示原因、导出点击被拦截 |
| 导出流程 | ✅ 点击导出显示「导出中…」，弹出系统保存对话框；导出成功后弹窗自动关闭，出现合并后的警告 Notice |
| A4 成品 PDF | ✅ 20 页、595.92×841.92 pt、标题/作者/关键词元数据正确、字体已嵌入；逐页 `pdftotext` 均有文本（图像/图表页字符数较少但非空白）；`pdftoppm` 抽查第 1、6、7、9、10、17、18、20 页：标题不重复、Callout 正常、表格表头统一浅灰、10 列宽表缩放适配未裁切、Mermaid 清晰 |
| 设置持久化 | ✅ 测试中改动写入 `data.json`；测试结束后已把 `data.json` 恢复为测试前的原始设置（A4、82%、Modern） |

**真实界面中尚未逐项操作、依赖单测/后续回归**：B5 / 16 开 / 自定义 / 横向的成品导出核对；上一页/下一页按钮与 PageUp/PageDown/Home/End 键盘翻页（页码输入跳页已实测）；导出中按 Esc/× 的关闭保护；导出后自动打开 PDF（`openAfterExport`）；≤900px 窄窗口实际观感；Mermaid「保持原尺寸」从缩放恢复到原尺寸的界面往返；亮色主题下的外观。`electron.remote.dialog` 在无对话框环境下会改用不覆盖同名 PDF 的递增文件名回退。

