/**
 * Pure view-zoom and scroll-anchor math for the export preview.
 *
 * Deliberately DOM-free so the modal can use it directly and the behaviour can
 * be unit-tested under Node.
 */

export const VIEW_ZOOM_MIN = 0.35;
export const VIEW_ZOOM_MAX = 2;
export const VIEW_ZOOM_STEP = 0.1;

export interface PageSpan {
  top: number;
  height: number;
}

export interface ScrollAnchor {
  pageIndex: number;
  fraction: number;
}

/**
 * A scroll position within this many pixels of the next page's top counts as
 * that page's start. Without it, a scroll position that lands exactly on a
 * page boundary (e.g. 100 with pages starting at 0 and 100) would resolve to
 * the previous page.
 */
const SCROLL_EPS = 1;

/** Non-finite zoom levels fall back to 100%. */
export function clampViewZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(VIEW_ZOOM_MAX, Math.max(VIEW_ZOOM_MIN, value));
}

/**
 * Zoom that makes the page fit the available width. Never upscales above 100%.
 * Invalid or non-positive inputs return 100%.
 */
export function computeFitZoom(availableWidth: number, pageWidth: number): number {
  if (
    !Number.isFinite(availableWidth) ||
    !Number.isFinite(pageWidth) ||
    availableWidth <= 0 ||
    pageWidth <= 0
  ) {
    return 1;
  }
  return clampViewZoom(Math.min(1, availableWidth / pageWidth));
}

/** Step one zoom level in `direction`, rounded to two decimals and clamped. */
export function nextViewZoom(current: number, direction: 1 | -1): number {
  const base = Number.isFinite(current) ? current : 1;
  const delta = direction < 0 ? -VIEW_ZOOM_STEP : VIEW_ZOOM_STEP;
  const next = Math.round((base + delta) * 100) / 100;
  return clampViewZoom(next);
}

/**
 * Index of the page containing `scrollTop`. `SCROLL_EPS` makes a position
 * exactly at a page boundary pick the following page. Empty sets yield 0,
 * positions beyond the last page yield the last page, and negative or
 * non-finite positions yield 0.
 */
export function pageIndexAt(scrollTop: number, pages: PageSpan[]): number {
  if (!Array.isArray(pages) || pages.length === 0) return 0;
  if (!Number.isFinite(scrollTop) || scrollTop < 0) return 0;

  for (let index = pages.length - 1; index >= 0; index -= 1) {
    if (scrollTop + SCROLL_EPS >= pages[index].top) return index;
  }
  return 0;
}

/**
 * Remember where the reader is so the same position can be restored after the
 * page layout changes (zoom). `fraction` is the position within the page,
 * clamped to [0, 1]. Invalid spans or positions yield `{ pageIndex: 0, fraction: 0 }`.
 */
export function captureScrollAnchor(scrollTop: number, pages: PageSpan[]): ScrollAnchor {
  const invalid: ScrollAnchor = { pageIndex: 0, fraction: 0 };
  if (!Array.isArray(pages) || pages.length === 0) return invalid;
  if (!Number.isFinite(scrollTop)) return invalid;

  const pageIndex = pageIndexAt(scrollTop, pages);
  const page = pages[pageIndex];
  if (!page || !Number.isFinite(page.top) || !Number.isFinite(page.height) || page.height <= 0) {
    return invalid;
  }

  const fraction = (scrollTop - page.top) / page.height;
  if (!Number.isFinite(fraction)) return invalid;
  return { pageIndex, fraction: Math.min(1, Math.max(0, fraction)) };
}

/**
 * Scroll position that restores a previously captured anchor. The page index
 * and fraction are clamped to the valid range; an empty page set yields 0.
 */
export function anchorScrollTop(anchor: ScrollAnchor, pages: PageSpan[]): number {
  if (!Array.isArray(pages) || pages.length === 0) return 0;

  const rawIndex = Number.isFinite(anchor.pageIndex) ? Math.trunc(anchor.pageIndex) : 0;
  const pageIndex = Math.min(pages.length - 1, Math.max(0, rawIndex));
  const page = pages[pageIndex];
  if (!page || !Number.isFinite(page.top) || !Number.isFinite(page.height)) return 0;

  const rawFraction = Number.isFinite(anchor.fraction) ? anchor.fraction : 0;
  const fraction = Math.min(1, Math.max(0, rawFraction));
  return page.top + fraction * page.height;
}
