import { App, Modal, Notice, TFile, type FrontMatterCache } from "obsidian";
import type ElegantPdfExportPlugin from "./main";
import { L } from "./i18n";
import {
  clampScale,
  DEFAULT_SETTINGS,
  getLayoutMetrics,
  getMarginsMm,
  getMediaMaxHeightPx,
  type LayoutMetrics,
  type MarginPreset,
  type MermaidFitMode,
  type Orientation,
  type PageSizeKey,
  type PdfExportSettings,
  type StylePresetKey,
  validateSettings,
} from "./settings";
import { PRESET_KEYS, PRESET_LABELS, PRESET_LABELS_ZH, buildPrintCss } from "./presets";
import { renderMarkdown } from "./renderer";
import { fitMermaid } from "./scaler";
import { printDocument, type PrintResult } from "./print";
import { finalizePdf, type HeadingNode } from "./postprocess";
import {
  DOC_CLASS,
  PaginationCancelledError,
  paginateDocumentAsync,
  waitForImages,
  type PageGeometry,
  type PaginationResult,
} from "./paginate";
import { countBrokenImages, inlineImages, type InlineImagesResult } from "./assets";
import { inspectPdf, type PdfInspection } from "./inspect";
import { sanitizeForPrint } from "./sanitize";
import {
  anchorScrollTop,
  captureScrollAnchor,
  clampViewZoom,
  computeFitZoom,
  nextViewZoom,
  pageIndexAt,
  type PageSpan,
  type ScrollAnchor,
} from "./preview-view";

function pageOptions(): Array<[PageSizeKey, string]> {
  return [
    ["A4", "A4 (210 × 297 mm)"],
    ["A5", "A5 (148 × 210 mm)"],
    ["B5", "B5 (176 × 250 mm)"],
    ["16K", L("16K (185 × 260 mm)", "16 开 (185 × 260 mm)")],
    ["32K", L("32K (130 × 184 mm)", "32 开 (130 × 184 mm)")],
    ["Letter", "Letter (8.5 × 11 in)"],
    ["Legal", "Legal (8.5 × 14 in)"],
    ["Custom", L("Custom", "自定义")],
  ];
}

function orientationOptions(): Array<[Orientation, string]> {
  return [
    ["portrait", L("Portrait", "纵向")],
    ["landscape", L("Landscape", "横向")],
  ];
}

function marginOptions(): Array<[MarginPreset, string]> {
  return [
    ["default", L("Default (16 mm)", "默认 (16 mm)")],
    ["narrow", L("Narrow (8 mm)", "窄 (8 mm)")],
    ["none", L("None (0)", "无 (0)")],
    ["custom", L("Custom", "自定义")],
  ];
}

function fitOptions(): Array<[MermaidFitMode, string]> {
  return [
    ["fit-width", L("Fit width (shrink to fit, never upscale)", "适应宽度（缩到不溢出，不放大）")],
    ["upscale", L("Upscale to full width (remove whitespace)", "放大到满宽（消除小图留白）")],
    ["percent", L("Fixed percentage", "固定百分比")],
    ["original", L("Original size", "保持原尺寸")],
  ];
}

/** Page counter suffix, e.g. "/ 3 pages" or "/ 3 页". */
function pageTotal(n: number): string {
  return L(`/ ${n} ${n === 1 ? "page" : "pages"}`, `/ ${n} 页`);
}

type ModalState = "rendering" | "applying" | "ready" | "exporting" | "error";

interface ApplyJob {
  cancelled: boolean;
}

interface NumberOptions {
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  clamp?: boolean;
}

export class ExportModal extends Modal {
  private readonly plugin: ElegantPdfExportPlugin;
  private readonly file: TFile;
  private readonly settings: PdfExportSettings;

  private html = "";
  private css = "";
  private headings: HeadingNode[] = [];
  private title = "";
  private frontMatter: FrontMatterCache = {};
  private generatedTitle = false;
  private rendered = false;

  private styleEl: HTMLStyleElement | null = null;
  private previewEl!: HTMLElement;
  private pagesEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private stageDoc!: HTMLElement;
  private loadingEl: HTMLElement | null = null;
  private statusEl!: HTMLElement;
  private validationEl!: HTMLElement;

  private scaleReadout!: HTMLElement;
  private viewZoomReadout!: HTMLElement;
  private fitBtn!: HTMLButtonElement;
  private actualBtn!: HTMLButtonElement;
  private zoomOutBtn!: HTMLButtonElement;
  private zoomInBtn!: HTMLButtonElement;
  private prevBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private pageInput!: HTMLInputElement;
  private pageTotalEl!: HTMLElement;
  private exportBtn!: HTMLButtonElement;
  private closeBtn!: HTMLButtonElement;
  private resetBtn!: HTMLButtonElement;

  private customPageEl!: HTMLElement;
  private marginCustomEl!: HTMLElement;
  private percentRowEl!: HTMLElement;
  private headerInput!: HTMLInputElement;
  private footerInput!: HTMLInputElement;
  private titleInput!: HTMLInputElement;
  private headerHint!: HTMLElement;
  private footerHint!: HTMLElement;
  private titleHint!: HTMLElement;

  private configControls: Array<HTMLInputElement | HTMLSelectElement> = [];
  private syncFns: Array<(s: PdfExportSettings) => void> = [];
  private controlSeq = 0;

  private frame = 0;
  private applyToken = 0;
  private applyPromise: Promise<void> = Promise.resolve();
  private applyJob: ApplyJob | null = null;
  private saveTimer = 0;

  private state: ModalState = "rendering";
  private validationError = false;
  private isClosed = false;
  private pageIndex = 0;

  /** Page count of the last successful preview pagination (1 in fallback mode). */
  private previewPages = 0;
  /** Continuous document handed to the print webview, kept for diagnostics. */
  private lastPrintHtml = "";
  /** Settings snapshot that produced the current preview, for the same reason. */
  private lastExportSettings: PdfExportSettings | null = null;
  private lastPreviewWarnings: string[] = [];
  private lastBookmarkTargets = 0;

  private metrics: LayoutMetrics;
  private stageReady = false;
  private stageImagesReady = false;
  private viewZoom = 1;
  private viewFitMode = true;
  private scrollRaf = 0;
  private resizeRaf = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(app: App, plugin: ElegantPdfExportPlugin, file: TFile) {
    super(app);
    this.plugin = plugin;
    this.file = file;
    this.settings = { ...plugin.settings };
    this.metrics = getLayoutMetrics(this.settings);
  }

  async onOpen(): Promise<void> {
    this.modalEl.addClass("bp-modal");
    this.modalEl.style.width = "min(1200px, 96vw)";
    this.titleEl.setText(L("Export PDF", "导出 PDF"));

    this.styleEl = document.createElement("style");
    this.styleEl.className = "bp-print-style";
    document.head.appendChild(this.styleEl);

    this.buildUi();

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.scheduleResize());
      this.resizeObserver.observe(this.previewEl);
    }

    await this.renderPreview();
  }

  close(): void {
    if (this.state === "exporting") {
      new Notice(L("Exporting PDF, please wait…", "正在导出 PDF，请稍候…"), 3000);
      return;
    }
    super.close();
  }

  onClose(): void {
    this.isClosed = true;
    if (this.frame) {
      window.clearTimeout(this.frame);
      this.frame = 0;
    }
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
      void this.persistSettings();
    }
    if (this.applyJob) this.applyJob.cancelled = true;
    if (this.scrollRaf) {
      window.cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = 0;
    }
    if (this.resizeRaf) {
      window.cancelAnimationFrame(this.resizeRaf);
      this.resizeRaf = 0;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.styleEl) {
      this.styleEl.remove();
      this.styleEl = null;
    }
    this.stageEl.remove();
    this.modalEl.removeClass("bp-modal");
    this.contentEl.empty();
  }

  // ---------------------------------------------------------------- UI

  private buildUi(): void {
    const layout = this.contentEl.createDiv({ cls: "bp-layout" });
    const config = layout.createDiv({ cls: "bp-config" });

    // Page
    const page = this.group(config, L("Page", "页面"));
    const sizeSelect = this.addSelect(page, L("Size", "尺寸"), pageOptions(), this.settings.pageSize, (value) => {
      this.settings.pageSize = value as PageSizeKey;
      this.onSettingChanged();
    });
    this.syncFns.push((s) => {
      sizeSelect.value = s.pageSize;
    });

    this.customPageEl = page.createDiv({ cls: "bp-margin-custom" });
    const widthInput = this.addNumber(
      this.customPageEl,
      L("Width", "宽"),
      this.settings.customWidthMm,
      (v) => {
        this.settings.customWidthMm = v;
        this.onSettingChanged();
      },
      { min: 10, max: 2000, step: 1, unit: "mm", clamp: false },
    );
    const heightInput = this.addNumber(
      this.customPageEl,
      L("Height", "高"),
      this.settings.customHeightMm,
      (v) => {
        this.settings.customHeightMm = v;
        this.onSettingChanged();
      },
      { min: 10, max: 2000, step: 1, unit: "mm", clamp: false },
    );
    this.syncFns.push((s) => {
      widthInput.value = String(s.customWidthMm);
      heightInput.value = String(s.customHeightMm);
    });

    const orientationSelect = this.addSelect(
      page,
      L("Orientation", "方向"),
      orientationOptions(),
      this.settings.orientation,
      (value) => {
        this.settings.orientation = value as Orientation;
        this.onSettingChanged();
      },
    );
    this.syncFns.push((s) => {
      orientationSelect.value = s.orientation;
    });

    const marginSelect = this.addSelect(page, L("Margins", "边距"), marginOptions(), this.settings.marginPreset, (value) => {
      this.settings.marginPreset = value as MarginPreset;
      this.onSettingChanged();
    });
    this.syncFns.push((s) => {
      marginSelect.value = s.marginPreset;
    });

    this.marginCustomEl = page.createDiv({ cls: "bp-margin-custom" });
    const marginInputs: Array<{
      key: "marginTopMm" | "marginBottomMm" | "marginLeftMm" | "marginRightMm";
      label: string;
    }> = [
      { key: "marginTopMm", label: L("Top", "上") },
      { key: "marginBottomMm", label: L("Bottom", "下") },
      { key: "marginLeftMm", label: L("Left", "左") },
      { key: "marginRightMm", label: L("Right", "右") },
    ];
    for (const item of marginInputs) {
      const input = this.addNumber(
        this.marginCustomEl,
        item.label,
        this.settings[item.key],
        (v) => {
          this.settings[item.key] = v;
          this.onSettingChanged();
        },
        { min: 0, max: 2000, step: 0.5, unit: "mm" },
      );
      this.syncFns.push((s) => {
        input.value = String(s[item.key]);
      });
    }

    // Scale
    const scale = this.group(config, L("Scale", "缩放"));
    const card = scale.createDiv({ cls: "bp-zoom-card" });

    const head = card.createDiv({ cls: "bp-zoom-head" });
    head.createEl("span", { text: L("Global page scale", "全局页面缩放") });
    this.scaleReadout = head.createEl("b", { text: `${Math.round(this.settings.scale * 100)}%` });

    const slider = card.createEl("input", { cls: "bp-slider" });
    slider.type = "range";
    slider.min = "50";
    slider.max = "150";
    slider.step = "1";
    slider.value = String(Math.round(this.settings.scale * 100));
    this.configControls.push(slider);
    this.syncFns.push((s) => {
      slider.value = String(Math.round(s.scale * 100));
      this.scaleReadout.textContent = `${Math.round(s.scale * 100)}%`;
    });
    slider.addEventListener("input", () => {
      const value = clampScale(Number(slider.value) / 100);
      this.settings.scale = value;
      this.scaleReadout.textContent = `${Math.round(value * 100)}%`;
      this.onSettingChanged(true, 180);
    });
    slider.addEventListener("change", () => {
      const value = clampScale(Number(slider.value) / 100);
      this.settings.scale = value;
      this.scaleReadout.textContent = `${Math.round(value * 100)}%`;
      this.onSettingChanged(true, 0);
    });
    slider.setAttribute("aria-label", L("Global page scale percentage", "全局页面缩放百分比"));

    card.createEl("div", {
      cls: "bp-hint",
      text: L(
        "Equivalent print scale: larger text means fewer items per page; smaller is more compact and saves paper.",
        "等效打印缩放：调大内容变大、每页更少；调小内容变小、更省纸。",
      ),
    });

    const fitRow = card.createDiv({ cls: "bp-stack" });
    fitRow.createEl("div", { cls: "bp-sub", text: L("Mermaid diagram fit", "Mermaid 图表适配") });
    const fitSelect = this.addSelect(fitRow, "", fitOptions(), this.settings.mermaidFit, (value) => {
      this.settings.mermaidFit = value as MermaidFitMode;
      this.onSettingChanged();
    });
    fitSelect.addClass("bp-full");
    fitSelect.setAttribute("aria-label", L("Mermaid diagram fit", "Mermaid 图表适配"));
    this.syncFns.push((s) => {
      fitSelect.value = s.mermaidFit;
    });

    this.percentRowEl = fitRow.createDiv({ cls: "bp-row" });
    const pctInput = this.addNumber(
      this.percentRowEl,
      L("Percent", "百分比"),
      this.settings.mermaidPercent,
      (v) => {
        this.settings.mermaidPercent = v;
        this.onSettingChanged();
      },
      { min: 20, max: 200, step: 1, unit: "%" },
    );
    this.syncFns.push((s) => {
      pctInput.value = String(s.mermaidPercent);
    });

    card.createEl("div", {
      cls: "bp-hint",
      text: L(
        "Each diagram is measured before printing and scaled as vectors, so it stays crisp.",
        "打印前逐个测量图表，矢量缩放，不会模糊。",
      ),
    });

    // Style
    const style = this.group(config, L("Style", "样式"));
    const presetSelect = this.addSelect(
      style,
      L("Preset", "预设"),
      PRESET_KEYS.map((key) => [key, L(PRESET_LABELS[key], PRESET_LABELS_ZH[key])] as [string, string]),
      this.settings.preset,
      (value) => {
        this.settings.preset = value as StylePresetKey;
        this.onSettingChanged();
      },
    );
    this.syncFns.push((s) => {
      presetSelect.value = s.preset;
    });

    // Header / footer
    const chrome = this.group(config, L("Header & footer", "页眉页脚"));
    this.headerInput = this.addCheckbox(chrome, L("Header (title & date)", "页眉（标题与日期）"), this.settings.showHeader, (v) => {
      this.settings.showHeader = v;
      this.onSettingChanged();
    });
    this.syncFns.push((s) => {
      this.headerInput.checked = s.showHeader;
    });
    this.headerHint = chrome.createDiv({
      cls: "bp-hint",
      text: L("Hidden when the top margin is 0", "上边距为 0 时不显示页眉"),
    });

    this.footerInput = this.addCheckbox(chrome, L("Footer (page / total)", "页脚（页码 / 总页数）"), this.settings.showFooter, (v) => {
      this.settings.showFooter = v;
      this.onSettingChanged();
    });
    this.syncFns.push((s) => {
      this.footerInput.checked = s.showFooter;
    });
    this.footerHint = chrome.createDiv({
      cls: "bp-hint",
      text: L("Hidden when the bottom margin is 0", "下边距为 0 时不显示页脚"),
    });

    // Structure / output
    const structure = this.group(config, L("Structure", "结构"));
    this.titleInput = this.addCheckbox(structure, L("Show title", "显示标题"), this.settings.showTitle, (v) => {
      this.settings.showTitle = v;
      this.onSettingChanged();
    });
    this.syncFns.push((s) => {
      this.titleInput.checked = s.showTitle;
    });
    this.titleHint = structure.createDiv({
      cls: "bp-hint",
      text: L("The note already has a title; no title generated", "笔记自带标题，无需生成"),
    });

    const bookmarksInput = this.addCheckbox(structure, L("Outline bookmarks", "大纲书签"), this.settings.bookmarks, (v) => {
      this.settings.bookmarks = v;
      this.onSettingChanged(false);
    });
    this.syncFns.push((s) => {
      bookmarksInput.checked = s.bookmarks;
    });

    const metadataInput = this.addCheckbox(structure, L("Write metadata", "写入元数据"), this.settings.metadata, (v) => {
      this.settings.metadata = v;
      this.onSettingChanged(false);
    });
    this.syncFns.push((s) => {
      metadataInput.checked = s.metadata;
    });

    const openAfterInput = this.addCheckbox(structure, L("Open PDF after export", "导出后打开 PDF"), this.settings.openAfterExport, (v) => {
      this.settings.openAfterExport = v;
      this.onSettingChanged(false);
    });
    this.syncFns.push((s) => {
      openAfterInput.checked = s.openAfterExport;
    });

    this.validationEl = config.createDiv({ cls: "bp-validation" });

    const resetRow = config.createDiv({ cls: "bp-row" });
    this.resetBtn = resetRow.createEl("button", { cls: "bp-btn-reset", text: L("Reset to defaults", "恢复默认") });
    this.resetBtn.type = "button";
    this.resetBtn.addEventListener("click", () => this.resetToDefaults());

    // Preview
    const previewWrap = layout.createDiv({ cls: "bp-preview-wrap" });

    const toolbar = previewWrap.createDiv({ cls: "bp-toolbar" });
    const zoomGroup = toolbar.createDiv({ cls: "bp-toolbar-group" });
    this.fitBtn = zoomGroup.createEl("button", { cls: "bp-toolbar-btn is-active", text: L("Fit width", "适应宽度") });
    this.fitBtn.type = "button";
    this.fitBtn.title = L("Fit preview width", "适应预览区宽度");
    this.actualBtn = zoomGroup.createEl("button", { cls: "bp-toolbar-btn", text: "100%" });
    this.actualBtn.type = "button";
    this.actualBtn.title = L("Actual size", "实际大小");
    this.zoomOutBtn = zoomGroup.createEl("button", { cls: "bp-toolbar-btn", text: "−" });
    this.zoomOutBtn.type = "button";
    this.zoomOutBtn.setAttribute("aria-label", L("Zoom out preview", "缩小预览"));
    this.zoomOutBtn.title = L("Zoom out", "缩小");
    this.viewZoomReadout = zoomGroup.createEl("span", { cls: "bp-toolbar-label", text: "100%" });
    this.zoomInBtn = zoomGroup.createEl("button", { cls: "bp-toolbar-btn", text: "+" });
    this.zoomInBtn.type = "button";
    this.zoomInBtn.setAttribute("aria-label", L("Zoom in preview", "放大预览"));
    this.zoomInBtn.title = L("Zoom in", "放大");

    toolbar.createDiv({ cls: "bp-toolbar-spacer" });
    const navGroup = toolbar.createDiv({ cls: "bp-toolbar-group" });
    this.prevBtn = navGroup.createEl("button", { cls: "bp-toolbar-btn", text: L("Previous", "上一页") });
    this.prevBtn.type = "button";
    this.pageInput = navGroup.createEl("input", { cls: "bp-page-input" });
    this.pageInput.type = "number";
    this.pageInput.min = "1";
    this.pageInput.value = "1";
    this.pageInput.setAttribute("aria-label", L("Jump to page", "跳转到页码"));
    this.pageTotalEl = navGroup.createEl("span", { cls: "bp-toolbar-label", text: pageTotal(0) });
    this.nextBtn = navGroup.createEl("button", { cls: "bp-toolbar-btn", text: L("Next", "下一页") });
    this.nextBtn.type = "button";

    this.fitBtn.addEventListener("click", () => this.changeViewZoom(1, true));
    this.actualBtn.addEventListener("click", () => this.changeViewZoom(1, false));
    this.zoomOutBtn.addEventListener("click", () => {
      this.changeViewZoom(nextViewZoom(this.viewZoom, -1), false);
    });
    this.zoomInBtn.addEventListener("click", () => {
      this.changeViewZoom(nextViewZoom(this.viewZoom, 1), false);
    });
    this.prevBtn.addEventListener("click", () => this.goToPage(this.pageIndex - 1));
    this.nextBtn.addEventListener("click", () => this.goToPage(this.pageIndex + 1));
    this.pageInput.addEventListener("change", () => {
      const page = Number.parseInt(this.pageInput.value, 10);
      if (Number.isFinite(page)) this.goToPage(page - 1);
      else this.updatePageIndicator();
    });

    this.previewEl = previewWrap.createDiv({ cls: "bp-preview" });
    this.previewEl.tabIndex = 0;
    this.previewEl.setAttribute("aria-label", L("PDF preview", "PDF 预览"));
    this.pagesEl = this.previewEl.createDiv({ cls: "bp-pages" });
    this.loadingEl = this.previewEl.createDiv({ cls: "bp-loading", text: L("Rendering preview…", "正在渲染预览…") });
    this.statusEl = previewWrap.createDiv({ cls: "bp-status" });
    this.statusEl.setAttribute("aria-live", "polite");

    // Hidden stage: the document is laid out here once (unscaled, at the width
    // of a page's content column) and measured before it is split into pages.
    this.stageEl = this.contentEl.createDiv({ cls: "bp-stage" });
    this.stageDoc = this.stageEl.createDiv({ cls: DOC_CLASS });

    // Footer
    const footer = this.contentEl.createDiv({ cls: "bp-footer" });
    this.closeBtn = footer.createEl("button", { text: L("Close", "关闭"), cls: "mod-cancel" });
    this.closeBtn.type = "button";
    this.closeBtn.addEventListener("click", () => this.close());
    this.exportBtn = footer.createEl("button", { text: L("Export PDF", "导出 PDF"), cls: "mod-cta" });
    this.exportBtn.type = "button";
    this.exportBtn.addEventListener("click", () => void this.doExport());

    this.previewEl.addEventListener("scroll", () => this.onPreviewScroll(), { passive: true });
    this.previewEl.addEventListener("keydown", (event) => this.onPreviewKeyDown(event));

    this.syncControls();
    this.refreshConditional();
    this.updateValidation();
    this.refreshZoomUi();
    this.setState("rendering");
  }

  private group(parent: HTMLElement, title: string): HTMLElement {
    const group = parent.createDiv({ cls: "bp-group" });
    group.createEl("div", { cls: "bp-group-title", text: title });
    return group;
  }

  private addSelect(
    parent: HTMLElement,
    label: string,
    options: Array<[string, string]>,
    value: string,
    onChange: (value: string) => void,
  ): HTMLSelectElement {
    const row = parent.createDiv({ cls: "bp-row" });
    const select = row.createEl("select");
    select.id = `bp-ctl-${++this.controlSeq}`;
    if (label) {
      const labelEl = row.createEl("label", { text: label });
      labelEl.setAttribute("for", select.id);
    }
    options.forEach(([val, text]) => {
      const option = select.createEl("option", { text, value: val });
      if (val === value) option.selected = true;
    });
    select.addEventListener("change", () => onChange(select.value));
    this.configControls.push(select);
    return select;
  }

  private addNumber(
    parent: HTMLElement,
    label: string,
    value: number,
    onChange: (v: number) => void,
    options: NumberOptions = {},
  ): HTMLInputElement {
    const row = parent.createDiv({ cls: "bp-row" });
    const input = row.createEl("input", { type: "number" });
    input.id = `bp-ctl-${++this.controlSeq}`;
    const labelEl = row.createEl("label", { text: label });
    labelEl.setAttribute("for", input.id);
    if (options.min !== undefined) input.min = String(options.min);
    if (options.max !== undefined) input.max = String(options.max);
    if (options.step !== undefined) input.step = String(options.step);
    input.value = String(value);
    if (options.unit) row.createEl("span", { text: options.unit, cls: "bp-unit" });

    input.addEventListener("change", () => {
      let parsed = Number(input.value);
      if (!Number.isFinite(parsed)) parsed = options.min ?? 0;
      if (options.clamp !== false) {
        const min = options.min ?? -Infinity;
        const max = options.max ?? Infinity;
        parsed = Math.min(max, Math.max(min, parsed));
      }
      input.value = String(parsed);
      onChange(parsed);
    });
    this.configControls.push(input);
    return input;
  }

  private addCheckbox(
    parent: HTMLElement,
    label: string,
    checked: boolean,
    onChange: (v: boolean) => void,
  ): HTMLInputElement {
    const row = parent.createEl("label", { cls: "bp-check" });
    const input = row.createEl("input", { type: "checkbox" });
    input.checked = checked;
    input.addEventListener("change", () => onChange(input.checked));
    row.createEl("span", { text: label });
    this.configControls.push(input);
    return input;
  }

  private refreshConditional(): void {
    this.customPageEl.toggleClass("is-hidden", this.settings.pageSize !== "Custom");
    this.marginCustomEl.toggleClass("is-hidden", this.settings.marginPreset !== "custom");
    this.percentRowEl.toggleClass("is-hidden", this.settings.mermaidFit !== "percent");
  }

  private syncControls(): void {
    this.syncFns.forEach((fn) => fn(this.settings));
  }

  private resetToDefaults(): void {
    if (this.state === "exporting") return;
    Object.assign(this.settings, { ...DEFAULT_SETTINGS });
    this.syncControls();
    this.onSettingChanged(true, 0);
  }

  // ------------------------------------------------------ state / settings

  private onSettingChanged(apply = true, debounce = 160): void {
    if (this.isClosed || this.state === "exporting") return;
    this.scheduleSaveSettings();
    this.updateValidation();
    this.refreshConditional();
    if (apply && this.html) {
      if (this.validationError) {
        // keep the last valid preview readable instead of re-paginating with a
        // zero/negative content box (which used to render one glyph per line)
        if (this.frame) {
          window.clearTimeout(this.frame);
          this.frame = 0;
        }
        if (this.applyJob) this.applyJob.cancelled = true;
        const firstError = validateSettings(this.settings).find((issue) => issue.level === "error");
        const firstErrorText = firstError?.message ?? L("Check the settings", "请检查设置");
        this.statusEl.textContent = L(
          `Invalid settings — keeping the last valid preview: ${firstErrorText}`,
          `设置无效，预览保持上次有效结果：${firstErrorText}`,
        );
        this.setState("ready");
        return;
      }
      // Cancel the in-flight pagination immediately so it cannot finish with
      // stale settings during the debounce window and re-enable the export
      // button for the wrong layout.
      if (this.applyJob) this.applyJob.cancelled = true;
      this.setState("applying");
      this.scheduleApply(debounce);
    } else {
      this.refreshControlStates();
    }
  }

  private scheduleSaveSettings(): void {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      void this.persistSettings();
    }, 250);
  }

  private async persistSettings(): Promise<void> {
    try {
      this.plugin.settings = { ...this.settings };
      await this.plugin.saveSettings();
    } catch (error) {
      console.error("Elegant PDF Export: 保存设置失败", error);
      if (!this.isClosed) {
        const detail = (error as Error)?.message ?? error;
        new Notice(L(`Could not save settings: ${detail}`, `保存设置失败：${detail}`), 6000);
      }
    }
  }

  private setState(next: ModalState): void {
    this.state = next;
    this.refreshActionState();
  }

  private refreshActionState(): void {
    if (!this.exportBtn) return;
    const busy = this.state === "rendering" || this.state === "applying" || this.state === "exporting";
    const blocked = this.validationError || !this.html || !this.rendered || this.state === "error";
    this.exportBtn.disabled = busy || blocked;
    this.exportBtn.textContent =
      this.state === "exporting"
        ? L("Exporting…", "导出中…")
        : this.state === "applying"
          ? L("Formatting…", "正在排版…")
          : this.state === "rendering"
            ? L("Preparing…", "正在准备…")
            : L("Export PDF", "导出 PDF");
    this.exportBtn.title = this.exportBtn.disabled
      ? this.validationError
        ? L("Fix the settings errors first", "请先修正设置中的错误")
        : this.state === "error"
          ? L("Rendering failed; export unavailable", "渲染失败，无法导出")
          : busy
            ? L("Working, please wait", "正在处理，请稍候")
            : ""
      : "";

    const navEnabled = this.state === "ready" && this.previewPages > 0;
    for (const control of [this.fitBtn, this.actualBtn, this.zoomOutBtn, this.zoomInBtn]) {
      if (control) control.disabled = !navEnabled;
    }
    if (this.prevBtn) {
      if (navEnabled) this.updatePageIndicator();
      else {
        this.prevBtn.disabled = true;
        this.nextBtn.disabled = true;
        this.pageInput.disabled = true;
        this.pageTotalEl.textContent = pageTotal(this.previewPages || 0);
      }
    }
    this.refreshControlStates();
  }

  private refreshControlStates(): void {
    if (!this.headerInput) return;
    const exporting = this.state === "exporting";
    for (const control of this.configControls) control.disabled = exporting;
    this.resetBtn.disabled = exporting;

    const margins = getMarginsMm(this.settings);
    const headerBlocked = !(margins.top > 0);
    const footerBlocked = !(margins.bottom > 0);
    this.headerInput.disabled = exporting || headerBlocked;
    this.footerInput.disabled = exporting || footerBlocked;
    this.headerHint.style.display = headerBlocked ? "" : "none";
    this.footerHint.style.display = footerBlocked ? "" : "none";

    const titleBlocked = this.rendered && !this.generatedTitle;
    this.titleInput.disabled = exporting || titleBlocked;
    this.titleHint.style.display = titleBlocked ? "" : "none";
    this.headerInput.closest(".bp-check")?.classList.toggle("is-disabled", this.headerInput.disabled);
    this.footerInput.closest(".bp-check")?.classList.toggle("is-disabled", this.footerInput.disabled);
    this.titleInput.closest(".bp-check")?.classList.toggle("is-disabled", this.titleInput.disabled);
  }

  private updateValidation(): void {
    const issues = validateSettings(this.settings);
    this.validationError = issues.some((issue) => issue.level === "error");
    if (this.validationEl) {
      this.validationEl.replaceChildren();
      for (const issue of issues) {
        const item = document.createElement("div");
        item.className = `bp-validation-item is-${issue.level}`;
        item.textContent = issue.message;
        this.validationEl.appendChild(item);
      }
      this.validationEl.style.display = issues.length > 0 ? "" : "none";
    }
    this.refreshActionState();
  }

  // ------------------------------------------------------------ preview

  private setLoading(text: string): void {
    if (!this.loadingEl) {
      this.loadingEl = this.previewEl.createDiv({ cls: "bp-loading" });
    }
    this.loadingEl.textContent = text;
  }

  private clearLoading(): void {
    if (this.loadingEl) {
      this.loadingEl.remove();
      this.loadingEl = null;
    }
  }

  private showRenderError(error: unknown): void {
    this.pagesEl.replaceChildren();
    this.previewPages = 0;
    this.pageIndex = 0;
    const box = document.createElement("div");
    box.className = "bp-error";
    box.style.margin = "auto";
    const message = document.createElement("div");
    const detail = (error as Error)?.message ?? error;
    message.textContent = L(`Render failed: ${detail}`, `渲染失败：${detail}`);
    box.appendChild(message);
    const actions = document.createElement("div");
    actions.className = "bp-error-actions";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = L("Retry render", "重试渲染");
    retry.className = "mod-cta";
    retry.addEventListener("click", () => void this.renderPreview());
    actions.appendChild(retry);
    box.appendChild(actions);
    this.pagesEl.appendChild(box);
    this.statusEl.textContent = L("Render failed", "渲染失败");
    this.updatePageIndicator();
  }

  private async renderPreview(): Promise<void> {
    if (this.isClosed) return;
    if (this.state === "error") this.pagesEl.replaceChildren();
    this.setState("rendering");
    this.setLoading(L("Rendering preview…", "正在渲染预览…"));
    this.statusEl.textContent = L("Rendering…", "正在渲染…");
    try {
      const rendered = await renderMarkdown(this.app, this.file);
      if (this.isClosed) return;
      this.html = rendered.html;
      this.css = rendered.css;
      this.headings = rendered.headings;
      this.title = rendered.title;
      this.frontMatter = rendered.frontMatter;
      this.generatedTitle = rendered.generatedTitle;
      this.rendered = true;
      this.stageReady = false;
      this.stageImagesReady = false;
      this.clearLoading();
      this.refreshControlStates();
      this.applyPromise = this.applyAll();
      await this.applyPromise;
    } catch (error) {
      if (this.isClosed) return;
      console.error("Elegant PDF Export: 渲染失败", error);
      this.html = "";
      this.rendered = false;
      this.clearLoading();
      this.showRenderError(error);
      this.setState("error");
    }
  }

  private scheduleApply(delay = 160): void {
    if (this.isClosed || this.state === "exporting") return;
    if (this.frame) window.clearTimeout(this.frame);
    this.frame = window.setTimeout(() => {
      this.frame = 0;
      if (this.isClosed || this.state === "exporting" || !this.html) return;
      this.applyPromise = this.applyAll().catch((error) => {
        console.error("Elegant PDF Export: 预览更新失败", error);
        if (!this.isClosed) {
          const detail = (error as Error)?.message ?? error;
          this.statusEl.textContent = L(`Preview update failed: ${detail}`, `预览更新失败：${detail}`);
          this.setState(this.html ? "ready" : "error");
        }
      });
    }, delay);
  }

  private pageGeometry(metrics: LayoutMetrics): PageGeometry {
    return {
      contentWpx: metrics.contentWpx,
      contentHpx: metrics.contentHpx,
      pageWpx: metrics.pageWpx,
      pageHpx: metrics.pageHpx,
      marginTopPx: metrics.marginTopPx,
      marginRightPx: metrics.marginRightPx,
      marginBottomPx: metrics.marginBottomPx,
      marginLeftPx: metrics.marginLeftPx,
      scale: metrics.scale,
      hideTitle: !this.settings.showTitle,
    };
  }

  private async applyAll(): Promise<void> {
    if (!this.html || this.isClosed || this.state === "exporting") return;

    const blockingIssue = validateSettings(this.settings).find((issue) => issue.level === "error");
    if (blockingIssue) {
      this.statusEl.textContent = L(
        `Invalid settings — fix first: ${blockingIssue.message}`,
        `设置无效，请先修正：${blockingIssue.message}`,
      );
      this.setState("ready");
      return;
    }
    const token = ++this.applyToken;
    if (this.applyJob) this.applyJob.cancelled = true;
    const job: ApplyJob = { cancelled: false };
    this.applyJob = job;

    this.setState("applying");
    this.statusEl.textContent = L("Formatting…", "正在排版…");
    const metrics = getLayoutMetrics(this.settings);
    this.metrics = metrics;

    if (this.styleEl) this.styleEl.textContent = buildPrintCss(this.settings);

    if (!this.stageReady) {
      this.stageDoc.innerHTML = this.html;
      this.stageReady = true;
    }
    if (!this.stageEl.isConnected) this.contentEl.appendChild(this.stageEl);
    this.stageEl.style.width = `${Math.round(metrics.contentWpx)}px`;
    this.stageDoc.style.width = `${Math.round(metrics.contentWpx)}px`;
    this.stageDoc.toggleClass("bp-hide-title", !this.settings.showTitle);

    if (!this.stageImagesReady) {
      await waitForImages(this.stageDoc);
      this.stageImagesReady = true;
    }
    if (token !== this.applyToken || this.isClosed || job.cancelled) return;

    const brokenImages = countBrokenImages(this.stageDoc);
    const fit = fitMermaid(
      this.stageDoc,
      metrics.contentWpx,
      this.settings.mermaidFit,
      this.settings.mermaidPercent,
      getMediaMaxHeightPx(this.settings),
    );
    this.markLongBlocks(metrics);
    const wideRemaining = this.shrinkWideTables(metrics);

    const scratch = document.createElement("div");
    scratch.className = "bp-pages";
    // Layout is only computed for connected elements: getBoundingClientRect on
    // a detached host returns zeros, which made every block "fit" and produced
    // a single overflowing page. Keep the scratch container inside the
    // off-screen stage while paginating; it is moved into the preview on swap.
    this.stageEl.appendChild(scratch);
    let result: PaginationResult | null = null;
    let failure: Error | null = null;
    let wasCancelled = false;
    try {
      result = await paginateDocumentAsync(this.stageDoc, scratch, this.pageGeometry(metrics), {
        shouldCancel: () => job.cancelled || token !== this.applyToken || this.isClosed || this.state === "exporting",
        onProgress: (count) => {
          if (!this.isClosed && token === this.applyToken) {
            this.statusEl.textContent = L(`Paginating… ${count} pages so far`, `正在分页… 已生成 ${count} 页`);
          }
        },
      });
    } catch (error) {
      if (error instanceof PaginationCancelledError || job.cancelled || token !== this.applyToken) {
        wasCancelled = true;
      } else {
        failure = error as Error;
        console.error("Elegant PDF Export: 分页失败", error);
      }
    } finally {
      // The stage keeps the un-paginated document around for the export, but it
      // must leave the layout tree: its inline SVG ids (Mermaid <defs>/<marker>)
      // would otherwise shadow the clones now living inside the page frames.
      this.stageEl.remove();
    }
    if (wasCancelled || this.isClosed || token !== this.applyToken || job.cancelled) return;

    const scaleNote = L(`Scale ${Math.round(metrics.scale * 100)}%`, `缩放 ${Math.round(metrics.scale * 100)}%`);
    const diagramNote = L(
      `Diagrams: ${fit.total} (${fit.scaled} scaled)`,
      `图表 ${fit.total} 个（${fit.scaled} 个已缩放）`,
    );

    if (!result) {
      // Never break the preview: fall back to the old continuous sheet.
      const anchor = this.captureAnchor();
      this.renderContinuous(metrics);
      const failureText = failure?.message ?? L("unknown reason", "未知原因");
      this.statusEl.textContent = L(
        `Continuous preview (pagination failed: ${failureText}) · ${diagramNote} · ${scaleNote}`,
        `连续预览（分页失败：${failureText}）· ${diagramNote} · ${scaleNote}`,
      );
      this.lastPreviewWarnings = [];
      this.setState("ready");
      this.applyViewAfterLayout(anchor);
      return;
    }

    const notes = [diagramNote, scaleNote];
    const warnings: string[] = [];
    if (brokenImages > 0) {
      notes.push(L(`${brokenImages} image(s) failed to load`, `${brokenImages} 张图片加载失败`));
    }
    if (result.oversized > 0) {
      notes.push(
        L(`${result.oversized} oversized block(s) kept whole`, `${result.oversized} 处内容超过一页，已整块显示`),
      );
    }
    if (result.overflowPages > 0) {
      const message = L(
        `${result.overflowPages} page(s) exceed the page height; shown whole`,
        `${result.overflowPages} 页内容超出页面，已整块显示`,
      );
      notes.push(message);
      warnings.push(message);
    }
    if (wideRemaining > 0) {
      const message = L(
        `${wideRemaining} table(s) still exceed the content width`,
        `${wideRemaining} 张表格仍然超出页面宽度`,
      );
      notes.push(message);
      warnings.push(message);
    }
    this.lastPreviewWarnings = warnings;

    const anchor = this.captureAnchor();
    this.pagesEl.replaceChildren(...Array.from(scratch.children));
    this.previewPages = result.pageCount;
    this.decorateChrome();
    const pageSummary = result.pageCount === 1 ? "1 page" : `${result.pageCount} pages`;
    this.statusEl.textContent = L(
      `${pageSummary} · ${notes.join(" · ")}`,
      `共 ${result.pageCount} 页 · ${notes.join(" · ")}`,
    );
    this.setState("ready");
    this.applyViewAfterLayout(anchor);
  }

  /** Mark code blocks that are tall enough to justify breaking across pages. */
  private markLongBlocks(metrics: LayoutMetrics): void {
    const limit = Math.max(80, metrics.contentHpx * 0.5);
    this.stageDoc.querySelectorAll<HTMLElement>("pre").forEach((block) => {
      block.classList.toggle("bp-long-block", block.getBoundingClientRect().height > limit);
    });
  }

  /** Shrink tables that overflow the content column; returns unresolved count. */
  private shrinkWideTables(metrics: LayoutMetrics): number {
    let stillWide = 0;
    const limit = Math.floor(metrics.contentWpx) + 0.5;
    const tables = Array.from(this.stageDoc.querySelectorAll<HTMLTableElement>("table"));
    for (const table of tables) {
      table.classList.remove("bp-shrink-1", "bp-shrink-2", "bp-shrink-3");
      if (!this.tableOverflows(table, limit)) continue;
      let fits = false;
      for (let level = 1; level <= 3; level += 1) {
        table.classList.add(`bp-shrink-${level}`);
        if (!this.tableOverflows(table, limit)) {
          fits = true;
          break;
        }
      }
      if (!fits) stillWide += 1;
    }
    return stillWide;
  }

  private tableOverflows(table: HTMLTableElement, limit: number): boolean {
    if (table.scrollWidth > table.clientWidth + 1) return true;
    return table.getBoundingClientRect().width > limit + 1;
  }

  private decorateChrome(): void {
    const pages = Array.from(this.pagesEl.querySelectorAll<HTMLElement>(":scope > .bp-page"));
    if (pages.length === 0) return;
    const margins = getMarginsMm(this.settings);
    // A header/footer overlay needs real margin space; below 6 mm it would
    // overlap the content area in the preview, so keep the sheet clean instead.
    const showHeader = this.settings.showHeader && margins.top >= 6;
    const showFooter = this.settings.showFooter && margins.bottom >= 6;
    const date = new Date().toLocaleDateString();
    pages.forEach((page, index) => {
      page.querySelector(":scope > .bp-page-chrome")?.remove();
      if (page.classList.contains("is-continuous") || (!showHeader && !showFooter)) return;
      const chrome = document.createElement("div");
      chrome.className = "bp-page-chrome";
      chrome.setAttribute("aria-hidden", "true");
      if (showHeader) {
        const header = document.createElement("div");
        header.className = "bp-chrome-header";
        const left = document.createElement("span");
        left.textContent = this.title;
        const right = document.createElement("span");
        right.textContent = date;
        header.appendChild(left);
        header.appendChild(right);
        chrome.appendChild(header);
      }
      if (showFooter) {
        const footer = document.createElement("div");
        footer.className = "bp-chrome-footer";
        footer.textContent = `${index + 1} / ${pages.length}`;
        chrome.appendChild(footer);
      }
      page.appendChild(chrome);
    });
  }

  /** Fallback used only when pagination fails. */
  private renderContinuous(metrics: LayoutMetrics): void {
    this.pagesEl.replaceChildren();
    this.previewPages = 1;
    this.pageIndex = 0;
    const page = document.createElement("div");
    page.className = "bp-page is-continuous";
    page.style.width = `${Math.round(metrics.pageWpx)}px`;
    page.style.padding =
      `${metrics.marginTopPx}px ${metrics.marginRightPx}px ${metrics.marginBottomPx}px ${metrics.marginLeftPx}px`;

    const doc = document.createElement("div");
    doc.className = DOC_CLASS;
    doc.style.width = `${Math.round(metrics.contentWpx)}px`;
    doc.style.setProperty("zoom", String(metrics.scale));
    doc.classList.toggle("bp-hide-title", !this.settings.showTitle);
    doc.innerHTML = this.html;
    page.appendChild(doc);
    this.pagesEl.appendChild(page);
    fitMermaid(
      doc,
      metrics.contentWpx,
      this.settings.mermaidFit,
      this.settings.mermaidPercent,
      getMediaMaxHeightPx(this.settings),
    );
  }

  // ------------------------------------------------------ preview view

  private availablePreviewWidth(): number {
    const style = window.getComputedStyle(this.previewEl);
    const padding =
      (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    return Math.max(1, this.previewEl.clientWidth - padding);
  }

  private currentPageSpans(): PageSpan[] {
    const previewRect = this.previewEl.getBoundingClientRect();
    const scrollTop = this.previewEl.scrollTop;
    const pages = Array.from(this.pagesEl.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains("bp-page"),
    );
    return pages.map((page) => {
      const rect = page.getBoundingClientRect();
      return { top: rect.top - previewRect.top + scrollTop, height: rect.height };
    });
  }

  private captureAnchor(): ScrollAnchor {
    const spans = this.currentPageSpans();
    if (spans.length === 0) return { pageIndex: 0, fraction: 0 };
    return captureScrollAnchor(this.previewEl.scrollTop, spans);
  }

  private restoreAnchor(anchor: ScrollAnchor): void {
    const spans = this.currentPageSpans();
    if (spans.length === 0) return;
    this.previewEl.scrollTop = Math.max(0, anchorScrollTop(anchor, spans));
    this.updatePageIndicator();
  }

  private refreshZoomUi(): void {
    this.pagesEl.style.setProperty("zoom", String(this.viewZoom));
    this.viewZoomReadout.textContent = `${Math.round(this.viewZoom * 100)}%`;
    this.fitBtn.classList.toggle("is-active", this.viewFitMode);
    this.actualBtn.classList.toggle("is-active", !this.viewFitMode && Math.abs(this.viewZoom - 1) < 0.005);
  }

  private applyViewAfterLayout(anchor: ScrollAnchor | null): void {
    if (this.viewFitMode) {
      this.viewZoom = computeFitZoom(this.availablePreviewWidth(), this.metrics.pageWpx);
    }
    this.refreshZoomUi();
    if (anchor) this.restoreAnchor(anchor);
    else this.updatePageIndicator();
  }

  private changeViewZoom(next: number, fit: boolean): void {
    if (this.state !== "ready" || this.previewPages <= 0) return;
    const anchor = this.captureAnchor();
    this.viewFitMode = fit;
    this.viewZoom = fit
      ? computeFitZoom(this.availablePreviewWidth(), this.metrics.pageWpx)
      : clampViewZoom(next);
    this.refreshZoomUi();
    this.restoreAnchor(anchor);
  }

  private scheduleResize(): void {
    if (this.isClosed || this.resizeRaf) return;
    this.resizeRaf = window.requestAnimationFrame(() => {
      this.resizeRaf = 0;
      if (this.isClosed || this.state !== "ready" || this.previewPages <= 0) return;
      if (this.viewFitMode) {
        const anchor = this.captureAnchor();
        this.viewZoom = computeFitZoom(this.availablePreviewWidth(), this.metrics.pageWpx);
        this.refreshZoomUi();
        this.restoreAnchor(anchor);
      } else {
        this.updatePageIndicator();
      }
    });
  }

  private onPreviewScroll(): void {
    if (this.scrollRaf) return;
    this.scrollRaf = window.requestAnimationFrame(() => {
      this.scrollRaf = 0;
      if (!this.isClosed) this.updatePageIndicator();
    });
  }

  private onPreviewKeyDown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "PageDown") {
      event.preventDefault();
      this.goToPage(this.pageIndex + 1);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      this.goToPage(this.pageIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      this.goToPage(0);
    } else if (event.key === "End") {
      event.preventDefault();
      this.goToPage(Number.MAX_SAFE_INTEGER);
    }
  }

  private goToPage(index: number): void {
    if (this.state !== "ready" || this.previewPages <= 0) return;
    const spans = this.currentPageSpans();
    if (spans.length === 0) return;
    const clamped = Math.min(spans.length - 1, Math.max(0, index));
    this.previewEl.scrollTop = Math.max(0, spans[clamped].top);
    this.pageIndex = clamped;
    this.updatePageIndicator();
    this.pageInput.value = String(clamped + 1);
  }

  private updatePageIndicator(): void {
    if (!this.pageInput) return;
    const count = this.previewPages;
    const nav = this.state === "ready" && count > 0;
    if (!nav) {
      this.pageIndex = 0;
      this.pageInput.value = "1";
      this.pageTotalEl.textContent = pageTotal(count || 0);
      this.prevBtn.disabled = true;
      this.nextBtn.disabled = true;
      this.pageInput.disabled = true;
      return;
    }
    const spans = this.currentPageSpans();
    let index = Math.min(count - 1, Math.max(0, pageIndexAt(this.previewEl.scrollTop, spans)));
    // The last page is often shorter than the viewport, so its top can never
    // reach scrollTop; at the bottom of the scroll area it is the current page.
    const maxScroll = Math.max(0, this.previewEl.scrollHeight - this.previewEl.clientHeight);
    if (count > 1 && maxScroll > 0 && this.previewEl.scrollTop >= maxScroll - 2) {
      index = count - 1;
    }
    this.pageIndex = index;
    if (document.activeElement !== this.pageInput) this.pageInput.value = String(index + 1);
    this.pageTotalEl.textContent = pageTotal(count);
    this.pageInput.disabled = false;
    this.prevBtn.disabled = index <= 0;
    this.nextBtn.disabled = index >= count - 1;
  }

  // ------------------------------------------------------------- export

  private async doExport(): Promise<void> {
    if (this.state !== "ready" || !this.html) return;

    // Refuse combinations that cannot produce a usable page (e.g. margins wider
    // than the paper) before spending seconds rendering and printing them.
    this.updateValidation();
    const blocking = validateSettings(this.settings).find((issue) => issue.level === "error");
    if (blocking) {
      new Notice(L(`Cannot export: ${blocking.message}`, `无法导出：${blocking.message}`), 12000);
      return;
    }

    this.setState("exporting");
    try {
      if (!this.stageDoc.firstChild) {
        throw new Error(L("The preview is not ready yet. Please try again.", "预览尚未准备好，请稍后再试"));
      }

      // Export the continuous document; Chromium paginates the PDF itself.
      // The stage already has the fitted Mermaid widths and loaded images.
      const clone = this.stageDoc.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".bp-badge").forEach((badge) => badge.remove());
      if (!this.settings.showTitle) clone.querySelector(".__title__")?.remove();

      // Harden the markup before it reaches the privileged print webview.
      clone.innerHTML = sanitizeForPrint(clone.innerHTML);

      // Inline local images so the PDF is self-contained: the print webview
      // never has to resolve `app://` URLs, and missing images are reported
      // instead of being silently dropped.
      let assets: InlineImagesResult | null = null;
      try {
        const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
        const basePath = adapter.getBasePath ? adapter.getBasePath() : undefined;
        assets = await inlineImages(clone, basePath ? { vaultBasePath: basePath } : undefined);
        if (assets.inlined > 0) {
          console.info(
            `Elegant PDF Export: 已内联 ${assets.inlined}/${assets.total} 张图片（${Math.round(assets.bytes / 1024)} KB）`,
          );
        }
      } catch (error) {
        console.warn("Elegant PDF Export: 图片内联失败，改用原始地址", error);
      }

      // Keep what we are about to print so a failure can be reproduced later.
      this.lastExportSettings = { ...this.settings };
      this.lastPrintHtml = clone.innerHTML;

      const printed = await printDocument({
        html: clone.innerHTML,
        css: `${this.css}\n${buildPrintCss(this.settings)}`,
        settings: this.settings,
        title: this.title,
      });

      const outlineHeadings = this.settings.showTitle
        ? this.headings
        : this.headings.filter((heading) => !heading.generated);
      this.lastBookmarkTargets = outlineHeadings.length;

      const finished = await finalizePdf(printed.pdf, {
        headings: outlineHeadings,
        bookmarks: this.settings.bookmarks,
        metadata: this.settings.metadata,
        title: this.title,
        author: this.author(),
        keywords: this.keywords(),
      });

      // Read the finished file back: the preview is only an approximation of
      // Chromium's pagination, so "22 pages" on screen is not proof.
      const report = await this.inspectSafe(finished);

      const saved = await this.savePdf(finished);
      if (!saved) {
        if (!this.isClosed) this.setState("ready");
        return;
      }

      await this.persistSettings();

      this.reportSuccess(saved, report, printed);
      const shouldOpen = this.settings.openAfterExport;
      this.setState("ready");
      this.close();
      if (shouldOpen) this.openSavedPdf(saved);
    } catch (error) {
      if (!this.isClosed) console.error(error);
      const diagnostics = await this.saveDiagnostics(error);
      const failureDetail = (error as Error)?.message ?? error;
      const message = L(`Export failed: ${failureDetail}`, `导出失败：${failureDetail}`);
      new Notice(
        diagnostics
          ? `${message}\n${L(`Diagnostics file: ${diagnostics}`, `诊断文件：${diagnostics}`)}`
          : message,
        15000,
      );
      if (!this.isClosed) this.setState("ready");
    }
  }

  private openSavedPdf(filePath: string): void {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const path = require("path") as { isAbsolute(p: string): boolean; join(...parts: string[]): string };
      let absolutePath = filePath;
      if (!path.isAbsolute(filePath)) {
        const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
        const basePath = adapter.getBasePath ? adapter.getBasePath() : undefined;
        if (basePath) absolutePath = path.join(basePath, filePath);
      }
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const electron = require("electron") as {
        shell?: { openPath: (path: string) => Promise<string> };
      };
      if (!electron.shell) return;
      void electron.shell
        .openPath(absolutePath)
        .then((errorMessage) => {
          if (errorMessage) {
            new Notice(L(`Could not open PDF: ${errorMessage}`, `无法打开 PDF：${errorMessage}`), 8000);
          }
        })
        .catch((error) => {
          console.warn("Elegant PDF Export: 打开 PDF 失败", error);
          const detail = (error as Error)?.message ?? error;
          new Notice(L(`Could not open PDF: ${detail}`, `无法打开 PDF：${detail}`), 8000);
        });
    } catch (error) {
      console.warn("Elegant PDF Export: 打开 PDF 失败", error);
    }
  }

  private async inspectSafe(bytes: Uint8Array): Promise<PdfInspection | null> {
    try {
      return await inspectPdf(bytes);
    } catch (error) {
      // A failed self-check must never fail the export that already succeeded.
      console.warn("Elegant PDF Export: 无法读取导出的 PDF 做自检", error);
      return null;
    }
  }

  /** Success notice with the facts read back from the PDF, plus real warnings. */
  private reportSuccess(saved: string, report: PdfInspection | null, printed: PrintResult): void {
    const lines = [L(`Exported PDF: ${saved}`, `已导出 PDF：${saved}`)];

    if (report) {
      const pagesText = report.pages === 1 ? "1 page" : `${report.pages} pages`;
      const parts = [L(pagesText, `共 ${report.pages} 页`)];
      if (this.previewPages > 0) {
        const previewText = this.previewPages === 1 ? "Preview: 1 page" : `Preview: ${this.previewPages} pages`;
        parts.push(L(previewText, `预览 ${this.previewPages} 页`));
      }
      parts.push(this.formatBytes(report.bytes));
      if (report.outlineItems > 0) {
        const bookmarksText = report.outlineItems === 1 ? "1 bookmark" : `${report.outlineItems} bookmarks`;
        parts.push(L(bookmarksText, `书签 ${report.outlineItems} 项`));
      }
      if (report.images > 0) {
        const imagesText = report.images === 1 ? "1 image" : `${report.images} images`;
        parts.push(L(imagesText, `图片 ${report.images} 张`));
      }
      lines.push(parts.join(" · "));
    }

    new Notice(lines.join("\n"), 8000);

    const warnings: string[] = [...this.lastPreviewWarnings];
    if (report && this.previewPages > 0 && Math.abs(report.pages - this.previewPages) >= 2) {
      const previewPages = this.previewPages === 1 ? "1 page" : `${this.previewPages} pages`;
      const actualPages = report.pages === 1 ? "1 page" : `${report.pages} pages`;
      warnings.push(
        L(
          `Preview shows ${previewPages}, but the PDF has ${actualPages}. The pagination estimate differs noticeably; check for orphan pages or clipped content.`,
          `预览 ${this.previewPages} 页，PDF 实际 ${report.pages} 页：分页估算偏差较大，请检查是否有孤页或被截断的内容`,
        ),
      );
    }
    if (report && this.settings.bookmarks && this.lastBookmarkTargets > 0 && report.outlineItems === 0) {
      warnings.push(
        L(
          "The outline bookmarks were not generated (this Obsidian version's print output may not include anchor links).",
          "大纲书签没有生成（当前 Obsidian 版本的打印输出可能不带锚点链接）",
        ),
      );
    }
    if (printed.unloadedImages > 0) {
      warnings.push(
        L(
          `${printed.unloadedImages} image(s) failed to load and may be missing from the PDF (make sure the image files still exist).`,
          `${printed.unloadedImages} 张图片未能加载，PDF 中可能缺图（请确认图片文件仍然存在）`,
        ),
      );
    }
    if (report && report.bytes > 40 * 1024 * 1024) {
      warnings.push(
        L(
          `Large file (${this.formatBytes(report.bytes)}); this is usually caused by inlined images or embedded fonts.`,
          `文件较大（${this.formatBytes(report.bytes)}），多半是图片内联或字体内嵌所致`,
        ),
      );
    }

    if (warnings.length > 0) {
      new Notice(L(`Note:\n· ${warnings.join("\n· ")}`, `注意：\n· ${warnings.join("\n· ")}`), 14000);
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /**
   * Write a reproducible snapshot of a failed export to the temp directory.
   */
  private async saveDiagnostics(error: unknown): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const os = require("os") as { tmpdir(): string };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require("path") as { join(...parts: string[]): string };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require("fs").promises as {
      mkdir(dir: string, options?: { recursive?: boolean }): Promise<void>;
      writeFile(file: string, data: string, encoding?: string): Promise<void>;
    };

    try {
      const dir = path.join(os.tmpdir(), "elegant-pdf-export");
      await fs.mkdir(dir, { recursive: true });

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const timestamp = new Date().toISOString();
      const obsidianVersion = (this.app as unknown as { appVersion?: string }).appVersion ?? L("unknown", "未知");
      const electronVersion =
        (process as unknown as { versions?: Record<string, string> }).versions?.electron ?? L("unknown", "未知");
      const settingsJson = JSON.stringify(this.lastExportSettings ?? this.settings, null, 2);
      const errorText = (error as Error)?.stack ?? String(error);
      const info: string[] = [
        L(`Time: ${timestamp}`, `时间：${timestamp}`),
        L(`Plugin version: ${this.plugin.manifest.version}`, `插件版本：${this.plugin.manifest.version}`),
        L(`Obsidian: ${obsidianVersion}`, `Obsidian：${obsidianVersion}`),
        L(`Electron: ${electronVersion}`, `Electron：${electronVersion}`),
        L(`Note: ${this.file.path}`, `笔记：${this.file.path}`),
        L(`Preview pages: ${this.previewPages}`, `预览页数：${this.previewPages}`),
        L(`Settings: ${settingsJson}`, `设置：${settingsJson}`),
        "",
        L(`Error: ${errorText}`, `错误：${errorText}`),
      ];

      if (this.lastPrintHtml) {
        const htmlFile = `export-fail-${stamp}.html`;
        const stripped = this.lastPrintHtml.replace(/(data:[^"'\s]{200,})/g, "data:<inlined>");
        await fs.writeFile(path.join(dir, htmlFile), stripped, "utf8");
        info.push(
          stripped.length === this.lastPrintHtml.length
            ? L(`Print HTML: ${htmlFile}`, `打印 HTML：${htmlFile}`)
            : L(
                `Print HTML: ${htmlFile} (removed inlined image data, ${this.formatBytes(this.lastPrintHtml.length)} → ${this.formatBytes(stripped.length)})`,
                `打印 HTML：${htmlFile}（已移除内联图片数据，${this.formatBytes(this.lastPrintHtml.length)} → ${this.formatBytes(stripped.length)}）`,
              ),
        );
      }

      const logFile = path.join(dir, `export-fail-${stamp}.log`);
      await fs.writeFile(logFile, info.join("\n"), "utf8");
      return logFile;
    } catch (err) {
      console.warn("Elegant PDF Export: 诊断信息写入失败", err);
      return "";
    }
  }

  private author(): string | undefined {
    const author = this.frontMatter.author;
    if (typeof author === "string") return author;
    if (Array.isArray(author)) return author.map(String).join(", ");
    return undefined;
  }

  private keywords(): string[] | undefined {
    const keywords = this.frontMatter.keywords;
    if (typeof keywords === "string") {
      return keywords
        .split(/[,;]/)
        .map((keyword) => keyword.trim())
        .filter(Boolean);
    }
    if (Array.isArray(keywords)) return keywords.map(String);
    return undefined;
  }

  private async savePdf(bytes: Uint8Array): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require("electron") as {
      remote?: { dialog: { showSaveDialog: (opts: unknown) => Promise<{ canceled: boolean; filePath?: string }> } };
      shell?: { openPath: (path: string) => Promise<string> };
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require("fs").promises as {
      writeFile: (path: string, data: Uint8Array) => Promise<void>;
    };

    const defaultName = `${this.file.basename}.pdf`;

    try {
      if (electron.remote?.dialog) {
        const result = await electron.remote.dialog.showSaveDialog({
          title: L("Export PDF", "导出 PDF"),
          defaultPath: defaultName,
          filters: [{ name: "PDF", extensions: ["pdf"] }],
          properties: ["showOverwriteConfirmation", "createDirectory"],
        });
        if (result.canceled || !result.filePath) return "";
        await fs.writeFile(result.filePath, bytes);
        return result.filePath;
      }
    } catch (error) {
      console.warn("Elegant PDF Export: save dialog unavailable, falling back", error);
    }

    const dir = this.file.parent?.path ?? "";
    const adapter = this.app.vault.adapter as unknown as {
      exists?: (path: string) => Promise<boolean>;
      writeBinary: (path: string, data: ArrayBuffer) => Promise<void>;
    };
    // Without a save dialog we must never silently overwrite an existing PDF.
    if (typeof adapter.exists !== "function") {
      throw new Error(
        L(
          "No save dialog is available and the target could not be checked for an existing file; export cancelled.",
          "未找到保存对话框，且无法确认目标文件是否存在，已取消导出",
        ),
      );
    }
    let relative = dir ? `${dir}/${defaultName}` : defaultName;
    let suffix = 1;
    while (await adapter.exists(relative)) {
      suffix += 1;
      if (suffix > 999) {
        throw new Error(
          L(
            "Too many PDFs with the same name; could not create a unique filename.",
            "同名 PDF 过多，无法生成不重复的文件名",
          ),
        );
      }
      const uniqueName = `${this.file.basename} (${suffix}).pdf`;
      relative = dir ? `${dir}/${uniqueName}` : uniqueName;
    }
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    await adapter.writeBinary(relative, buffer);
    return relative;
  }
}
