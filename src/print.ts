import type { PdfExportSettings } from "./settings";
import { getMarginsMm, getPageMm } from "./settings";
import { L } from "./i18n";

export interface PrintPayload {
  html: string;
  css: string;
  settings: PdfExportSettings;
  title: string;
}

/**
 * Obsidian ships `printToPDF`-friendly print styles in `app.css`:
 *
 *     @media print { body > :not(.print) { display: none !important } }
 *     @media print { .print .markdown-preview-view .callout-content { … } }
 *
 * So the print document needs two levels: a direct `<body>` child carrying the
 * `print` class, and a nested `.markdown-preview-view` for the content. Putting
 * both classes on one element makes every `.print .markdown-preview-view …`
 * rule (folded callouts, embed overflow, external links, color adjust) miss —
 * which is why folded callouts used to print as title-only boxes.
 */
const PRINT_ROOT_CLASS = "print bp-print-root";
const PRINT_DOC_CLASS = "markdown-preview-view markdown-rendered bp-document";

function createWebview(): WebviewTag {
  const webview = document.createElement("webview") as unknown as WebviewTag;
  webview.setAttribute(
    "style",
    "position:fixed;left:-100000px;top:0;width:900px;height:1200px;border:0;background:#fff;",
  );
  document.body.appendChild(webview);
  return webview;
}

function waitForLoad(webview: WebviewTag, timeout = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      webview.removeEventListener("dom-ready", onReady);
      webview.removeEventListener("did-finish-load", onReady);
      webview.removeEventListener("did-fail-load", onReady);
    };
    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(L("Print view load timed out", "打印视图加载超时")));
    }, timeout);

    webview.addEventListener("dom-ready", onReady);
    webview.addEventListener("did-finish-load", onReady);
    // A failed navigation still gives us a scriptable page; the content is
    // injected below, so a missing host page is not fatal.
    webview.addEventListener("did-fail-load", onReady);
  });
}

function escapeForJs(value: string): string {
  return JSON.stringify(value);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function buildPrintHtml(payload: PrintPayload): string {
  return (
    `<style>${payload.css}</style>` +
    `<div class="${PRINT_ROOT_CLASS}">` +
    `<div class="${PRINT_DOC_CLASS}">${payload.html}</div>` +
    `</div>`
  );
}

const INJECT_SCRIPT = (html: string, title: string): string => `
(() => {
  document.body.innerHTML = ${escapeForJs(html)};
  document.body.className = "theme-light";
  document.title = ${escapeForJs(title)};
  return true;
})()`;

const VERIFY_SCRIPT = `
(() => {
  const root = document.querySelector("body > .bp-print-root");
  if (!root) return { ok: false, reason: "missing-root" };
  const box = root.getBoundingClientRect();
  const text = (root.textContent || "").trim();
  const media = root.querySelector("img, svg, canvas, video");
  return {
    ok: box.height > 0 && (text.length > 0 || media !== null),
    height: box.height,
    text: text.length,
  };
})()`;

/**
 * How many images in the print document are broken or still loading. Reported
 * back to the modal so a missing image is a warning instead of a silent loss.
 */
const IMAGE_CHECK_SCRIPT = `
(() => {
  const images = Array.from(document.images || []);
  let failed = 0;
  let pending = 0;
  for (const img of images) {
    if (!img.complete) pending += 1;
    else if (img.naturalWidth === 0) failed += 1;
  }
  return { total: images.length, failed, pending };
})()`;

/**
 * Give fonts and images a chance to settle.
 *
 * IMPORTANT: this must not rely on `requestAnimationFrame`. The print webview
 * lives off-screen, and Chromium stops delivering animation frames to pages
 * that are not being rendered — a rAF based wait never resolves there and used
 * to abort every export with "打印视图渲染超时". Timers and `decode()` still
 * work, and `printToPDF` re-lays out the document anyway.
 */
const SETTLE_SCRIPT = `
(async () => {
  try { await document.fonts.ready; } catch (error) { /* ignore */ }
  const images = Array.from(document.images || []);
  await Promise.all(images.map((img) =>
    img.decode ? img.decode().catch(() => {}) : Promise.resolve()
  ));
  // Force a synchronous layout pass, then let timers/microtasks flush.
  document.body.getBoundingClientRect();
  await new Promise((resolve) => setTimeout(resolve, 60));
  return true;
})()`;

interface VerifyResult {
  ok: boolean;
  reason?: string;
  height?: number;
  text?: number;
}

interface ImageCheckResult {
  total: number;
  failed: number;
  pending: number;
}

/** PDF bytes plus a small diagnostic about images in the printed document. */
export interface PrintResult {
  pdf: Uint8Array;
  totalImages: number;
  /** Broken or still-pending images; the PDF may be missing them. */
  unloadedImages: number;
}

export function buildPrintOptions(payload: PrintPayload): PrintToPDFOptions {
  const s = payload.settings;
  const page = getPageMm(s);
  const m = getMarginsMm(s);
  const toInch = (mm: number) => mm / 25.4;

  const header =
    s.showHeader && m.top > 0
      ? `<div style="width:100%;padding:0 8mm;font-family:-apple-system,'Segoe UI','PingFang SC',sans-serif;font-size:9px;color:#9aa0a6;display:flex;justify-content:space-between;">
           <span class="title"></span><span class="date"></span>
         </div>`
      : "<span></span>";

  const footer =
    s.showFooter && m.bottom > 0
      ? `<div style="width:100%;padding:0 8mm;font-family:-apple-system,'Segoe UI','PingFang SC',sans-serif;font-size:9px;color:#9aa0a6;text-align:right;">
           <span class="pageNumber"></span> / <span class="totalPages"></span>
         </div>`
      : "<span></span>";

  return {
    scale: s.scale,
    landscape: false,
    printBackground: true,
    pageSize: { width: toInch(page.w), height: toInch(page.h) },
    margins: {
      marginType: "custom",
      top: toInch(m.top),
      bottom: toInch(m.bottom),
      left: toInch(m.left),
      right: toInch(m.right),
    },
    displayHeaderFooter: Boolean(header !== "<span></span>" || footer !== "<span></span>"),
    headerTemplate: header,
    footerTemplate: footer,
    preferCSSPageSize: false,
    generateTaggedPDF: true,
  };
}

export async function printDocument(payload: PrintPayload): Promise<PrintResult> {
  const webview = createWebview();
  try {
    // Attach the load listeners before starting navigation, so we cannot miss it.
    const loaded = waitForLoad(webview);
    webview.setAttribute("src", "app://obsidian.md/help.html");
    await loaded;

    if (typeof webview.printToPDF !== "function") {
      throw new Error(
        L(
          "This Electron environment does not support webview.printToPDF",
          "当前 Electron 环境不支持 webview.printToPDF",
        ),
      );
    }

    const html = buildPrintHtml(payload);

    // Injecting into a page Obsidian may still be navigating away from can
    // silently lose the content, which used to produce a one-page blank PDF.
    // Verify the document after every attempt and re-inject once if needed.
    let verified = false;
    for (let attempt = 0; attempt < 2 && !verified; attempt += 1) {
      await withTimeout(
        webview.executeJavaScript(INJECT_SCRIPT(html, payload.title), true),
        10000,
        L("Print view write timed out", "打印视图写入超时"),
      );

      // Fonts/images are a best effort: never fail the export because a remote
      // resource (or a hidden page's timer) is slow.
      try {
        await withTimeout(
          webview.executeJavaScript(SETTLE_SCRIPT, true),
          8000,
          L("Print view resource loading timed out", "打印视图资源加载超时"),
        );
      } catch (error) {
        console.warn("Elegant PDF Export: 打印视图等待资源超时，继续导出", error);
      }

      const result = (await withTimeout(
        webview.executeJavaScript(VERIFY_SCRIPT, true),
        5000,
        L("Print view verification timed out", "打印视图校验超时"),
      )) as VerifyResult;

      verified = Boolean(result && result.ok);
      if (!verified) await sleep(200);
    }

    if (!verified) {
      throw new Error(
        L(
          "Print view content is empty (the Obsidian theme or print styles may be hiding the body); export cancelled",
          "打印视图内容为空（可能是 Obsidian 主题或打印样式隐藏了正文），已取消导出",
        ),
      );
    }

    // The host page (help.html) may still settle after the first check; make
    // sure the document we are about to print is the one we injected.
    await sleep(150);
    const finalCheck = (await withTimeout(
      webview.executeJavaScript(VERIFY_SCRIPT, true),
      5000,
      L("Print view verification timed out", "打印视图校验超时"),
    )) as VerifyResult;
    if (!finalCheck || !finalCheck.ok) {
      throw new Error(
        L(
          "Print view content was overwritten during rendering; export cancelled",
          "打印视图内容在渲染过程中被覆盖，已取消导出",
        ),
      );
    }

    let imageCheck: ImageCheckResult = { total: 0, failed: 0, pending: 0 };
    try {
      imageCheck = (await withTimeout(
        webview.executeJavaScript(IMAGE_CHECK_SCRIPT, true),
        5000,
        L("Print view image check timed out", "打印视图图片检查超时"),
      )) as ImageCheckResult;
    } catch (error) {
      console.warn("Elegant PDF Export: 无法检查打印视图中的图片", error);
    }

    const pdf = await webview.printToPDF(buildPrintOptions(payload));
    return {
      pdf,
      totalImages: imageCheck.total,
      unloadedImages: imageCheck.failed + imageCheck.pending,
    };
  } finally {
    try {
      webview.remove();
    } catch {
      /* ignore */
    }
  }
}
