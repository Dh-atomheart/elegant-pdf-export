/*
 * Async pagination tests for src/paginate.ts, using the same deterministic
 * fake DOM as paginate-dom-test.js (copied so both tests stay self-contained).
 *
 * Covers:
 *   - PaginationResult fields (pageCount / oversized / overflowPages),
 *   - progress reporting, including a throwing UI callback,
 *   - cooperative yielding to setTimeout for a long queue,
 *   - cancellation before work, between items, and while yielded,
 *   - heading keep-with-next (orphan control),
 *   - the overflow safety net at non-1 scale (zoom-aware capacity).
 */
const {
  paginateDocument,
  paginateDocumentAsync,
  PaginationCancelledError,
} = require("./paginate.js");
const { setUiLanguageForTesting } = require("./i18n.js");

// Keep the historic Chinese cancellation message assertion in this file;
// i18n-test.js covers the English default.
setUiLanguageForTesting("zh");

/* --------------------------------------------------------- fake DOM */

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

const LINE_HEIGHT = 16;
const CHARS_PER_LINE = 40;
const BLOCK_TAGS = new Set([
  "H1", "H2", "H3", "H4", "H5", "H6", "P", "UL", "OL", "LI", "PRE",
  "BLOCKQUOTE", "DIV", "FIGURE", "SECTION", "TD", "TH", "TR",
]);

class Style {
  constructor() {
    this.cssText = "";
    this.zoom = "1";
  }
}

class FakeClassList {
  constructor() {
    this.set = new Set();
  }
  add(...names) {
    names.forEach((name) => this.set.add(name));
  }
  remove(...names) {
    names.forEach((name) => this.set.delete(name));
  }
  contains(name) {
    return this.set.has(name);
  }
}

class FakeNode {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  replaceChild(next, previous) {
    const index = this.childNodes.indexOf(previous);
    if (index >= 0) {
      this.childNodes[index] = next;
      next.parentNode = this;
      previous.parentNode = null;
    }
    return previous;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  get textContent() {
    return this.childNodes.map((child) => child.textContent ?? "").join("");
  }
}

class FakeText extends FakeNode {
  constructor(ownerDocument, value) {
    super(ownerDocument);
    this.nodeType = TEXT_NODE;
    this.nodeValue = value;
  }
  get textContent() {
    return this.nodeValue ?? "";
  }
  set textContent(value) {
    this.nodeValue = value;
  }
  cloneNode() {
    return new FakeText(this.ownerDocument, this.nodeValue);
  }
}

function isBlock(el) {
  return BLOCK_TAGS.has(el.tagName);
}

function layoutHeight(node) {
  if (node.nodeType === TEXT_NODE) {
    const text = node.nodeValue ?? "";
    if (!text) return 0;
    const lines = text
      .split("\n")
      .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0);
    return lines * LINE_HEIGHT;
  }
  if (node.tagName === "IMG") return Number(node.dataset.height ?? 100);
  let height = 0;
  for (const child of node.childNodes) height += layoutHeight(child);
  return height;
}

class FakeElement extends FakeNode {
  constructor(ownerDocument, tagName) {
    super(ownerDocument);
    this.nodeType = ELEMENT_NODE;
    this.tagName = tagName;
    this.style = new Style();
    this.classList = new FakeClassList();
    this.dataset = {};
    this._className = "";
  }
  get className() {
    return this._className;
  }
  set className(value) {
    this._className = value;
    this.classList.set = new Set(String(value).split(/\s+/).filter(Boolean));
  }
  get children() {
    return this.childNodes.filter((child) => child.nodeType === ELEMENT_NODE);
  }
  get textContent() {
    return this.childNodes.map((child) => child.textContent ?? "").join("");
  }
  set textContent(value) {
    this.childNodes = [];
    if (value) this.appendChild(new FakeText(this.ownerDocument, String(value)));
  }
  getBoundingClientRect() {
    return { height: layoutHeight(this), width: 400, top: 0, left: 0, bottom: 0, right: 400 };
  }
  querySelectorAll(selector) {
    if (selector === "tr") {
      const rows = [];
      const walk = (node) => {
        if (node.nodeType !== ELEMENT_NODE) return;
        if (node.tagName === "TR") rows.push(node);
        node.childNodes.forEach(walk);
      };
      this.childNodes.forEach(walk);
      return rows;
    }
    return [];
  }
  querySelector(selector) {
    if (selector === ":scope > thead" || selector === ":scope > tbody") {
      const tag = selector.endsWith("thead") ? "THEAD" : "TBODY";
      return this.children.find((child) => child.tagName === tag) ?? null;
    }
    return null;
  }
  cloneNode(deep) {
    const clone = new FakeElement(this.ownerDocument, this.tagName);
    clone.className = this.className;
    clone.style = Object.assign(new Style(), this.style);
    clone.dataset = { ...this.dataset };
    if (deep) this.childNodes.forEach((child) => clone.appendChild(child.cloneNode(true)));
    return clone;
  }
}

class FakeDocument {
  constructor() {
    this.defaultView = {
      getComputedStyle: (el) => ({
        marginTop: `${isBlock(el) ? 8 : 0}px`,
        marginBottom: `${isBlock(el) ? 8 : 0}px`,
      }),
    };
  }
  createElement(tag) {
    return new FakeElement(this, tag.toUpperCase());
  }
  createTextNode(value) {
    return new FakeText(this, value);
  }
}

global.Node = { TEXT_NODE, ELEMENT_NODE };
global.HTMLElement = FakeElement;

/*
 * Simulates CSS zoom's effect on getBoundingClientRect: once a page's content
 * body has a zoom other than 1, its measured height becomes
 * `layoutHeight * zoom + latePx`. `latePx` models content that only shows up
 * after zoom (font/rounding differences); pagination-time measurements (zoom
 * still "1") are untouched, so only the final safety check sees the difference.
 */
class ZoomSimDocument extends FakeDocument {
  constructor(latePx) {
    super();
    this.latePx = latePx;
  }
  createElement(tag) {
    const node = super.createElement(tag);
    const baseRect = node.getBoundingClientRect.bind(node);
    node.getBoundingClientRect = () => {
      const rect = baseRect();
      if (!node.classList.contains("bp-doc")) return rect;
      const zoom = parseFloat(node.style.zoom);
      if (!(zoom > 0) || Math.abs(zoom - 1) < 0.001) return rect;
      return { ...rect, height: rect.height * zoom + this.latePx };
    };
    return node;
  }
}

/* ------------------------------------------------------------ helpers */

const geo = {
  contentWpx: 400,
  contentHpx: 180,
  pageWpx: 500,
  pageHpx: 280,
  marginTopPx: 50,
  marginRightPx: 50,
  marginBottomPx: 50,
  marginLeftPx: 50,
  scale: 1,
};

let failures = 0;
const check = (condition, message, actual) => {
  if (!condition) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

function makeEl(ownerDocument, tag, text) {
  const node = ownerDocument.createElement(tag);
  if (text !== undefined) node.appendChild(ownerDocument.createTextNode(text));
  return node;
}

function pageEls(host) {
  return host.children.filter((child) => child.classList.contains("bp-page"));
}

function pageDoc(page) {
  return page.children.find((child) => child.classList.contains("bp-doc"));
}

/** Fake-DOM paragraph text with exactly `count` lines (40 chars / 16 px each). */
function linesOfText(count) {
  return "字".repeat(count * CHARS_PER_LINE);
}

function buildSampleStage(ownerDocument) {
  const stage = ownerDocument.createElement("div");
  const title = makeEl(ownerDocument, "h1", "异步分页测试");
  const longParagraph = makeEl(ownerDocument, "p", "一段很长的正文。".repeat(80));
  const list = ownerDocument.createElement("ul");
  for (let index = 0; index < 12; index += 1) {
    list.appendChild(makeEl(ownerDocument, "li", `列表项 ${index} ` + "内容".repeat(6)));
  }
  const shortParagraph = makeEl(ownerDocument, "p", "短段落。");
  const pre = ownerDocument.createElement("pre");
  pre.appendChild(
    makeEl(
      ownerDocument,
      "code",
      "function demo() {\n  return 'x'.repeat(500);\n}\n" + "console.log('line');\n".repeat(30),
    ),
  );
  const image = ownerDocument.createElement("img");
  image.dataset.height = "600";
  [title, longParagraph, list, shortParagraph, pre, image].forEach((node) => stage.appendChild(node));
  return stage;
}

function buildManyParagraphs(ownerDocument, count, prefix) {
  const stage = ownerDocument.createElement("div");
  for (let index = 0; index < count; index += 1) {
    stage.appendChild(makeEl(ownerDocument, "p", `${prefix} ${index}`));
  }
  return stage;
}

/* --------------------------------------------------------------- tests */

async function main() {
  /* ------------------------------------------- basics, progress, result */

  const doc1 = new FakeDocument();
  const stage1 = buildSampleStage(doc1);
  const expectedText1 = stage1.textContent;
  const host1 = doc1.createElement("div");
  const progress1 = [];

  const result1 = await paginateDocumentAsync(stage1, host1, geo, {
    onProgress: (pageCount) => progress1.push(pageCount),
  });
  const pages1 = pageEls(host1);

  check(pages1.length === result1.pageCount, "reported page count matches rendered pages", {
    pages: pages1.length,
    reported: result1.pageCount,
  });
  check(result1.pageCount > 3, "async pagination spans several pages", result1.pageCount);
  check(
    result1.oversized === 1 && result1.overflowPages === 0,
    "result exposes oversized and overflowPages (overflowPages defaults to 0)",
    { oversized: result1.oversized, overflowPages: result1.overflowPages },
  );
  check(
    progress1.length >= 2 && progress1[0] === 1 && progress1[progress1.length - 1] === result1.pageCount,
    "progress starts at page 1 and ends with the final page count",
    progress1,
  );
  check(
    progress1.every((value, index) => index === 0 || value >= progress1[index - 1]),
    "progress is monotonic",
    progress1,
  );
  const pageText1 = pages1.map((page) => page.textContent).join("");
  check(pageText1 === expectedText1, "async pagination preserves text and order", {
    rendered: pageText1.length,
    expected: expectedText1.length,
  });
  check(
    host1.children.every((child) => !child.classList.contains("bp-measure")),
    "measurer is removed after a successful async run",
    host1.children.map((child) => child.className),
  );

  // Sync and async entry points share the engine, so their page breaks match.
  const docSync = new FakeDocument();
  const stageSync = buildSampleStage(docSync);
  const hostSync = docSync.createElement("div");
  const syncResult = paginateDocument(stageSync, hostSync, geo);
  const syncPages = pageEls(hostSync);
  check(
    syncResult.pageCount === result1.pageCount &&
      syncResult.overflowPages === 0 &&
      syncPages.map((page) => page.textContent).join("\u0000") ===
        pages1.map((page) => page.textContent).join("\u0000"),
    "sync and async produce identical page breaks",
    { syncPages: syncResult.pageCount, asyncPages: result1.pageCount },
  );

  /* ------------------------------------- a throwing onProgress is harmless */

  const doc2 = new FakeDocument();
  const stage2 = doc2.createElement("div");
  for (let index = 0; index < 5; index += 1) {
    stage2.appendChild(makeEl(doc2, "p", `进度回调错误 ${index}`));
  }
  const expectedText2 = stage2.textContent;
  const host2 = doc2.createElement("div");
  const result2 = await paginateDocumentAsync(stage2, host2, geo, {
    onProgress: () => {
      throw new Error("UI progress handler failed");
    },
  });
  check(
    result2.pageCount === pageEls(host2).length,
    "a throwing progress callback does not abort pagination",
    result2,
  );
  check(
    pageEls(host2).map((page) => page.textContent).join("") === expectedText2,
    "text is intact after a throwing progress callback",
    expectedText2.length,
  );

  /* ----------------------------------- cancellation, triggered by progress */

  const doc3 = new FakeDocument();
  const stage3 = buildManyParagraphs(doc3, 80, "取消测试段落 " + "内容".repeat(12));
  const expectedText3 = stage3.textContent;
  const host3 = doc3.createElement("div");
  let cancel3 = false;
  let progressCalls3 = 0;
  let error3 = null;
  try {
    await paginateDocumentAsync(stage3, host3, geo, {
      onProgress: () => {
        progressCalls3 += 1;
        if (progressCalls3 >= 2) cancel3 = true;
      },
      shouldCancel: () => cancel3,
    });
  } catch (error) {
    error3 = error;
  }
  const partialPages3 = pageEls(host3);
  const partialText3 = partialPages3.map((page) => page.textContent).join("");
  check(
    error3 instanceof PaginationCancelledError,
    "cancellation from onProgress rejects with PaginationCancelledError",
    error3 && `${error3.name}: ${error3.message}`,
  );
  check(
    error3 instanceof Error && error3.message === "分页已取消",
    "PaginationCancelledError carries the default message",
    error3 && error3.message,
  );
  check(
    partialPages3.length > 0 && partialText3.length < expectedText3.length,
    "cancellation stops early and leaves partial scratch pages",
    { partialPages: partialPages3.length, rendered: partialText3.length, expected: expectedText3.length },
  );
  check(
    host3.children.every(
      (child) =>
        !child.classList.contains("bp-measure") && !child.classList.contains("bp-measure-doc"),
    ),
    "measurer is removed from the scratch host after cancellation",
    host3.children.map((child) => child.className),
  );
  check(
    stage3.textContent === expectedText3,
    "stage content is untouched by a cancelled run",
    stage3.textContent.length,
  );

  /* ------------------------------- cancellation before doing any work */

  const doc4 = new FakeDocument();
  const stage4 = doc4.createElement("div");
  stage4.appendChild(makeEl(doc4, "p", "立即取消"));
  const expectedText4 = stage4.textContent;
  const host4 = doc4.createElement("div");
  let cancelPolls4 = 0;
  let error4 = null;
  try {
    await paginateDocumentAsync(stage4, host4, geo, {
      shouldCancel: () => {
        cancelPolls4 += 1;
        return true;
      },
    });
  } catch (error) {
    error4 = error;
  }
  check(
    error4 instanceof PaginationCancelledError,
    "immediate cancellation rejects before doing work",
    error4 && error4.name,
  );
  check(
    host4.children.length === 0,
    "no pages or measurer remain when cancelled before starting",
    host4.children.length,
  );
  check(cancelPolls4 >= 1, "shouldCancel is polled before the first item", cancelPolls4);
  check(
    stage4.textContent === expectedText4,
    "stage content is untouched by immediate cancellation",
    stage4.textContent.length,
  );

  /* ------------------------- cancellation before each item without yields */

  const doc5 = new FakeDocument();
  const stage5 = buildManyParagraphs(doc5, 60, "条目");
  const expectedText5 = stage5.textContent;
  const host5 = doc5.createElement("div");
  let polls5 = 0;
  let error5 = null;
  try {
    await paginateDocumentAsync(stage5, host5, geo, {
      shouldCancel: () => {
        polls5 += 1;
        return polls5 >= 5;
      },
      yieldEveryBlocks: 100000,
      yieldEveryMs: 100000,
    });
  } catch (error) {
    error5 = error;
  }
  check(
    error5 instanceof PaginationCancelledError && polls5 >= 5,
    "shouldCancel is polled before every item even without yielding",
    { polls: polls5, error: error5 && error5.name },
  );
  const partialText5 = pageEls(host5).map((page) => page.textContent).join("");
  check(
    partialText5.length > 0 && partialText5.length < expectedText5.length,
    "item-level cancellation stops before the document completes",
    { rendered: partialText5.length, expected: expectedText5.length },
  );

  /* ---------------------------------------- a long queue yields to timers */

  const doc6 = new FakeDocument();
  const stage6 = buildManyParagraphs(doc6, 300, "长队列段落");
  const expectedText6 = stage6.textContent;
  const host6 = doc6.createElement("div");
  let timerFired6 = false;
  let timerSeenInProgress6 = false;
  let progressCalls6 = 0;
  let progressAfterTimer6 = 0;
  const longRun = paginateDocumentAsync(stage6, host6, geo, {
    onProgress: () => {
      progressCalls6 += 1;
      if (timerFired6) {
        timerSeenInProgress6 = true;
        progressAfterTimer6 += 1;
      }
    },
  });
  setTimeout(() => {
    timerFired6 = true;
  }, 0);
  const result6 = await longRun;
  check(timerFired6, "the test timer ran", timerFired6);
  check(
    timerSeenInProgress6 && progressAfterTimer6 > 0,
    "a long queue yields to the task queue before finishing",
    { progressCalls: progressCalls6, progressAfterTimer: progressAfterTimer6 },
  );
  check(
    result6.pageCount > 10 &&
      pageEls(host6).map((page) => page.textContent).join("") === expectedText6,
    "long async pagination keeps all pages and text",
    { pages: result6.pageCount, chars: expectedText6.length },
  );

  /* -------------------------- cancellation requested while yielded */

  const doc7 = new FakeDocument();
  const full7 = paginateDocument(buildManyParagraphs(doc7, 300, "让出取消"), doc7.createElement("div"), geo);
  const stage7 = buildManyParagraphs(doc7, 300, "让出取消");
  const host7 = doc7.createElement("div");
  let stop7 = false;
  const cancelledRun7 = paginateDocumentAsync(stage7, host7, geo, {
    shouldCancel: () => stop7,
  });
  setTimeout(() => {
    stop7 = true;
  }, 0);
  let error7 = null;
  try {
    await cancelledRun7;
  } catch (error) {
    error7 = error;
  }
  const pages7 = pageEls(host7);
  check(
    error7 instanceof PaginationCancelledError,
    "cancellation requested while yielded aborts after the yield",
    error7 && error7.name,
  );
  check(
    pages7.length > 0 && pages7.length < full7.pageCount,
    "yield-time cancellation stops the long document early",
    { partial: pages7.length, full: full7.pageCount },
  );
  check(
    host7.children.every((child) => !child.classList.contains("bp-measure")),
    "measurer is removed after yield-time cancellation",
    host7.children.length,
  );

  /* ---------------------------------------- heading keep-with-next */

  const doc8 = new FakeDocument();
  const stage8 = doc8.createElement("div");
  const introText8 = linesOfText(5);
  const headingText8 = "小节标题";
  const bodyText8 = linesOfText(8);
  stage8.appendChild(makeEl(doc8, "p", introText8));
  stage8.appendChild(makeEl(doc8, "h2", headingText8));
  stage8.appendChild(makeEl(doc8, "p", bodyText8));
  const expectedText8 = stage8.textContent;
  const host8 = doc8.createElement("div");
  await paginateDocumentAsync(stage8, host8, geo);
  const pages8 = pageEls(host8);
  check(
    pages8.length === 2,
    "a heading with room below stays on the used page and is filled with body text",
    { pages: pages8.length, heights: pages8.map((page) => pageDoc(page).getBoundingClientRect().height) },
  );
  check(
    pages8[0] &&
      pages8[0].textContent.startsWith(introText8 + headingText8) &&
      pages8[0].textContent.length > (introText8 + headingText8).length,
    "the used page no longer ends with an orphaned heading",
    pages8[0] ? pages8[0].textContent.length : null,
  );
  check(
    pages8[1] &&
      pages8[1].textContent.length > 0 &&
      !pages8[1].textContent.includes(headingText8) &&
      (introText8 + headingText8 + bodyText8).startsWith(pages8[0].textContent) &&
      !pages8[0].textContent.endsWith(headingText8),
    "the paragraph continues on the next page after the heading's share",
    pages8[1] ? pages8[1].textContent.length : null,
  );
  check(
    pages8.map((page) => page.textContent).join("") === expectedText8,
    "keeping a heading preserves document order without loss or duplication",
    expectedText8.length,
  );

  // Consecutive headings are one keep-with-next block: the second heading must
  // not be peeled off the fresh page the first heading just moved to.
  const docRun = new FakeDocument();
  const stageRun = docRun.createElement("div");
  const introRun = linesOfText(5);
  const runHeadings = "章标题" + "节标题";
  const bodyRun = linesOfText(8);
  stageRun.appendChild(makeEl(docRun, "p", introRun));
  stageRun.appendChild(makeEl(docRun, "h1", "章标题"));
  stageRun.appendChild(makeEl(docRun, "h2", "节标题"));
  stageRun.appendChild(makeEl(docRun, "p", bodyRun));
  const hostRun = docRun.createElement("div");
  await paginateDocumentAsync(stageRun, hostRun, geo);
  const pagesRun = pageEls(hostRun);
  check(
    pagesRun.length === 2 &&
      pagesRun[0].textContent.startsWith(introRun + runHeadings) &&
      pagesRun[0].textContent.length > (introRun + runHeadings).length &&
      !pagesRun[1].textContent.includes(runHeadings),
    "consecutive headings stay together with the start of their paragraph",
    pagesRun.map((page) => page.textContent.length),
  );
  check(
    pagesRun.map((page) => page.textContent).join("") === stageRun.textContent,
    "heading-run keep preserves document order",
    stageRun.textContent.length,
  );

  // Heading after content moves even when the following block cannot be split
  // into the small remaining room (no room >= MIN_ROOM here).
  const doc9 = new FakeDocument();
  const stage9 = doc9.createElement("div");
  const firstText9 = linesOfText(4);
  const secondText9 = linesOfText(4);
  const headingText9 = "后续小节";
  const lastText9 = linesOfText(3);
  stage9.appendChild(makeEl(doc9, "p", firstText9));
  stage9.appendChild(makeEl(doc9, "p", secondText9));
  stage9.appendChild(makeEl(doc9, "h3", headingText9));
  stage9.appendChild(makeEl(doc9, "p", lastText9));
  const expectedText9 = stage9.textContent;
  const host9 = doc9.createElement("div");
  paginateDocument(stage9, host9, geo);
  const pages9 = pageEls(host9);
  check(
    pages9.length === 2 &&
      pages9[0].textContent === firstText9 + secondText9 &&
      pages9[1].textContent === headingText9 + lastText9,
    "a heading after content moves to the page of the next block",
    pages9.map((page) => page.textContent.length),
  );
  check(
    pages9.map((page) => page.textContent).join("") === expectedText9,
    "heading-after-content keeps text order",
    expectedText9.length,
  );

  // A trailing heading has no following block, so it stays where it fits.
  const doc10 = new FakeDocument();
  const stage10 = doc10.createElement("div");
  const introText10 = linesOfText(5);
  const trailingHeading10 = "结尾标题";
  stage10.appendChild(makeEl(doc10, "p", introText10));
  stage10.appendChild(makeEl(doc10, "h2", trailingHeading10));
  const host10 = doc10.createElement("div");
  await paginateDocumentAsync(stage10, host10, geo);
  const pages10 = pageEls(host10);
  check(
    pages10.length === 1 && pages10[0].textContent === introText10 + trailingHeading10,
    "a heading at the end of the document stays on the current page",
    {
      pages: pages10.length,
      endsWithHeading: pages10[0] ? pages10[0].textContent.endsWith(trailingHeading10) : false,
    },
  );

  // A heading opening an empty page must be kept, otherwise it would loop.
  const doc11 = new FakeDocument();
  const stage11 = doc11.createElement("div");
  const openingHeading11 = "开头标题";
  const bodyText11 = linesOfText(3);
  stage11.appendChild(makeEl(doc11, "h1", openingHeading11));
  stage11.appendChild(makeEl(doc11, "p", bodyText11));
  const host11 = doc11.createElement("div");
  await paginateDocumentAsync(stage11, host11, geo);
  const pages11 = pageEls(host11);
  check(
    pages11.length === 1 && pages11[0].textContent === openingHeading11 + bodyText11,
    "a heading at the top of an empty page is kept with its content",
    {
      pages: pages11.length,
      kept: pages11[0] ? pages11[0].textContent === openingHeading11 + bodyText11 : false,
    },
  );

  /* ---------------------------------------- overflow safety net (zoom) */

  // Small scale: after zoom the page measures capacity * 0.8 + late = 168 px,
  // which is above capacity * scale (144) but below raw capacity (180). Only a
  // zoom-aware check catches it.
  const docOverflow = new ZoomSimDocument(40);
  const stageOverflow = docOverflow.createElement("div");
  stageOverflow.appendChild(makeEl(docOverflow, "p", linesOfText(10)));
  const hostOverflow = docOverflow.createElement("div");
  const smallScale = { ...geo, scale: 0.8 };
  const overflowResult = await paginateDocumentAsync(stageOverflow, hostOverflow, smallScale);
  const overflowPages = pageEls(hostOverflow);
  check(
    overflowResult.overflowPages === 1 && overflowResult.oversized === 0,
    "overflow safety net catches capacity * scale overflow at small scale",
    overflowResult,
  );
  check(
    overflowPages.length === 1 &&
      overflowPages[0].classList.contains("is-oversized") &&
      overflowPages[0].style.height === "auto",
    "overflow safety page is flagged and grows instead of clipping",
    overflowPages[0]
      ? {
          oversizedClass: overflowPages[0].classList.contains("is-oversized"),
          height: overflowPages[0].style.height,
        }
      : { pages: overflowPages.length },
  );
  check(
    overflowPages[0] ? pageDoc(overflowPages[0]).style.zoom === "0.8" : false,
    "the overflow page still carries the configured zoom",
    overflowPages[0] ? pageDoc(overflowPages[0]).style.zoom : null,
  );

  // Large scale: the same content measures 160 * 1.25 = 200 visual px, which is
  // above raw capacity (180) but below capacity * scale (225). Not overflow.
  const docLarge = new ZoomSimDocument(0);
  const stageLarge = docLarge.createElement("div");
  stageLarge.appendChild(makeEl(docLarge, "p", linesOfText(10)));
  const hostLarge = docLarge.createElement("div");
  const largeScale = { ...geo, scale: 1.25 };
  const largeResult = await paginateDocumentAsync(stageLarge, hostLarge, largeScale);
  const largePages = pageEls(hostLarge);
  check(
    largeResult.overflowPages === 0 && largeResult.oversized === 0,
    "a zoomed page within capacity * scale is not falsely flagged at large scale",
    largeResult,
  );
  check(
    largePages.length === 1 &&
      !largePages[0].classList.contains("is-oversized") &&
      largePages[0].style.height === `${largeScale.pageHpx}px`,
    "large-scale page keeps its fixed height instead of growing",
    largePages[0]
      ? {
          height: largePages[0].style.height,
          zoom: pageDoc(largePages[0]).style.zoom,
        }
      : { pages: largePages.length },
  );

  // A page already flagged oversized for an unsplittable block is not counted
  // again by the safety net.
  const docHuge = new ZoomSimDocument(40);
  const stageHuge = docHuge.createElement("div");
  const hugeImage = docHuge.createElement("img");
  hugeImage.dataset.height = "900";
  stageHuge.appendChild(hugeImage);
  const hostHuge = docHuge.createElement("div");
  const hugeResult = await paginateDocumentAsync(stageHuge, hostHuge, smallScale);
  const hugePages = pageEls(hostHuge);
  check(
    hugeResult.oversized === 1 && hugeResult.overflowPages === 0,
    "a page already flagged oversized is not counted again as overflow",
    hugeResult,
  );
  check(
    hugePages.length === 1 &&
      hugePages[0].classList.contains("is-oversized") &&
      hugePages[0].style.height === "auto",
    "pre-existing oversized page remains grown",
    { pages: hugePages.length, height: hugePages[0] ? hugePages[0].style.height : null },
  );

  if (failures > 0) {
    console.error(`\n${failures} ASSERTION(S) FAILED`);
    process.exitCode = 1;
  } else {
    console.log("\nASYNC PAGINATION TEST PASSED");
  }
}

main().catch((error) => {
  failures += 1;
  console.error("FAIL: unexpected error during async pagination test");
  console.error(error);
  process.exitCode = 1;
});
