/**
 * Page-aware preview pagination.
 *
 * Chromium paginates the exported PDF itself, and it never tells us where it
 * decided to break pages. The preview therefore approximates that layout:
 *
 * 1. the whole document is laid out once, off-screen, at the width of a page's
 *    content column (`renderMarkdown` + `fitMermaid` already produce it),
 * 2. blocks are streamed into page frames whose padding matches the configured
 *    page margins; a block that does not fit is moved to the next page, and a
 *    block that is taller than a page is split to fill the remaining space,
 * 3. long text is split on line boundaries, containers (lists, quotes,
 *    callouts…) on child boundaries, tables by rows, oversized images are
 *    scaled down. A page never silently clips content: if a block really cannot
 *    be split, its page frame grows instead.
 *
 * Everything here works on plain DOM (no Obsidian API) so it stays testable.
 */
import { L } from "./i18n";

export interface PageGeometry {
  /** Width of the content column, layout px (already divided by `scale`). */
  contentWpx: number;
  /** Height of the content column on one page, layout px. */
  contentHpx: number;
  /** Page box width / height in unscaled CSS px. */
  pageWpx: number;
  pageHpx: number;
  marginTopPx: number;
  marginRightPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
  /** Global zoom applied to each page's content (1 = 100%). */
  scale: number;
  /** Hide the generated title block (it is hidden in the preview stage too). */
  hideTitle?: boolean;
}

export interface PaginationResult {
  pageCount: number;
  /** Pages that hold a single block taller than the page (frame grows). */
  oversized: number;
  /**
   * Pages whose content still measured taller than the page after layout
   * (safety net against silent clipping). They also grow vertically, but no
   * single block was responsible.
   */
  overflowPages: number;
}

export interface PaginationHooks {
  /** Polled to abort cooperatively; only the async driver checks this. */
  shouldCancel?: () => boolean;
  /**
   * Called with the number of pages created so far, and once more at the end.
   * A throwing UI callback never aborts pagination.
   */
  onProgress?: (pageCount: number) => void;
  /** Yield to the event loop after at most this many queue items (default 30). */
  yieldEveryBlocks?: number;
  /** Yield to the event loop once this many ms have elapsed (default 16). */
  yieldEveryMs?: number;
}

export class PaginationCancelledError extends Error {
  constructor(message = L("Pagination cancelled", "分页已取消")) {
    super(message);
    this.name = "PaginationCancelledError";
    Object.setPrototypeOf(this, PaginationCancelledError.prototype);
  }
}

interface PageFrame {
  page: HTMLElement;
  doc: HTMLElement;
}

interface SplitPair {
  head: HTMLElement;
  tail: HTMLElement | null;
}

const EPS = 0.5;
/** Below this much room it is better to start a new page than split. */
const MIN_ROOM = 48;
/** Safety valve against a runaway loop on pathological markup. */
const MAX_ITERATIONS = 100000;
/** Give up paginating extremely long documents (the modal falls back). */
const MAX_PAGES = 500;

/**
 * Classes for a page's content column.
 *
 * `theme-light` is deliberate: the PDF is always printed as white paper with
 * light-theme variables, so the preview must use the same variables. In a dark
 * app theme Obsidian sets `--highlight-mix-blend-mode: lighten`, and callouts
 * (which use `mix-blend-mode: var(--callout-blend-mode)`) would blend to pure
 * white on the white page — i.e. they look blank in the preview but fine in the
 * PDF. Exporting `DOC_CLASS` keeps both in sync.
 */
export const DOC_CLASS =
  "markdown-preview-view markdown-rendered bp-document bp-doc theme-light";
const MEDIA_TAGS = new Set(["IMG", "VIDEO", "CANVAS", "IFRAME", "AUDIO"]);

/** Media/diagram blocks that cannot be split across pages (fitMedia shrinks whole). */
function isUnbreakableMedia(el: HTMLElement): boolean {
  if (MEDIA_TAGS.has(el.tagName)) return true;
  if (el.tagName === "SVG") return true;
  return typeof el.querySelector === "function" && el.querySelector("svg") !== null;
}
const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);

/* ------------------------------------------------------------------ *
 * Text boundaries (pure, unit tested)
 * ------------------------------------------------------------------ */

/**
 * Move a break point from `length` back to the last whitespace / newline so
 * split text does not end in the middle of a word. CJK text has no spaces, so
 * it falls back to the raw cut.
 */
export function snapBoundary(text: string, length: number): number {
  if (length >= text.length) return text.length;
  const window = text.slice(0, length);

  const newline = window.lastIndexOf("\n");
  if (newline >= 0 && newline + 1 > length * 0.5) return newline + 1;

  const space = Math.max(
    window.lastIndexOf(" "),
    window.lastIndexOf("\u3000"),
    window.lastIndexOf("\t"),
  );
  if (space >= 0 && space + 1 > length * 0.6) return space + 1;

  return length;
}

/* ------------------------------------------------------------------ *
 * Measurement
 * ------------------------------------------------------------------ */

class Measurer {
  private readonly holder: HTMLElement;
  private readonly doc: HTMLElement;
  private readonly view: Window;

  constructor(host: HTMLElement, widthPx: number) {
    const owner = host.ownerDocument;
    this.view = owner.defaultView ?? window;

    this.holder = owner.createElement("div");
    this.holder.className = "bp-measure";
    this.holder.style.cssText =
      `position:absolute;left:-100000px;top:0;width:${widthPx}px;visibility:hidden;pointer-events:none;`;

    this.doc = owner.createElement("div");
    this.doc.className = `${DOC_CLASS} bp-measure-doc`;
    this.doc.style.width = `${widthPx}px`;
    this.holder.appendChild(this.doc);
    host.appendChild(this.holder);
  }

  attach(node: HTMLElement): void {
    this.doc.appendChild(node);
  }

  detach(node: HTMLElement): void {
    if (node.parentNode === this.doc) this.doc.removeChild(node);
  }

  height(node: HTMLElement): number {
    return node.getBoundingClientRect().height;
  }

  dispose(): void {
    this.holder.remove();
  }
}

/* ------------------------------------------------------------------ *
 * Step-driven engine
 * ------------------------------------------------------------------ */

/**
 * The pagination loop as an explicit state machine, so the synchronous and
 * asynchronous entry points share exactly the same placement rules. `step()`
 * places (or gives up on) one queue item; the driver decides whether and when
 * to hand control back to the event loop.
 */
class PaginationEngine {
  private readonly host: HTMLElement;
  private readonly geo: PageGeometry;
  private readonly capacity: number;
  private readonly hooks: PaginationHooks;
  private readonly measurer: Measurer;
  private readonly pages: PageFrame[] = [];
  private readonly queue: HTMLElement[];
  private current: PageFrame | null = null;
  private oversized = 0;
  private guard = 0;

  constructor(
    stage: HTMLElement,
    host: HTMLElement,
    geo: PageGeometry,
    hooks: PaginationHooks,
  ) {
    const capacity = geo.contentHpx;
    if (!(capacity > 1)) throw new Error(L("Invalid page content height", "页面内容高度无效"));
    if (!(geo.contentWpx > 1)) throw new Error(L("Invalid page content width", "页面内容宽度无效"));

    this.host = host;
    this.geo = geo;
    this.capacity = capacity;
    this.hooks = hooks;

    normalizeTopLevel(stage);
    host.textContent = "";

    // Clone before creating the measurer: nothing below can throw and leak it.
    this.queue = topLevelBlocks(stage).map(cloneOf);
    this.measurer = new Measurer(host, geo.contentWpx);
  }

  hasWork(): boolean {
    return this.queue.length > 0;
  }

  dispose(): void {
    this.measurer.dispose();
  }

  /** Place the next queue item (splitting it or moving it to a new page). */
  step(): void {
    if (this.queue.length === 0) return;
    this.throwIfCancelled();
    this.guard += 1;
    if (this.guard > MAX_ITERATIONS) {
      throw new Error(L("Pagination exceeded the safety limit", "分页处理超出安全上限"));
    }
    if (this.pages.length > MAX_PAGES) {
      throw new Error(
        L("Document exceeds 500 pages; paginated preview skipped", "文档超过 500 页，已跳过分页预览"),
      );
    }

    const node = this.queue.shift() as HTMLElement;
    const frame = this.openPage();
    const existing = Array.from(frame.doc.childNodes);
    // Hidden blocks (e.g. a display:none element) occupy no space and must not
    // count as prior content for the heading keep-with-next rule.
    const hadContent = existing.length > 0 && this.heightOf(frame) > EPS;
    // A page holding only headings is still the head of the same heading run:
    // treat it like an empty page so "H1, H2, …" is not split up again.
    const onlyHeadings =
      hadContent &&
      existing.every(
        (child) =>
          child.nodeType === Node.ELEMENT_NODE &&
          HEADING_TAGS.has((child as HTMLElement).tagName),
      );
    frame.doc.appendChild(node);

    if (this.heightOf(frame) <= this.capacity + EPS) {
      // A heading that fits at the bottom of an already-used page would be
      // orphaned there. Move it to a fresh page instead: with no prior content
      // the heading is kept below, so the next block can share that page or
      // split into the remaining room. The queue check leaves a trailing
      // heading in place, and `hadContent` guarantees progress — a heading is
      // never moved off an empty page, so this cannot loop forever.
      // Heading-only pages are left alone as well, keeping heading runs intact.
      if (hadContent && !onlyHeadings && this.queue.length > 0 && HEADING_TAGS.has(node.tagName)) {
        // Only move a heading when too little room is left below it for the
        // following content to share the page. Moving it whenever it merely
        // fits wastes the rest of the page and roughly doubled the page count
        // on heading-heavy notes.
        const roomAfterHeading = this.capacity - this.heightOf(frame);
        // A heading directly followed by an unbreakable media/diagram block
        // must travel to a fresh page with it when the pair does not fit as a
        // whole; otherwise fitMedia would shrink a real image into the tiny
        // remaining strip (which also differs from the printed full-size
        // image) or leave the heading orphaned before a large Mermaid diagram.
        let nextNeedsFreshPage = false;
        if (this.queue.length > 0 && isUnbreakableMedia(this.queue[0])) {
          const probe = this.queue[0].cloneNode(true) as HTMLElement;
          frame.doc.appendChild(probe);
          nextNeedsFreshPage = this.heightOf(frame) > this.capacity + EPS;
          frame.doc.removeChild(probe);
        }
        if (roomAfterHeading < MIN_ROOM || nextNeedsFreshPage) {
          frame.doc.removeChild(node);
          this.closePage();
          this.queue.unshift(node);
        }
      }
      return;
    }

    // Does not fit: take it back out and look at the room that is left.
    frame.doc.removeChild(node);
    const used = this.heightOf(frame);
    const room = this.capacity - used;

    if (room >= MIN_ROOM) {
      const split = splitOnce(node, room, this.measurer, 0);
      if (split) {
        frame.doc.appendChild(split.head);
        if (this.heightOf(frame) <= this.capacity + EPS) {
          if (split.tail) this.queue.unshift(split.tail);
          return;
        }
        // Margins made it overflow: retry the untouched block on a new page.
        frame.doc.removeChild(split.head);
      }
    }

    if (used > EPS) {
      this.closePage();
      this.queue.unshift(node);
      return;
    }

    // An empty page still cannot hold the block: split it against a full page.
    const split = splitOnce(node, this.capacity, this.measurer, 0);
    if (!split) {
      frame.doc.appendChild(node);
      this.markOversized(frame);
      this.closePage();
      return;
    }

    frame.doc.appendChild(split.head);
    if (this.heightOf(frame) > this.capacity + EPS) {
      // A single unbreakable block (e.g. a huge image) is taller than a page.
      this.markOversized(frame);
      this.closePage();
    }
    if (split.tail) this.queue.unshift(split.tail);
  }

  /**
   * Finish the document: make sure there is a page, apply the global zoom,
   * flag any page that still overflows, and report the final page count.
   */
  finish(): PaginationResult {
    if (this.pages.length === 0) this.openPage();

    const zoom = Math.abs(this.geo.scale - 1) > 0.001 ? this.geo.scale : 1;
    if (zoom !== 1) {
      this.pages.forEach((frame) => {
        frame.doc.style.zoom = String(this.geo.scale);
      });
    }

    // Safety net: a page that still measures taller than its content box would
    // silently clip content. Grow it and count it. Measurement happens after
    // zoom is applied, and getBoundingClientRect() then reports visual pixels,
    // so compare against capacity scaled by the same zoom. Pages already
    // flagged as oversized hold an unsplittable block and are counted once.
    let overflowPages = 0;
    const limit = this.capacity * zoom;
    this.pages.forEach((frame) => {
      if (frame.page.classList.contains("is-oversized")) return;
      if (frame.doc.getBoundingClientRect().height > limit + EPS) {
        frame.page.classList.add("is-oversized");
        frame.page.style.height = "auto";
        overflowPages += 1;
      }
    });

    this.emitProgress(this.pages.length);
    return { pageCount: this.pages.length, oversized: this.oversized, overflowPages };
  }

  private openPage(): PageFrame {
    if (!this.current) {
      this.current = createPageFrame(this.host, this.geo);
      this.pages.push(this.current);
      this.emitProgress(this.pages.length);
    }
    return this.current;
  }

  private closePage(): void {
    this.current = null;
  }

  private heightOf(frame: PageFrame): number {
    return frame.doc.getBoundingClientRect().height;
  }

  private markOversized(frame: PageFrame): void {
    frame.page.classList.add("is-oversized");
    frame.page.style.height = "auto";
    this.oversized += 1;
  }

  private throwIfCancelled(): void {
    if (this.hooks.shouldCancel?.()) throw new PaginationCancelledError();
  }

  /** Report progress; a broken UI callback must never abort pagination. */
  private emitProgress(pageCount: number): void {
    const onProgress = this.hooks.onProgress;
    if (!onProgress) return;
    try {
      onProgress(pageCount);
    } catch (error) {
      // Ignore: progress reporting is advisory only.
    }
  }
}

/* ------------------------------------------------------------------ *
 * Entry points
 * ------------------------------------------------------------------ */

/**
 * Synchronous pagination: same placement rules as `paginateDocumentAsync`,
 * without yielding, progress reporting or cancellation. A fake DOM works
 * here because no browser-only scheduling APIs are required.
 */
export function paginateDocument(
  stage: HTMLElement,
  host: HTMLElement,
  geo: PageGeometry,
): PaginationResult {
  const engine = new PaginationEngine(stage, host, geo, {});
  try {
    while (engine.hasWork()) engine.step();
    return engine.finish();
  } finally {
    engine.dispose();
  }
}

/**
 * Yield to the browser's task queue. Deliberately `setTimeout`, never
 * requestAnimationFrame: rAF stops in background tabs and would stall
 * pagination of long documents.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Cooperative pagination: work is done in small chunks and control returns to
 * the event loop between them, keeping the modal responsive.
 *
 * Cancellation: when `hooks.shouldCancel()` turns true the measurer is removed
 * (finally) and `PaginationCancelledError` is thrown. `host` may already hold
 * partially built pages at that point, so callers must pass a scratch
 * container and discard it after a cancelled run.
 */
export async function paginateDocumentAsync(
  stage: HTMLElement,
  host: HTMLElement,
  geo: PageGeometry,
  hooks: PaginationHooks = {},
): Promise<PaginationResult> {
  const engine = new PaginationEngine(stage, host, geo, hooks);
  const yieldEveryBlocks = Math.max(1, hooks.yieldEveryBlocks ?? 30);
  const yieldEveryMs = Math.max(0, hooks.yieldEveryMs ?? 16);
  const shouldCancel = hooks.shouldCancel;
  const checkCancelled = (): void => {
    if (shouldCancel?.()) throw new PaginationCancelledError();
  };

  let sinceYield = 0;
  let lastYield = Date.now();

  try {
    checkCancelled();
    while (engine.hasWork()) {
      // engine.step() also polls shouldCancel() before each queue item, and
      // after a yield this check runs immediately before the next item.
      engine.step();
      sinceYield += 1;

      if (sinceYield >= yieldEveryBlocks || Date.now() - lastYield >= yieldEveryMs) {
        checkCancelled(); // before yielding
        await yieldToEventLoop();
        checkCancelled(); // after yielding
        sinceYield = 0;
        lastYield = Date.now();
      }
    }
    return engine.finish();
  } finally {
    engine.dispose();
  }
}

/** Wait until every `<img>` inside `root` has finished loading (or timed out). */
export function waitForImages(root: HTMLElement, timeout = 4000): Promise<void> {
  const pending = Array.from(root.querySelectorAll("img")).filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve();

  const loaded = Promise.all(
    pending.map(
      (img) =>
        new Promise<void>((resolve) => {
          const done = (): void => {
            img.removeEventListener("load", done);
            img.removeEventListener("error", done);
            resolve();
          };
          img.addEventListener("load", done);
          img.addEventListener("error", done);
        }),
    ),
  );

  const timer = new Promise<void>((resolve) => {
    setTimeout(resolve, timeout);
  });

  return Promise.race<void>([loaded.then(() => undefined), timer]);
}

/* ------------------------------------------------------------------ *
 * Stage helpers
 * ------------------------------------------------------------------ */

/** MarkdownRenderer never emits bare text at the top level, but themes can. */
function normalizeTopLevel(stage: HTMLElement): void {
  const doc = stage.ownerDocument;
  Array.from(stage.childNodes).forEach((node) => {
    if (node.nodeType !== Node.TEXT_NODE) return;
    const text = node.nodeValue ?? "";
    if (!text.trim()) return;
    const paragraph = doc.createElement("p");
    paragraph.textContent = text;
    stage.replaceChild(paragraph, node);
  });
}

function topLevelBlocks(stage: HTMLElement): HTMLElement[] {
  return Array.from(stage.childNodes).filter(
    (node): node is HTMLElement => node.nodeType === Node.ELEMENT_NODE,
  );
}

function cloneOf(node: HTMLElement): HTMLElement {
  return node.cloneNode(true) as HTMLElement;
}

/* ------------------------------------------------------------------ *
 * Pages
 * ------------------------------------------------------------------ */

function createPageFrame(host: HTMLElement, geo: PageGeometry): PageFrame {
  const doc = host.ownerDocument;

  const page = doc.createElement("div");
  page.className = "bp-page";
  page.style.boxSizing = "border-box";
  page.style.width = `${geo.pageWpx}px`;
  page.style.height = `${geo.pageHpx}px`;
  page.style.padding =
    `${geo.marginTopPx}px ${geo.marginRightPx}px ${geo.marginBottomPx}px ${geo.marginLeftPx}px`;

  const body = doc.createElement("div");
  body.className = DOC_CLASS;
  body.style.width = `${geo.contentWpx}px`;
  if (geo.hideTitle) body.classList.add("bp-hide-title");

  page.appendChild(body);
  host.appendChild(page);
  return { page, doc: body };
}

/* ------------------------------------------------------------------ *
 * Splitting
 * ------------------------------------------------------------------ */

/**
 * Split `el` into a `head` that fits `limit` px and a `tail` holding the rest.
 * Returns `null` when nothing could be placed in the head (the caller then
 * decides whether to start a new page or accept an oversized block).
 */
function splitOnce(
  el: HTMLElement,
  limit: number,
  measurer: Measurer,
  depth: number,
): SplitPair | null {
  if (depth > 8) return null;
  if (MEDIA_TAGS.has(el.tagName)) return { head: fitMedia(el, limit), tail: null };
  if (el.tagName === "TABLE") return splitTableOnce(el, limit, measurer);

  const doc = el.ownerDocument;
  const head = newShell(el, measurer);
  const children = Array.from(el.childNodes);

  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];

    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.nodeValue ?? "";
      const fit = longestFittingPrefix(head, text, limit, measurer);

      if (fit >= text.length) {
        head.appendChild(doc.createTextNode(text));
        continue;
      }

      if (fit > 0) {
        const cut = snapBoundary(text, fit);
        head.appendChild(doc.createTextNode(text.slice(0, cut)));
        const tail = shellClone(el);
        tail.appendChild(doc.createTextNode(text.slice(cut)));
        appendRest(tail, children, index + 1);
        measurer.detach(head);
        return { head, tail };
      }

      if (head.childNodes.length > 0) {
        const tail = shellClone(el);
        tail.appendChild(doc.createTextNode(text));
        appendRest(tail, children, index + 1);
        measurer.detach(head);
        return { head, tail };
      }
      // Not even one glyph fits an empty shell.
      measurer.detach(head);
      return null;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) continue;

    const clone = child.cloneNode(true) as HTMLElement;
    head.appendChild(clone);

    if (measurer.height(head) <= limit + EPS) continue;
    head.removeChild(clone);

    if (head.childNodes.length === 0) {
      // This child alone is too tall: try to break it down as well.
      const nested = splitOnce(clone, limit, measurer, depth + 1);
      if (nested) {
        head.appendChild(nested.head);
        const tail = shellClone(el);
        if (nested.tail) tail.appendChild(nested.tail);
        appendRest(tail, children, index + 1);
        measurer.detach(head);
        return { head, tail: tail.childNodes.length > 0 ? tail : null };
      }

      // Unbreakable child: keep it whole and push the rest to the tail.
      head.appendChild(clone);
      const tail = shellClone(el);
      appendRest(tail, children, index + 1);
      measurer.detach(head);
      return { head, tail: tail.childNodes.length > 0 ? tail : null };
    }

    // The child starts the tail; everything before it stays in the head.
    const tail = shellClone(el);
    tail.appendChild(clone);
    appendRest(tail, children, index + 1);
    measurer.detach(head);
    return { head, tail };
  }

  // The whole element fits.
  measurer.detach(head);
  return { head, tail: null };
}

function newShell(el: HTMLElement, measurer: Measurer): HTMLElement {
  const shell = el.cloneNode(false) as HTMLElement;
  measurer.attach(shell);
  return shell;
}

/** Detached clone of an element's box, used to collect the unplaced content. */
function shellClone(el: HTMLElement): HTMLElement {
  return el.cloneNode(false) as HTMLElement;
}

function appendRest(target: HTMLElement, children: ChildNode[], from: number): void {
  for (let index = from; index < children.length; index += 1) {
    target.appendChild(children[index].cloneNode(true));
  }
}

/**
 * Longest prefix of `text` that still fits `limit` when appended to `shell`.
 * Binary search over characters; each probe is a synchronous layout pass.
 */
function longestFittingPrefix(
  shell: HTMLElement,
  text: string,
  limit: number,
  measurer: Measurer,
): number {
  const doc = shell.ownerDocument;
  let low = 1;
  let high = text.length;
  let best = 0;

  while (low <= high) {
    const middle = (low + high) >> 1;
    const probe = doc.createTextNode(text.slice(0, middle));
    shell.appendChild(probe);
    const fits = measurer.height(shell) <= limit + EPS;
    shell.removeChild(probe);

    if (fits) {
      best = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return best;
}

/** Images / video that are taller than a page are scaled down, not split. */
function fitMedia(el: HTMLElement, limit: number): HTMLElement {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.maxHeight = `${Math.max(1, Math.floor(limit))}px`;
  clone.style.height = "auto";
  clone.style.width = "auto";
  clone.style.maxWidth = "100%";
  clone.style.objectFit = "contain";
  return clone;
}

/** Tables are split by rows, repeating `<thead>` in both halves. */
function splitTableOnce(el: HTMLElement, limit: number, measurer: Measurer): SplitPair | null {
  const doc = el.ownerDocument;
  const caption = el.querySelector(":scope > caption") as HTMLElement | null;
  const colgroup = el.querySelector(":scope > colgroup") as HTMLElement | null;
  const head = el.querySelector(":scope > thead") as HTMLElement | null;
  const headRows = head ? Array.from(head.querySelectorAll("tr")) : [];
  const bodyRows = Array.from(el.querySelectorAll("tr")).filter(
    (row) => !headRows.includes(row),
  );
  if (bodyRows.length === 0) return null;

  const headShell = tableShell(el, caption, colgroup, head, measurer);
  const headBody = ensureTbody(headShell, doc);
  let taken = 0;

  for (const row of bodyRows) {
    const clone = row.cloneNode(true) as HTMLTableRowElement;
    headBody.appendChild(clone);
    if (measurer.height(headShell) <= limit + EPS) {
      taken += 1;
      continue;
    }
    headBody.removeChild(clone);
    break;
  }

  if (taken === 0) {
    measurer.detach(headShell);
    return null;
  }

  const rest = bodyRows.slice(taken);
  measurer.detach(headShell);
  if (rest.length === 0) return { head: headShell, tail: null };

  const tailShell = tableShell(el, caption, colgroup, head, null);
  const tailBody = ensureTbody(tailShell, doc);
  rest.forEach((row) => tailBody.appendChild(row.cloneNode(true)));
  return { head: headShell, tail: tailShell };
}

function tableShell(
  table: HTMLElement,
  caption: HTMLElement | null,
  colgroup: HTMLElement | null,
  head: HTMLElement | null,
  measurer: Measurer | null,
): HTMLElement {
  const shell = table.cloneNode(false) as HTMLElement;
  if (caption) shell.appendChild(caption.cloneNode(true));
  if (colgroup) shell.appendChild(colgroup.cloneNode(true));
  if (head) shell.appendChild(head.cloneNode(true));
  if (measurer) measurer.attach(shell);
  return shell;
}

function ensureTbody(shell: HTMLElement, doc: Document): HTMLTableSectionElement {
  const existing = shell.querySelector(":scope > tbody") as HTMLTableSectionElement | null;
  if (existing) return existing;
  const body = doc.createElement("tbody");
  shell.appendChild(body);
  return body;
}
