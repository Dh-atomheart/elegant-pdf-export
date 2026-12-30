---
title: Elegant PDF 导出测试样张
author: Elegant PDF Export
keywords: [obsidian, pdf, 测试, mermaid, 表格, 代码, 图片]
---

# Elegant PDF 导出测试样张

> [!info] 这份文档的用途
> 一次导出即可覆盖本插件支持的主要 Markdown 特性，并暴露常见排版问题。
> 每一节都写了「✅ 检查点」，导出后逐条对照即可。

## 0. 使用说明

1. 打开本笔记 → 命令面板执行 **「导出当前笔记为 PDF」**。
2. 建议至少导出三次：**A4 / B5 / 16 开**，分别观察纸张尺寸、页数与分页。
3. 重点检查：超高图片是否缩进一页内、长代码块是否跨页、长表格表头是否重复、Mermaid 是否矢量清晰、图片是否齐全。

### 0.1 本样张覆盖的特性

- [x] 页面尺寸 / 方向 / 边距 / 全局缩放
- [x] 标题层级 → PDF 大纲书签
- [x] 长段落、长代码块、长表格的分页行为
- [x] 图片：宽图、超高图、指定宽度、Markdown 语法
- [x] Mermaid：流程图、宽图、高时序图、状态图、甘特图、饼图
- [x] 数学公式、脚注、Callout、任务清单、嵌入笔记

---

## 1. 文本与排版

### 1.1 长段落（必然跨页）

> ✅ 检查点：段落被切开时，不应该出现半行被裁掉；页面底部不应出现大块空白。

大模型的原生记忆能力很弱，它只能依赖上下文窗口里现存的文本，因此第一次把「记忆」当成工程问题来处理时，几乎所有方案都会先遇到三个硬约束：上下文长度有限、超长历史会稀释关键信息、跨会话无法继承状态。把这三件事拆开看，会发现它们分别对应「容量」「检索」「持久化」，而这三者又共同决定了系统在真实业务里的可用边界。很多团队最初的直觉是不断加大模型上下文，但很快会撞上成本与延迟的墙：上下文越长，首 token 延迟越高、推理越不稳定，而且历史对话里的噪声会被一并送入模型，稀释掉真正重要的指令。

第二层约束来自信息密度。一次完整的客服会话里，真正需要长期保留的往往只有十几条事实：用户是谁、买了什么、遇到什么问题、已经尝试过哪些方案、哪些是禁忌。其余大量内容属于过程性信息，只在当轮有效。如果把它们全部写进长期记忆，检索时就会引入大量无关片段，让模型在「看起来相关」的噪声里做出错误归纳。反过来，如果压缩过度，又会丢失上下文，导致同一问题反复确认，体验极差。

第三层约束是时间。用户的偏好会变化，订单状态会流转，旧的结论可能已经过期。长期记忆如果没有版本与时间维度，模型就可能把三个月前的临时方案当成当前方针。工程上通常要给每条记忆带上时间戳、来源与置信度，并在读取时优先选择近期且高置信的记录；这一步做不好，记忆系统越复杂，错误反而越隐蔽。

第四层约束是评估。没有稳定的评测集，就无法判断「记忆」究竟改善了体验，还是仅仅让回答变长。实践中比较有效的做法是构造带标准答案的多轮对话样本，分别测量「首次解决率」「平均轮次」「事实错误率」三项指标，并在灰度环境里对比开启与关闭记忆的差异。只有这些指标稳定向好，才值得把记忆链路做得更复杂。

### 1.2 行内格式

**粗体**、*斜体*、***粗斜体***、~~删除线~~、==高亮==、`行内代码`、<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>、H~2~O、X^2^、[外部链接](https://obsidian.md)、[[#1.3 长英文单词与 URL]]、脚注[^note]。

### 1.3 长英文单词与 URL

**超长单词（不应破坏版心）：**

Pneumonoultramicroscopicsilicovolcanoconiosissupercalifragilisticexpialidociousantidisestablishmentarianismfloccinaucinihilipilification

**超长 URL（应自动换行）：**

https://example.com/a/very/long/path/that/should/wrap/instead/of/overflowing/the/content/box?with=query&and=parameters&and=more&and=more&and=more

> ✅ 检查点：以上两行都必须在版心内换行，不允许横向溢出或截断。

### 1.4 引用与嵌套引用

> 第一层引用：记忆系统的本质是「在有限上下文里做取舍」。
>
> > 第二层引用：取舍的依据来自业务目标，而不是模型能力。
> >
> > > 第三层引用：目标一旦确定，容量、检索与持久化才有明确的评价标准。

### 1.5 中文标点与混排

中文标点：“双引号”、‘单引号’、《书名号》、——破折号、……省略号、；分号、：冒号、（括号）【方头括号】；English words mixed with 中文，数字 1234567890，版本号 v0.2.0，代码 `const x = 1;`。

Emoji：😀 🎉 🚀 📄 ✅ ❌ 🔍

---

## 2. 列表

### 2.1 无序列表（三层嵌套）

- 容量层
  - 上下文窗口
  - 摘要与压缩
    - 抽取式摘要
    - 生成式摘要
- 检索层
  - 向量检索
  - 关键词检索
- 持久化层
  - 关系型存储
  - 对象存储

### 2.2 有序列表

1. 收集原始对话
2. 抽取稳定事实
3. 写入长期记忆
4. 在下一轮对话中召回
5. 根据反馈更新置信度

### 2.3 任务清单

- [x] 设计记忆分层
- [x] 实现写入管线
- [x] 实现召回策略
- [ ] 接入评测集
- [ ] 灰度发布
- [ ] 做成本对比

---

## 3. Callouts

> [!note] 说明
> 普通提示框，用于补充背景信息。

> [!tip] 技巧
> 先用小样本跑通链路，再考虑向量化与重排。

> [!warning] 注意
> 长期记忆里不要存放密钥、身份证号等敏感信息。

> [!danger] 危险
> 未经确认的写入可能污染记忆库，导致后续所有回答都被带偏。

> [!quote] 引用
> “记忆不是把所有东西都存下来，而是知道什么时候该想起什么。”

> [!example]- 可折叠的示例
> 折叠状态下也会完整打印：导出后应展开显示这段内容，且折叠箭头被隐藏。
>
> - 示例条目一
> - 示例条目二

> [!faq] 嵌套 Callout
> > [!success] 内层
> > 嵌套的提示框应保持正确的边框与配色。

> ✅ 检查点：Callout 的图标、标题颜色与背景色在 PDF 中应保留；折叠的示例也应展开显示内容。

---

## 4. 代码

### 4.1 多语言短代码块

```javascript
function summarize(messages, maxTokens = 2000) {
  const sorted = [...messages].sort((a, b) => b.timestamp - a.timestamp);
  const kept = [];
  let used = 0;
  for (const message of sorted) {
    const cost = estimateTokens(message.content);
    if (used + cost > maxTokens) break;
    kept.push(message);
    used += cost;
  }
  return kept.reverse();
}
```

```typescript
interface MemoryRecord {
  id: string;
  kind: "fact" | "preference" | "event";
  text: string;
  confidence: number;
  updatedAt: number;
}

export function isFresh(record: MemoryRecord, now = Date.now()): boolean {
  return now - record.updatedAt < 90 * 24 * 60 * 60 * 1000;
}
```

```python
def compress(records, limit=10):
    ranked = sorted(records, key=lambda r: (r.confidence, r.updated_at), reverse=True)
    return [f"{r.kind}: {r.text}" for r in ranked[:limit]]
```

```bash
pnpm install
node esbuild.config.mjs production
cp main.js manifest.json styles.css "$OBSIDIAN_VAULT/.obsidian/plugins/elegant-pdf-export/"
```

```json
{
  "scale": 1,
  "pageSize": "A4",
  "marginPreset": "default",
  "preset": "modern",
  "mermaidFit": "fit-width"
}
```

```sql
SELECT kind, COUNT(*) AS total
FROM memory_records
WHERE updated_at > NOW() - INTERVAL '90 days'
GROUP BY kind
ORDER BY total DESC;
```

```css
.markdown-preview-view {
  padding: 0 !important;
  margin: 0 !important;
  overflow: visible !important;
}
```

### 4.2 超长代码块（应跨页拆分）

> ✅ 检查点：这一块超过一整页，PDF 中应当允许中途分页；分页处不应出现大面积空白，也不应把后一页的开头吞掉。

```typescript
/**
 * 一个足够长的任务队列实现，用于测试代码块跨页。
 * 预期行为：允许在行边界处自然分页。
 */

type Handler<T> = (task: T) => Promise<void>;

interface QueueOptions {
  concurrency: number;
  retry: number;
  backoffMs: number;
  onError?: (error: unknown, task: unknown) => void;
}

interface Task<T> {
  id: string;
  payload: T;
  attempts: number;
  createdAt: number;
}

export class TaskQueue<T> {
  private readonly handler: Handler<T>;
  private readonly options: QueueOptions;
  private readonly pending: Task<T>[] = [];
  private running = 0;
  private closed = false;
  private seq = 0;

  constructor(handler: Handler<T>, options: Partial<QueueOptions> = {}) {
    this.handler = handler;
    this.options = {
      concurrency: 4,
      retry: 3,
      backoffMs: 250,
      ...options,
    };
  }

  get size(): number {
    return this.pending.length;
  }

  get active(): number {
    return this.running;
  }

  push(payload: T): string {
    if (this.closed) throw new Error("queue is closed");
    this.seq += 1;
    const id = `task-${this.seq}`;
    this.pending.push({ id, payload, attempts: 0, createdAt: Date.now() });
    this.drain();
    return id;
  }

  close(): void {
    this.closed = true;
  }

  private drain(): void {
    while (this.running < this.options.concurrency && this.pending.length > 0) {
      const task = this.pending.shift() as Task<T>;
      this.running += 1;
      void this.run(task);
    }
  }

  private async run(task: Task<T>): Promise<void> {
    try {
      await this.handler(task.payload);
    } catch (error) {
      task.attempts += 1;
      if (task.attempts <= this.options.retry) {
        const delay = this.options.backoffMs * 2 ** (task.attempts - 1);
        this.pending.push(task);
        await sleep(delay);
      } else {
        this.options.onError?.(error, task.payload);
        console.error(`task ${task.id} failed after ${task.attempts} attempts`, error);
      }
    } finally {
      this.running -= 1;
      if (this.pending.length > 0) this.drain();
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ */
/* 下面是重复的示例数据，用来把代码块撑到一页以上。                    */
/* ------------------------------------------------------------------ */

const samples = [
  { user: "u-001", text: "我想查询上个月的订单", tags: ["order", "query"] },
  { user: "u-002", text: "这个功能怎么退款", tags: ["refund"] },
  { user: "u-003", text: "帮我把收件地址改成公司", tags: ["address", "update"] },
  { user: "u-004", text: "为什么我的优惠券不能用了", tags: ["coupon", "issue"] },
  { user: "u-005", text: "发票可以重开吗", tags: ["invoice"] },
  { user: "u-006", text: "我想取消刚才的订单", tags: ["order", "cancel"] },
  { user: "u-007", text: "物流一直没有更新", tags: ["logistics", "issue"] },
  { user: "u-008", text: "会员到期后还能看课程吗", tags: ["membership"] },
];

export async function runSamples(): Promise<void> {
  const queue = new TaskQueue<{ user: string; text: string }>(async (task) => {
    const tokens = task.text.length;
    if (tokens > 30) throw new Error("too long");
    await sleep(10);
  });

  for (const sample of samples) {
    queue.push(sample);
  }

  while (queue.active > 0 || queue.size > 0) {
    await sleep(20);
  }

  queue.close();
}
```

### 4.3 超长单行（应自动换行）

```text
这是一段故意写成一行的超长文本：智能体记忆系统的设计需要在容量、检索、持久化、时效性与可解释性之间取得平衡，任何单点优化都可能在其他维度引入新的问题，因此工程上通常采用分层结构，把短期上下文、工作记忆与长期记忆分别处理，再通过统一的召回接口把它们组合成一次推理所需的上下文窗口，并在写入端通过置信度、时间戳与来源进行约束，最终用离线评测与线上灰度共同验证收益。
```

### 4.4 行内代码密集段落

配置项 `scale` 控制全局缩放，`pageSize` 选择纸张，`marginPreset` 决定边距，`preset` 影响字体与行高，`mermaidFit` 决定图表适配策略，`showHeader` 与 `showFooter` 控制页眉页脚，`bookmarks` 决定是否写入大纲，`metadata` 决定是否写入标题、作者与关键词。

---

## 5. 表格

### 5.1 小表

| 层级 | 名称 | 存储位置 | 典型场景 |
|---|---|---|---|
| L1 | 对话历史 | 上下文窗口 | 单轮问答 |
| L2 | 工作记忆 | 会话状态 | 多轮任务 |
| L3 | 语义记忆 | 向量库 | 跨会话检索 |
| L4 | 观测记忆 | 压缩摘要 | 长期偏好 |

### 5.2 宽表（10 列）

| 编号 | 用户 | 渠道 | 意图 | 情绪 | 轮次 | 耗时(s) | 是否解决 | 置信度 | 备注 |
|---|---|---|---|---|---|---|---|---|---|
| 001 | u-001 | App | 查订单 | 中性 | 3 | 12.4 | 是 | 0.92 | 无 |
| 002 | u-002 | Web | 退款 | 焦虑 | 6 | 41.7 | 是 | 0.88 | 需人工确认 |
| 003 | u-003 | App | 改地址 | 中性 | 2 | 8.1 | 是 | 0.95 | 无 |
| 004 | u-004 | 小程序 | 优惠券 | 不满 | 9 | 63.2 | 否 | 0.61 | 规则冲突 |
| 005 | u-005 | Web | 开发票 | 中性 | 4 | 19.8 | 是 | 0.9 | 需邮寄 |

### 5.3 长表（30 行，应跨页且重复表头）

| # | 记忆类型 | 内容摘要 | 来源 | 置信度 | 更新时间 |
|---|---|---|---|---|---|
| 1 | 偏好 | 偏好中文回答 | 对话 | 0.95 | 2026-01-04 |
| 2 | 事实 | 常用邮箱为工作邮箱 | 资料 | 0.99 | 2026-01-05 |
| 3 | 事件 | 上次退款已到账 | 工单 | 0.93 | 2026-01-07 |
| 4 | 偏好 | 喜欢简洁分点 | 反馈 | 0.82 | 2026-01-09 |
| 5 | 事实 | 所在城市为杭州 | 对话 | 0.9 | 2026-01-10 |
| 6 | 事件 | 2026-01-12 升级会员 | 订单 | 0.99 | 2026-01-12 |
| 7 | 偏好 | 不喜欢电话回访 | 反馈 | 0.88 | 2026-01-15 |
| 8 | 事实 | 使用 iPhone 客户端 | 设备 | 0.97 | 2026-01-16 |
| 9 | 事件 | 咨询过发票重开 | 工单 | 0.91 | 2026-01-18 |
| 10 | 偏好 | 关注物流时效 | 对话 | 0.79 | 2026-01-20 |
| 11 | 事实 | 收货地址为公司前台 | 资料 | 0.96 | 2026-01-22 |
| 12 | 事件 | 取消过一次订单 | 订单 | 0.98 | 2026-01-24 |
| 13 | 偏好 | 偏好上午处理事务 | 对话 | 0.71 | 2026-01-26 |
| 14 | 事实 | 使用优惠券下单 | 订单 | 0.94 | 2026-01-28 |
| 15 | 事件 | 反馈过页面卡顿 | 反馈 | 0.85 | 2026-02-01 |
| 16 | 偏好 | 喜欢表格化对比 | 反馈 | 0.83 | 2026-02-03 |
| 17 | 事实 | 会员等级为黄金 | 订单 | 0.99 | 2026-02-05 |
| 18 | 事件 | 咨询过跨店满减 | 工单 | 0.87 | 2026-02-07 |
| 19 | 偏好 | 不接受夜间推送 | 设置 | 0.92 | 2026-02-09 |
| 20 | 事实 | 常用支付方式为余额 | 订单 | 0.95 | 2026-02-11 |
| 21 | 事件 | 申请过一次价保 | 工单 | 0.9 | 2026-02-13 |
| 22 | 偏好 | 关注售后响应速度 | 反馈 | 0.84 | 2026-02-15 |
| 23 | 事实 | 常购品类为数码 | 订单 | 0.93 | 2026-02-17 |
| 24 | 事件 | 退换过一次商品 | 工单 | 0.96 | 2026-02-19 |
| 25 | 偏好 | 希望保留沟通记录 | 对话 | 0.78 | 2026-02-21 |
| 26 | 事实 | 使用两台设备登录 | 设备 | 0.9 | 2026-02-23 |
| 27 | 事件 | 参加过会员活动 | 订单 | 0.88 | 2026-02-25 |
| 28 | 偏好 | 喜欢短句结论先行 | 反馈 | 0.86 | 2026-02-27 |
| 29 | 事实 | 关注过新品预告 | 行为 | 0.8 | 2026-03-01 |
| 30 | 事件 | 咨询过企业采购 | 工单 | 0.89 | 2026-03-03 |

> ✅ 检查点：长表跨页时表头应重复出现，行不应被从中间裁断。

---

## 6. 数学公式

### 6.1 行内公式

质能方程 $E = mc^2$，勾股定理 $a^2 + b^2 = c^2$，以及带下标的 $x_{i,j}$ 与分式 $\frac{a+b}{c+d}$。

### 6.2 块级公式

$$
\int_{-\infty}^{+\infty} e^{-x^2}\,\mathrm{d}x = \sqrt{\pi}
$$

$$
\begin{pmatrix}
a & b \\
c & d
\end{pmatrix}
\begin{pmatrix}
x \\
y
\end{pmatrix}
=
\begin{pmatrix}
ax + by \\
cx + dy
\end{pmatrix}
$$

$$
\begin{aligned}
\mathcal{L}(\theta) &= \sum_{i=1}^{n} \log p_\theta(y_i \mid x_i) \\
&= \sum_{i=1}^{n} \left[ \log \frac{\exp(s_\theta(x_i, y_i))}{\sum_{j} \exp(s_\theta(x_i, y_j))} \right]
\end{aligned}
$$

> ✅ 检查点：公式栅格清晰、不模糊；行内公式与正文基线对齐。

---

## 7. Mermaid 图表

### 7.1 小流程图

```mermaid
flowchart LR
  A[用户输入] --> B{是否命中记忆}
  B -- 是 --> C[召回记忆]
  B -- 否 --> D[走通用回答]
  C --> E[生成回复]
  D --> E
```

### 7.2 宽流程图

```mermaid
flowchart TB
  subgraph access["接入层"]
    A1[App] --> A2[网关]
    A2 --> A3[会话服务]
    A3 --> A4[意图识别]
  end
  subgraph memory["记忆层"]
    B1[短期上下文] --> B2[工作记忆]
    B2 --> B3[长期记忆]
    B3 --> B4[向量检索]
    B4 --> B5[重排]
  end
  subgraph model["模型层"]
    C1[Prompt 组装] --> C2[大模型]
    C2 --> C3[结果校验]
  end
  A4 --> C1
  B2 --> C1
  B5 --> C1
  C3 --> D1[回复]
  C3 --> B3
```

### 7.3 高时序图（应缩进一页内）

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant G as 网关
  participant M as 记忆服务
  participant L as LLM
  U->>G: 发送问题
  G->>M: 查询会话记忆
  M-->>G: 返回短期上下文
  G->>M: 检索长期记忆
  M-->>G: 返回 Top-K 事实
  G->>L: 组装 Prompt
  L-->>G: 生成草稿
  G->>M: 写入新事实
  M-->>G: 写入成功
  G-->>U: 返回回答
  U->>G: 追问细节
  G->>M: 召回相关片段
  M-->>G: 返回片段
  G->>L: 二次生成
  L-->>G: 修正回答
  G-->>U: 返回修正结果
  U->>G: 确认解决
  G->>M: 更新置信度
  M-->>G: 完成
  G-->>U: 结束会话
```

### 7.4 状态图

```mermaid
stateDiagram-v2
  state "待接入" as Idle
  state "已接入" as Ready
  state "运行中" as Running
  state "降级" as Degraded
  state "维护" as Maintenance
  [*] --> Idle
  Idle --> Ready : 配置完成
  Ready --> Running : 启动
  Running --> Degraded : 依赖超时
  Degraded --> Running : 恢复
  Running --> Maintenance : 人工介入
  Maintenance --> Running : 发布完成
  Running --> [*] : 下线
```

### 7.5 甘特图

```mermaid
gantt
  title 记忆系统迭代计划
  dateFormat  YYYY-MM-DD
  axisFormat  %m-%d
  section 设计
  需求梳理      :done,    a1, 2026-01-05, 7d
  方案评审      :done,    a2, after a1, 3d
  section 开发
  写入管线      :active,  b1, 2026-01-15, 10d
  召回策略      :         b2, after b1, 12d
  压缩与归档    :         b3, after b2, 8d
  section 验证
  离线评测      :         c1, after b3, 6d
  灰度发布      :         c2, after c1, 5d
```

### 7.6 饼图

```mermaid
pie showData
  title 记忆类型占比
  "事实" : 45
  "偏好" : 25
  "事件" : 20
  "其他" : 10
```

> ✅ 检查点：所有图表都是矢量（放大不糊）；高时序图不应跨页被裁；宽图不溢出。

---

## 8. 图片

### 8.1 宽图（wikilink 嵌入）

![[wide.png]]

> ✅ 检查点：9 条彩色竖带完整、左上角有绿色小方块、右下角有洋红色小方块、四周有黑色边框。

### 8.2 超高图（应缩进一页内）

![[tall.png]]

> ✅ 检查点：图片整体缩放到一页高度以内；**顶部绿色条**与**底部洋红色条**都要能看到，说明没有被裁切。

### 8.3 Markdown 图片语法

![宽图（1600 × 500）](assets/wide.png)

### 8.4 指定宽度的嵌入

![[icon.png|120]]

> ✅ 检查点：图标被缩到约 120px 宽，且清晰不模糊。

### 8.5 图片与文字混排

左侧是一段说明文字，右侧是图标。图片在 PDF 中应与文字保持合理间距，不应与正文重叠，也不应把行高撑坏。

![[icon.png|80]]

---

## 9. 嵌入

### 9.1 整篇嵌入

![[测试嵌入笔记]]

### 9.2 标题嵌入

![[测试嵌入笔记#嵌入小节]]

### 9.3 不存在的嵌入（应保持原样，不应导致导出失败）

![[完全不存在的笔记文件]]

> ✅ 检查点：嵌入内容完整出现在 PDF 中；不存在的嵌入不会让导出中断。

---

## 10. 链接、分隔线与特殊字符

### 10.1 链接

- 外部链接：[Obsidian 官网](https://obsidian.md)
- 带标题的链接：[帮助文档](https://help.obsidian.md "Obsidian Help")
- 站内链接：[[测试嵌入笔记]]
- 本文锚点：[[#5.3 长表（30 行，应跨页且重复表头）]]

### 10.2 分隔线

上面是分隔线。

---

下面是第二条分隔线。

***

### 10.3 特殊字符

零宽空格：​（不可见）

不换行空格： 

全角空格：　　（两个全角空格）

数学符号：≤ ≥ ≠ ≈ ∞ ∑ ∏ √ ∫ ∂ ∇

箭头：→ ← ↑ ↓ ⇒ ⇐ ⇔

框线符号：┌ ┬ ┐ ├ ┼ ┤ └ ┴ ┘ ━ ┃

### 10.4 原始 HTML

<u>下划线</u>、<mark>标记</mark>、<sub>下标</sub>、<sup>上标</sup>、<kbd>Ctrl</kbd>+<kbd>S</kbd>

<details>
<summary>点击展开的 HTML 折叠</summary>

折叠内容：在 PDF 中默认展开显示，不应丢失。

</details>

---

## 11. 分页压力测试

> 下面重复 6 组结构，用来把文档撑到 10 页以上，检查长文档的分页稳定性。

### 11.1 第 1 组

智能体在长任务中需要维护一个可回溯的执行轨迹，轨迹既包含工具调用，也包含中间结论。轨迹过长会挤占上下文，过短又难以复盘，因此通常会按「步骤」聚合，并在关键节点做一次压缩。

- 记录工具名与参数
- 记录返回值摘要
- 记录失败原因
- 记录回滚点

```javascript
const step = { tool: "search", args: { q: "memory" }, ok: true, ms: 42 };
```

| 步骤 | 动作 | 结果 |
|---|---|---|
| 1 | 解析意图 | 成功 |
| 2 | 召回记忆 | 命中 3 条 |
| 3 | 生成回答 | 成功 |

### 11.2 第 2 组

压缩策略通常有三种：按时间窗口截断、按重要性排序保留、以及用模型生成结构化摘要。三者可以组合使用，但组合越多，行为就越难预测，因此需要在评测集上逐项对比。

- 时间窗口：实现简单，容易丢失长期偏好
- 重要性排序：需要额外的打分模型
- 结构化摘要：成本较高，但可解释性好

```javascript
const policy = { window: "7d", topK: 8, summary: true };
```

| 策略 | 成本 | 保真度 |
|---|---|---|
| 截断 | 低 | 低 |
| 排序 | 中 | 中 |
| 摘要 | 高 | 高 |

### 11.3 第 3 组

多轮对话里，用户的目标可能中途改变。系统需要识别「目标漂移」，并在记忆里保留变更历史，而不是简单覆盖旧值，否则会出现前后矛盾的回答。

- 识别目标变更
- 保留旧值并标注失效
- 在召回时选择最新有效值

```javascript
const change = { at: "2026-03-01", from: "A", to: "B", reason: "用户改口" };
```

| 字段 | 旧值 | 新值 |
|---|---|---|
| 收货地址 | 公司 | 家 |
| 发票类型 | 电子 | 纸质 |

### 11.4 第 4 组

记忆的写入需要幂等。同一个事实可能被多次抽取，如果不去重，检索时就会被同一内容反复占位，稀释其它信息。

- 内容指纹去重
- 置信度合并
- 时间戳更新

```javascript
const fingerprint = (text) => text.trim().toLowerCase().replace(/\s+/g, " ");
```

| 检查项 | 说明 |
|---|---|
| 去重键 | 归一化后的文本 |
| 合并规则 | 取较高置信度 |
| 冲突处理 | 保留较新记录 |

### 11.5 第 5 组

召回阶段通常采用「向量粗排 + 交叉编码精排」的两段式结构。粗排负责覆盖率，精排负责准确率，两者共同决定最终进入 Prompt 的片段。

- 粗排：向量相似度，Top 50
- 精排：交叉编码，Top 8
- 截断：按 Token 预算压缩

```javascript
const recall = { coarse: 50, fine: 8, budget: 2000 };
```

| 阶段 | 候选数 | 延迟 |
|---|---|---|
| 粗排 | 50 | 12 ms |
| 精排 | 8 | 38 ms |

### 11.6 第 6 组

最后是观测。没有观测就没有优化：需要记录命中率、注入 Token 数、回答采纳率与用户反馈，并把这些指标与业务指标放在同一张看板上。

- 命中率
- 注入 Token 数
- 采纳率
- 用户满意度

```javascript
const metrics = ["hit_rate", "injected_tokens", "adoption", "csat"];
```

| 指标 | 目标 | 现状 |
|---|---|---|
| 命中率 | ≥ 70% | 64% |
| 注入 Token | ≤ 1200 | 980 |
| 采纳率 | ≥ 55% | 58% |

---

## 12. 导出检查清单

| 检查项 | 期望结果 | 结果 |
|---|---|---|
| 纸张尺寸 | 与面板选择一致（A4 / B5 / 16 开…） | ☐ |
| 页眉 | 左：文件名/标题；右：日期 | ☐ |
| 页脚 | 页码 n / N，末页 N 正确 | ☐ |
| 大纲书签 | 层级与标题一致，点击可跳转 | ☐ |
| 长段落分页 | 行不被裁断 | ☐ |
| 长代码块 | 允许跨页，无大面积空白 | ☐ |
| 长表格 | 跨页且表头重复 | ☐ |
| 宽表 | 不溢出，单元格换行正常 | ☐ |
| Mermaid | 矢量清晰，高图不裁切 | ☐ |
| 图片 | 宽图完整、超高图缩放、图标清晰 | ☐ |
| 公式 | 清晰、基线对齐 | ☐ |
| Callout | 颜色与图标保留 | ☐ |
| 嵌入笔记 | 内容完整 | ☐ |
| 不存在的嵌入 | 不影响导出 | ☐ |
| 页数一致性 | 预览页数与 PDF 页数接近 | ☐ |

[^note]: 这是一个脚注，用来验证脚注编号与注释区在 PDF 中的表现。
