---
title: Elegant PDF Export 测试笔记
author: 测试作者
keywords: [obsidian, pdf, mermaid]
---

# Elegant PDF Export · 测试笔记

这是一份用来验证导出效果的测试文档，覆盖：标题层级、正文、列表、表格、代码块，以及**小图 / 宽图 / 时序图**三种 Mermaid 场景。

## 1. 小图（验证「放大到满宽」）

下面这张图节点少、天然偏窄。用「适应宽度」时它保持原尺寸；切到「放大到满宽」应当填满内容宽度、消除右侧留白。

```mermaid
graph LR
  A[需求] --> B[设计] --> C[实现] --> D[发布]
```

## 2. 宽图（验证「适应宽度」不溢出）

下面这张图横向节点较多，默认宽度会超出页面。用「适应宽度」应当自动缩小到不溢出，且文字仍然清晰（矢量）。

```mermaid
graph LR
  A1[采集] --> A2[清洗] --> A3[特征] --> A4[训练] --> A5[评估] --> A6[部署] --> A7[监控] --> A8[回滚]
  A3 --> B1[特征库]
  A5 --> B2[指标看板]
  A7 --> B3[告警]
```

## 3. 时序图（验证复杂图形）

```mermaid
sequenceDiagram
  participant U as 用户
  participant P as 插件
  participant E as Electron
  U->>P: 点击「导出 PDF」
  P->>P: 渲染 HTML + 测量图表
  P->>E: webview.printToPDF(scale, pageSize)
  E-->>P: PDF Buffer
  P->>P: pdf-lib 加书签/元数据
  P-->>U: 保存并提示
```

## 4. 表格跨页

| 阶段 | 耗时 | 说明 |
|---|---|---|
| 需求澄清 | 0.5d | 含评审 |
| 设计 | 1d | 含原型 |
| 实现 | 3d | 含单测 |
| 测试 | 1d | 回归 + 验收 |
| 发布 | 0.5d | 灰度后全量 |

## 5. 代码块

```ts
export function fitMermaid(root: HTMLElement, width: number) {
  const svgs = root.querySelectorAll("svg");
  svgs.forEach((svg) => {
    svg.style.width = `${width}px`;
    svg.style.height = "auto";
  });
}
```

## 6. 引用与列表

> 好的导出不是「把网页打印出来」，而是「重新排版成一份文档」。

- 全局缩放调疏密
- 图表适配调单图
- 样式预设调风格

### 三级标题

正文段落用于测试行高与段距。中英文混排：Obsidian PDF export、排版、Mermaid、百分比缩放。

## 7. 手动检查清单

1. 大纲书签是否按 H1/H2/H3 层级生成；
2. 页脚页码是否连续；
3. 小图在「放大到满宽」下是否填满；
4. 宽图在「适应宽度」下是否不溢出；
5. 缩放 120% 后，分页与留白是否更合理。
