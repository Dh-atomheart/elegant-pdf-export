# Elegant PDF Export（优雅 PDF 导出）

[English](README.md) · **简体中文**

一个桌面端 Obsidian 插件：提供可分页预览、排版优雅的 PDF 导出，支持全局页面缩放、Mermaid 图表智能适配，界面自动跟随 Obsidian 的语言设置。

![导出的样张 PDF 页面](docs/assets/export-sample.png)

## 功能

- **按页预览**：支持 A4、A5、B5、16 开、32 开、Letter、Legal 及自定义纸张（mm）；可设置方向、边距与全局打印缩放。
- **预览工具栏**：适应宽度 / 100% / 缩放 / 上一页下一页 / 页码跳页；预览区聚焦时支持 PageUp、PageDown、Home、End；重排后保持阅读位置。
- **Mermaid 与媒体适配**：打印前逐个测量图表并矢量缩放；超高图片/图表限制在一页内，避免裁切。
- **长内容处理**：长代码块可跨页；表格表头重复、按行切分，超宽时逐级缩小字号；页面溢出会在状态栏与导出摘要中提示。
- **细节体验**：样式预设、预览页眉页脚、大纲书签、PDF 元数据、导出后打开 PDF、自动标题去重、实时参数校验。
- **导出自检**：保存后回读 PDF，核对页数、书签、图片与内嵌字体；失败时生成诊断包。
- **自动双语界面**：Obsidian 语言为任意 `zh*` 变体时使用中文；其他所有语言统一使用英文；没有独立的插件语言设置。

## 安装

### 社区插件（上架后）

`设置 → 第三方插件 → 浏览` → 搜索 **Elegant PDF Export** → 安装 → 启用。安装后重载 Obsidian；插件仅支持桌面端。

### BRAT

仓库发布对应版本的 Release 后，在 BRAT 中添加 `Dh-atomheart/elegant-pdf-export`。

### 手动安装

1. 从最新 GitHub Release 下载 `main.js`、`manifest.json`、`styles.css`；
2. 放入 `<你的库>/.obsidian/plugins/elegant-pdf-export/`；
3. 重载 Obsidian，在 `设置 → 第三方插件` 启用 **Elegant PDF Export**。

### 从源码构建

```bash
pnpm install
pnpm build          # 类型检查 + 生产构建 -> main.js
```

## 使用

1. 打开 Markdown 笔记；
2. 在命令面板执行 **Export current note to PDF / 导出当前笔记为 PDF**，或右键笔记选择 **Export PDF (Elegant) / 导出 PDF（Elegant）**；
3. 在弹窗中调整纸张/方向/边距、缩放、样式、Mermaid 适配、页眉页脚、书签、元数据、标题等设置；右侧实时预览，设置自动保存；
4. 用预览工具栏逐页检查，点击 **Export PDF / 导出 PDF** 选择保存位置；勾选 **Open PDF after export / 导出后打开 PDF** 可在成功后自动打开成品。

### 参数概览

| 分组 | 选项 |
|---|---|
| 页面 | A4、A5、B5、16 开、32 开、Letter、Legal、自定义（mm）；纵向/横向；边距默认 16 mm / 窄 8 mm / 无 / 自定义（mm） |
| 缩放 | 全局页面缩放 50%–150%；Mermaid 适应宽度 / 放大到满宽 / 固定百分比 / 保持原尺寸 |
| 样式 | 极简 / 学术 / 现代 |
| 页眉页脚 | 页眉（标题+日期）、页脚（页码/总页数）；对应边距为 0 时自动禁用；预览叠加显示 |
| 结构 | 显示标题、大纲书签、写入元数据、导出后打开 PDF |
| 预览 | 适应宽度、100%、缩小/放大、上一页/下一页/页码跳转；预览缩放不影响导出排版 |

## 语言

界面语言只由 Obsidian 自身的语言设置决定，插件加载时自动识别：

- `zh`、`zh-CN`、`zh-TW`、`zh-Hans`、`zh-HK` 等中文变体 → **中文**
- 其他所有语言（英语、日语、韩语、法语、德语等）→ **英文**

插件不保存独立的语言选项；修改 Obsidian 语言后重载 Obsidian 即可生效。

## 兼容性

- 仅桌面端（`isDesktopOnly: true`），不支持移动端；
- 最低 Obsidian 版本：**1.5.7**；
- 已在 **Obsidian 1.15.0 / Windows** 上手动验证 A4 导出与预览流程；其他平台/版本请使用测试样张或通过 Issue/PR 反馈。

## 隐私与数据处理

- 插件本身不上报遥测、分析或网络数据；
- 通过 Obsidian/本地文件系统读取当前笔记与库内图片，用于渲染和图片内联；
- 导出时把 PDF 写入你选择的位置；
- 导出失败时会把诊断信息（设置快照、错误栈、去除内联图片数据的打印 HTML，可能包含笔记正文）写入操作系统临时目录的 `elegant-pdf-export/`；分享前请检查/删除；
- 笔记中的远程图片、iframe 在打印时仍可能联网加载；
- HTML 清洗会移除脚本、内联事件、SMIL 动画、`srcdoc` 与危险 URL，但属于纵深防御而非完整沙箱；为兼容性保留了 CSS `url()` 与 iframe。

安全漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 预览分页是对 Chromium 打印分页的近似；页数/断页位置可能不同，差异 ≥2 页、书签缺失、内容溢出/宽表溢出会在界面中提示；
- 超过 500 页的文档回退为连续预览；
- 取消操作在块/行之间协作生效；单个超大段落或超大表格内部仍可能短暂阻塞；
- 远程图片、单张超过 12 MB、总量超过 48 MB 或库外图片不会被内联；
- 书签依赖 Chromium 输出 `af://` Link 注解；缺失锚点的标题会被剔除，而不是指向第 1 页；
- 边距极小时打印页眉页脚可能不可见；预览在边距小于 6 mm 时不叠加页眉页脚；
- 更完整的限制与历史记录见 [docs/CHANGELOG-DETAILED.zh-CN.md](docs/CHANGELOG-DETAILED.zh-CN.md)。

## 开发

需要 Node.js **>= 18** 与 pnpm **9**（`pnpm-lock.yaml` 为 lockfile v9）。

```bash
pnpm install
pnpm build            # tsc --noEmit + esbuild 生产构建
pnpm test             # 重建 + 元数据检查 + 运行全部 14 个测试文件
pnpm check:metadata   # 校验版本、清单与必需文件
```

自动化测试位于 [`tests/`](tests)（纯 Node 手写测试，包括 fake DOM 分页测试），编译后复制到被忽略的 `.test-build/` 中运行。手动回归样张与素材位于 [`test/Elegant PDF 测试/`](test/Elegant PDF 测试/)。

核心源码：

```
src/main.ts              插件入口：命令 + 文件菜单
src/modal.ts             导出弹窗、预览工具栏、状态机与导出流程
src/renderer.ts          Markdown 渲染、标题锚点、CSS 收集
src/paginate.ts          同步/异步分页引擎
src/print.ts             隐藏 webview + printToPDF
src/postprocess.ts       pdf-lib：书签与元数据
src/inspect.ts           导出后 PDF 自检
src/preview-view.ts      预览缩放 / 滚动锚点纯函数
src/sanitize.ts          打印 HTML 清洗
src/i18n.ts              基于 Obsidian 语言的界面本地化
src/settings.ts          设置模型、校验、归一化
src/presets.ts           样式预设与预览/打印共用 CSS
```

贡献指南见 [CONTRIBUTING.md](CONTRIBUTING.md)。CI 会在 Linux、Windows、macOS 上执行构建与测试；推送与 `manifest.json` 版本一致的 tag（例如 `0.5.0`）时，Release 工作流会把 `main.js`、`manifest.json`、`styles.css` 附加到 GitHub Release。

## 许可证

[MIT](LICENSE) © 2026 D_H
