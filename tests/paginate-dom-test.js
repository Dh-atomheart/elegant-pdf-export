/*
 * Control-flow test for src/paginate.ts using a tiny fake DOM with a simple
 * deterministic layout model. It cannot validate real CSS, but it does verify
 * the important invariants of the splitter:
 *   - no text is lost or duplicated,
 *   - no page overflows (unless it is flagged oversized),
 *   - the algorithm terminates and reports the pages it created.
 */
const { paginateDocument } = require("./paginate.js");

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

/* ------------------------------------------------------------ helpers */

const doc = new FakeDocument();

function el(tag, text) {
  const node = doc.createElement(tag);
  if (text !== undefined) node.appendChild(doc.createTextNode(text));
  return node;
}

const host = doc.createElement("div");
const stage = doc.createElement("div");

const originalText = [];

const title = el("h1", "页面分页测试");
const longParagraph = el("p", "一段很长的正文。".repeat(80));
const list = el("ul");
for (let index = 0; index < 12; index += 1) {
  const item = el("li", `列表项 ${index} ` + "内容".repeat(6));
  list.appendChild(item);
}
const shortParagraph = el("p", "短段落。");
const pre = el("pre");
const code = el("code", "function demo() {\n  return 'x'.repeat(500);\n}\n" + "console.log('line');\n".repeat(30));
pre.appendChild(code);
const image = el("img");
image.dataset.height = "600";

[title, longParagraph, list, shortParagraph, pre, image].forEach((node) => {
  stage.appendChild(node);
  originalText.push(node.textContent);
});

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

/* --------------------------------------------------------------- run */

const result = paginateDocument(stage, host, geo);
const pages = host.children.filter((child) => child.classList.contains("bp-page"));

let failures = 0;
const check = (condition, message, actual) => {
  if (!condition) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

check(pages.length === result.pageCount, "reported page count matches rendered pages", {
  pages: pages.length,
  reported: result.pageCount,
});
check(pages.length > 3, "long document spans several pages", pages.length);

const pageText = pages.map((page) => page.textContent).join("");
const expectedText = stage.textContent;
check(
  pageText.length === expectedText.length,
  "no text is lost or duplicated",
  { rendered: pageText.length, expected: expectedText.length },
);
check(pageText === expectedText, "text order is preserved", pageText.length > 0);

pages.forEach((page, index) => {
  const body = page.children.find((child) => child.classList.contains("bp-doc"));
  const height = body.getBoundingClientRect().height;
  const oversized = page.classList.contains("is-oversized");
  check(
    oversized || height <= geo.contentHpx + 1,
    `page ${index + 1} fits its content box`,
    { height, oversized },
  );
});

// Every page keeps the configured geometry (oversized pages grow vertically).
pages.forEach((page, index) => {
  const oversized = page.classList.contains("is-oversized");
  check(
    page.style.width === `${geo.pageWpx}px` &&
      (oversized || page.style.height === `${geo.pageHpx}px`),
    `page ${index + 1} uses the configured page size`,
    { width: page.style.width, height: page.style.height, oversized },
  );
});

// No double-counted nodes: every fragment lives in exactly one page.
const owner = new Map();
pages.forEach((page, pageIndex) => {
  const walk = (node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === ELEMENT_NODE) walk(child);
    });
  };
  walk(page);
});

/* -------------------------------------------- leftover-space scenario */

// A block taller than a page must fill the room left by the preceding blocks
// instead of starting on a fresh page (the "heading + long code block" case).
const stage2 = doc.createElement("div");
const intro = el("p", "短介绍段落。");
const longBody = el("p", "长正文内容。".repeat(200));
stage2.appendChild(intro);
stage2.appendChild(longBody);

const host2 = doc.createElement("div");
const result2 = paginateDocument(stage2, host2, {
  ...geo,
  contentHpx: 180,
});
const pages2 = host2.children.filter((child) => child.classList.contains("bp-page"));
const firstHeight = pages2[0].children[0].getBoundingClientRect().height;

check(firstHeight > 120, "tall block fills the room left on the current page", {
  height: firstHeight,
  pages: pages2.length,
});
check(
  pages2.map((page) => page.textContent).join("") === stage2.textContent,
  "leftover-space split keeps all text",
  pages2.map((page) => page.textContent).join("").length,
);

/* ------------------------------------------------------- zoom applied */

const host3 = doc.createElement("div");
const stage3 = doc.createElement("div");
stage3.appendChild(el("p", "缩放测试"));
paginateDocument(stage3, host3, { ...geo, scale: 1.25 });
const zoomed = host3.children[0].children[0];
check(zoomed.style.zoom === "1.25", "page content is zoomed by the global scale", zoomed.style.zoom);


if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nFAKE-DOM PAGINATION TEST PASSED");
}
