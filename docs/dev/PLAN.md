# 更优秀的 Obsidian PDF 导出插件 —— 设计方案（草案 v0.1）

> 目标：**简单的可预览导出界面**（像 Better Export PDF）+ **优雅可变的排版**（像 Advanced PDF Export）+ **百分比缩放**（解决 PDF 空白多 / mermaid 图表溢出与留白）。
> 本方案用于共同探讨，先对齐思路，再动工。

---

## 0. 一句话结论

现有插件走的是两条极端：Better Export PDF 是「文档工程师」（结构、批量、书签，但预览弱、不解决图表缩放），Advanced PDF Export 是「排版设计师」（分页预览、样式预设，但工作流重、图表缩放不直观、仅桌面端）。

我们要做的插件，本质是 **把两者在「渲染管线」层面缝合起来，并补上它们共同缺失的一块 —— 一个统一的「缩放/适配引擎」**：

- 继承 Better Export PDF 已被验证的管线：`MarkdownRenderer` 渲染 HTML → 隐藏 `<webview>` 用 `printToPDF()` 出 PDF → `pdf-lib` 后处理（书签/页码/元数据/锚点/批量/合并）。
- 借鉴 Advanced PDF Export 的「样式预设 + 实时预览」体验，但保留在**模态对话框**里（不强制全屏工作台）。
- 新增（本插件核心竞争力）：**三层缩放模型**，其中「mermaid 图表自动适配」直接消灭你遇到的「空白多 / 溢出」问题。

---

## 1. 现状与根因（研究结论）

### 1.1 两个插件在技术上到底怎么出 PDF

**Better Export PDF（MIT，仓库 [l1xnan/obsidian-better-export-pdf](https://github.com/l1xnan/obsidian-better-export-pdf)）**

从源码（`src/render.ts` / `src/pdf.ts`）确认其管线：

```
cachedRead(file) 
  → MarkdownRenderer.render() + MarkdownRenderer.postProcess()  // 用 Obsidian 自己的渲染器，mermaid/嵌入/callout 都能出
  → 收集 document.styleSheets 全部 CSS + 补丁 CSS
  → 注入隐藏 <webview>（nodeintegration=true）
  → webview.printToPDF(printOptions)                            // 走 Chromium 打印管线
  → pdf-lib 后处理：大纲书签、内部锚点(af://)、页码(drawText)、元数据
```

`printOptions` 里**其实已经有 `scale` 参数**（`scale/100`，钳制 10–200%），也支持 `pageSize`（A4/A5/Letter/Legal/自定义英寸）、`margins`（零/默认/自定义）、`landscape`、`printBackground`、`generateTaggedPDF`、页眉页脚模板。

**结论：Better Export PDF 并不是「不支持缩放」，而是缩放被埋在一个纯数字输入框里，没有可视化反馈，也没有解决 mermaid 的固有尺寸问题。**

**Advanced PDF Export（GPL-3.0，仓库 [ShrekBytes/advanced-pdf-export](https://github.com/ShrekBytes/advanced-pdf-export)）**

全屏工作台，自己做「分页预览」（在 DOM 里按页高切页），7 种样式预设、代码主题、页边框/背景、页眉页脚、PDF 书签、打印。图表缩放不直接，主要靠页面尺寸和边距间接影响。

### 1.2 Mermaid 在 PDF 里的三大痛点（根因）

| 现象 | 根因 | 对策 |
|---|---|---|
| **报错不渲染** `getBoundingClientRect of null` | Obsidian 集成 bug（非 mermaid 核心），已在 Obsidian **v1.10.2** 修复（见 [mermaid#6922](https://github.com/mermaid-js/mermaid/issues/6922)） | 我们的渲染管线用 `MarkdownRenderer` 出 SVG，天然规避；若用户版本旧，可加「mermaid 重渲染兜底」 |
| **溢出被裁** | mermaid SVG 有固定 viewBox/宽高，超过内容盒宽 | 打印前**测量 SVG 固有尺寸 → 按内容盒缩放** |
| **留白多** | 小图不放大；且缺全局页面缩放 | 「放大到满宽」策略 + 全局 `scale` |

关键点：mermaid 输出的是**矢量 SVG**，缩放**无损**，所以「按百分比放大/缩小」不会糊，这是能做好的底气。

---

## 2. 设计目标与原则

### 目标
1. **简单**：右键 / 命令面板 → 弹出一个对话框，左配置右预览，改一个参数立刻看到效果。
2. **优雅**：内置排版预设 + 可调变量（字体/字号/行高/标题缩放/代码主题），能「变换格式」。
3. **缩放可控**：全局百分比缩放 + mermaid 图表自动适配，消灭「空白多 / 溢出」。
4. **结构完整**：书签大纲、页码、元数据、目录、多文件合并/批量（继承 Better Export PDF 的强项）。

### 非目标（明确不做，避免失控）
- 不做移动端（`printToPDF` 依赖 Electron 桌面端，这是硬约束）。
- 不做 Advanced PDF Export 那种「全屏独立工作台」——保持模态对话框，轻量、与笔记工作流无缝。
- 不做 Markdown → Word/HTML 等其他格式（聚焦 PDF）。

### 设计原则
- **预览即所得**：预览用的 HTML/CSS 与最终打印用同一份（一份渲染、两处消费），杜绝「预览和导出不一致」。
- **缩放是头等公民**：不是藏在设置里的数字输入，而是主面板上的滑杆 + 实时重排。
- **默认值即最优**：开箱 mermaid 自动适配，用户无需懂 CSS。

---

## 3. 核心功能规格

### 3.1 交互与 UI（模态对话框，参考 Better Export PDF 但增强预览）

```
┌────────────────────────────────────────────────────────────┐
│  PDF 导出                           [预设▾] [导出 PDF ▾]      │
├──────────────┬─────────────────────────────────────────────┤
│ 页面          │                                             │
│  尺寸/方向/边距│      ┌─────────────────────────┐            │
│              │      │  页面 1（A4）            │            │
│ 缩放 ★        │      │  # 标题                   │            │
│  全局 100% ──│      │  段落文字……               │            │
│  图表 适应宽度 │      │  ┌─── mermaid 流程图 ──┐  │            │
│              │      │  │  (自动适配宽度)       │  │            │
│ 样式          │      │  └───────────────────────┘  │            │
│  预设/字体/代码│      │  页面 2 …                 │            │
│              │      └─────────────────────────┘            │
│ 页眉页脚       │      （缩略图或连续滚动，随缩放实时重排）      │
│ 结构          │                                             │
│  书签/元数据   │                                             │
├──────────────┴─────────────────────────────────────────────┤
│  状态：共 3 页 · 2 个图表已自动适配                           │
└────────────────────────────────────────────────────────────┘
```

- 左栏分组：**页面 / 缩放★ / 样式 / 页眉页脚 / 结构**。
- 右栏预览：两种模式可切换 —— **连续流**（快速看整体）与 **分页缩略图**（精确看分页位置）。
- 改任何参数（含滑杆）→ 预览防抖后**实时重排**，底部状态栏显示页数与图表适配结果。

### 3.2 三层缩放模型（★ 核心竞争力）

**① 全局页面缩放（解决「整体布局」）**
- 语义：等价 Chrome 打印对话框的 Scale / CSS `zoom`，改变「一页能装多少内容」。
- 范围：50% – 150%（默认 100%），滑杆 + 精确输入。
- 实现：`printToPDF({ scale })` + 预览里同步 `zoom`（Chromium 会按比例重排文字，是真正的「布局缩放」，不是 `transform` 那种不重排的假缩放）。
- 效果：100% 有空白 → 调到 120% 内容变大、页数变化，肉眼即可调。

**② Mermaid 图表适配（解决「图表溢出 / 留白」）**
- 打印前对每个 mermaid SVG **测量固有宽高**（读 `viewBox`/`width`/`height`，或临时渲染测 `getBoundingClientRect`）。
- 适配策略（下拉选择，默认「适应宽度」）：
  - `适应宽度`（默认）：缩小到不溢出，但**不放大**（保持小图原样，避免文字变形）。
  - `放大到满宽`：不足满宽也放大填满（治「小图留白」）。
  - `固定百分比`：对图表单独设 50%–200%。
  - `保持原尺寸`：完全不缩放。
  - `一页内完整呈现`：同时约束宽和高 ≤ 一页内容盒，超高一页的图整页缩放（必要时 `page-break-before/after` 单独占一页，可选横排）。
- 输出：SVG 上写死 `width`/`height`（保留 viewBox，矢量无损），容器 `break-inside: avoid` 防跨页截断。
- 前端标注：每个图右上角一个小角标显示「已缩放至 82%」，让用户知道系统做了什么。

**③ 排版微调（可选，锦上添花）**
- 预设 + 可调 CSS 变量（正文字号、行高、标题缩放、段距、代码字号）。
- 「智能压到 N 页」目标模式（可选）：自动在全局 scale 上做二分搜索逼近目标页数。

> 一句话：**全局 scale 调「疏密」，图表适配调「单图」，预设调「风格」** —— 三层正交，互不打架。

### 3.3 样式 / 排版系统（借鉴 Advanced PDF Export）

- **预设**：Minimal / Academic / Modern / Compact（先 4 个，够用，避免 7 个维护成本爆炸）。
- **变量化**：所有视觉项都落到 CSS 自定义属性（`--bp-font` / `--bp-h1-scale` / `--bp-line-height` / `--bp-code-theme` …），预设 = 一组变量。
- **代码高亮主题**：复用 Obsidian 现有高亮主题（不自己造）。
- **页边框 / 背景**：可选（Advanced PDF Export 的亮点，作为 v1 增强项）。
- **CSS 片段**：支持勾选用户的 CSS snippets / 注入自定义 `@media print` CSS（继承 Better Export PDF 的做法）。

### 3.4 PDF 结构增强（继承 Better Export PDF 已验证能力）

- 大纲书签（pdf-lib，含内部锚点跳转）。
- 页码 / 页眉页脚模板（`{{page}}` / `{{total}}`）。
- frontmatter 元数据（title/author/keywords/日期）。
- 多文件合并 / 文件夹批量（保留「并发数」控制）。
- 手动分页（`///`）、自动在 H1 前分页。

---

## 4. 技术架构

### 4.1 技术栈
- **TypeScript + Obsidian 插件 API**，打包 `esbuild`（与主流插件一致）。
- **渲染**：`MarkdownRenderer.render/postProcess`（复用 Obsidian 原生渲染，mermaid/callout/嵌入/数学公式都正确）。
- **打印**：隐藏 `<webview>` + `webContents.printToPDF()`（与 Better Export PDF 同款，已验证）。
- **PDF 后处理**：`pdf-lib`（书签/锚点/页码/元数据/合并）。
- **预览**：同一个渲染 HTML 放进预览容器，用 CSS `zoom` 反映全局 scale。

### 4.2 模块划分

```
src/
  main.ts              插件入口、命令、右键菜单
  modal.ts             导出对话框（左配置右预览）
  preview.ts           预览渲染 + 实时重排（防抖）
  renderer.ts          Markdown → 干净 HTML + 收集 CSS
  scaler.ts            ★ 三层缩放引擎（全局 scale / mermaid 测量与适配 / 排版变量）
  print.ts             webview 创建 + printToPDF 调用 + 选项组装
  postprocess.ts       pdf-lib：书签/锚点/页码/元数据/合并
  presets.ts           样式预设（CSS 变量组）
  settings.ts          设置页
  styles.css
```

### 4.3 渲染管线

```
Markdown
  → MarkdownRenderer.render/postProcess  →  干净 HTML + 全部 CSS
  → scaler.mermaidFit(html)              →  测量每个 SVG，写入 width/height + 角标
  → 组装打印页（@page 尺寸/边距 + 全局 scale）
        ├─→ 预览容器（zoom=scale，实时重排）   [所见即所得]
        └─→ 隐藏 webview.printToPDF({scale, pageSize, margins,...})
  → pdf-lib 后处理（书签/页码/元数据/合并）
  → 写盘 / 打开
```

### 4.4 关键技术决策（与替代方案对比）

| 决策 | 选择 | 理由 / 代价 |
|---|---|---|
| 打印入口 | `webview.printToPDF`（非自定义分页 DOM） | 与 Better Export PDF 同款、稳、支持 `scale`；代价：无法像素级控制分页，但够用 |
| 全局缩放 | `printToPDF.scale` + 预览 `zoom` | 真·重排缩放；代价：需验证 scale 对 headerTemplate/footerTemplate 的影响，必要时页码改由 pdf-lib 画 |
| mermaid 适配 | 打印前 DOM 测量 + 写死 SVG 尺寸 | 纯矢量无损、无需依赖 mermaid-cli；代价：需处理「一页放不下」的整页缩放 |
| 后处理 | pdf-lib | 已验证、能同时写书签+锚点+页码+元数据 |
| 预览 | 复用同一 HTML + CSS zoom | 一致性最好；代价：`zoom` 在旧 Chromium 有细微差异，需在 Obsidian 目标版本实测 |
| Electron 访问 | 弃用 `electron.remote`（已废弃） | Better Export PDF 在用 deprecated API；我们优先用 Obsidian 提供的能力，必要时走 `require('electron')` 主进程 IPC |

### 4.5 已知坑与对策（研究所得，提前写进风险表）
1. `getBoundingClientRect` mermaid 报错 → Obsidian ≥1.10.2 已修；对旧版加「mermaid 重渲染兜底」。
2. 复杂文档导出冻结（Better Export PDF 有反馈）→ 渲染与打印放后台、分块、给进度条、并发可控。
3. Chromium `printToPDF.scale` 对页眉页脚模板的缩放行为需实测 → 页码优先用 pdf-lib 画，规避不确定性。
4. SVG 跨页截断 → 容器 `break-inside: avoid`；整页放不下的图走「一页内完整呈现」或横排。
5. 中文字体 / 主题差异 → 打印固定 light 主题 + 显式字体栈（继承 Better Export PDF 的 `theme-light` 处理）。

---

## 5. 与现有插件的关系（fork 还是从零）

**推荐：新建插件，站在 Better Export PDF（MIT）肩膀上。**

- Better Export PDF 是 MIT，可自由 fork/借鉴其 `renderer` + `pdf.ts`（书签/锚点/页码/元数据）+ 批量合并逻辑，省一大半工作。
- Advanced PDF Export 是 **GPL-3.0**，**不能直接抄代码**（会传染 GPL），只借鉴其「想法/交互/预设观感」（重新实现）。
- 我们的差异化增量 = **scaler.ts（三层缩放 + mermaid 适配）+ 增强预览 + 预设系统**。

若更想快速上线：直接给 Better Export PDF 提 PR / 做 fork，把「预览增强 + mermaid 自动适配 + 缩放可视化」作为新功能合入（MIT 无传染风险）。二选一由你定（见文末开放问题）。

---

## 6. 分阶段路线图

### M0 · 可行性验证（1–2 天）
- 最小 demo：渲染一个带 mermaid 的笔记 → `printToPDF({scale})` → 确认缩放 + mermaid 适配在目标 Obsidian 版本生效。
- 验证点：`scale` 与页眉页脚、`zoom` 预览一致性、mermaid 测量可靠。

### MVP（v0.1，核心闭环）
- 模态对话框 + 连续流预览。
- 全局 scale 滑杆 + 实时重排预览。
- mermaid 自动适配（适应宽度 / 放大到满宽 / 保持原尺寸）。
- 页面尺寸/方向/边距、书签、页码、元数据、手动分页。
- 交付：可手动安装的 `main.js + manifest.json + styles.css`。

### v1（优雅化）
- 样式预设 + CSS 变量 + 代码主题 + 页边框/背景。
- 分页缩略图预览模式。
- 多文件合并 / 批量 + 目录（toc）。
- 图表角标、适配结果统计。

### v2（进阶，可选）
- 「智能压到 N 页」目标缩放。
- 单图横排 / 整页图表。
- Paged.js 美化（脚注/页边注，Better Export PDF TODO 里也提了）。
- 打包上架社区插件市场。

---

## 7. 风险与开放问题（需要一起拍板）

1. **fork 还是从零**（见第 5 节）——影响工期与后续维护。
2. **MVP 范围**：是否先砍掉「多文件合并/批量」，聚焦单文件 + mermaid 缩放闭环？
3. **缩放语义确认**：你要的「百分比缩放」是全局页面缩放（调疏密）、还是优先 mermaid 图表缩放、还是两者都要？（我默认两者都要，全局为主、图表为辅助自动。）
4. **预览形态**：连续流（轻）还是分页缩略图（重）？还是两模式可切？
5. **命名 / 目标平台**：插件名、是否需要上架官方市场（涉及审核与打包规范）。

---

## 8. 参考链接

- [Better Export PDF 仓库（MIT）](https://github.com/l1xnan/obsidian-better-export-pdf)
- [Advanced PDF Export 仓库（GPL-3.0）](https://github.com/ShrekBytes/advanced-pdf-export)
- [Electron webContents.printToPDF 文档](https://www.electronjs.org/docs/latest/api/web-contents#contentsprinttopdfoptions)
- [mermaid#6922：Obsidian 导出报错（已随 Obsidian 1.10.2 修复）](https://github.com/mermaid-js/mermaid/issues/6922)
- [Obsidian 论坛：mermaid 导出溢出讨论](https://forum.obsidian.md/t/prevent-mermaid-charts-from-overflowing-the-page-in-export-to-pdf/13381)
- [pdf-lib](https://github.com/Hopding/pdf-lib) · [Obsidian 插件开发文档](https://docs.obsidian.md/)

---

## 9. 实现进度（MVP 已落地）

第 7 节的问题已确认：**新建插件（借鉴 MIT 管线）/ 聚焦单文件 + mermaid 缩放闭环 / 全局缩放为主 + 图表适配为辅 / 连续流预览**。代码见 `src/`：

| 模块 | 状态 | 说明 |
|---|---|---|
| `renderer.ts` | ✅ | `MarkdownRenderer.render` 出 HTML + 收集主题 CSS；`loadMermaid()` 公开 API 兜底；标题注入 `af://` 锚点 |
| `scaler.ts` | ✅ | 测量 SVG viewBox，4 种策略写死像素宽；全局 scale 由 `printToPDF.scale` 承担 |
| `print.ts` | ✅ | 隐藏 `<webview>` + `printToPDF`（页面尺寸/边距/scale/页眉页脚） |
| `postprocess.ts` | ✅ | 读 `af://` Link 注解定位，pdf-lib 生成层级书签；写元数据并清理锚点注解 |
| `modal.ts` | ✅ | 配置面板 + 连续流预览 + 实时重排 + 导出 |
| `presets.ts` | ✅ | 极简/学术/现代三套预设，预览与打印共用同一份 CSS |
| `main.ts` / `settings.ts` | ✅ | 命令、右键菜单、设置模型与布局度量 |

构建与安装见 `README.md`，测试用例见 `sample-note.md`。

**下一步**：在真实库回归（大/小 mermaid、表格跨页、中文页眉），再决定分页缩略图、单图整页/横排、批量合并。
