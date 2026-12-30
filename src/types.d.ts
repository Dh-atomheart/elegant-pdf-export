/**
 * Minimal ambient types for the Electron <webview> tag and printToPDF.
 * We intentionally avoid depending on the (very large) `electron` package.
 */

interface PrintToPDFOptions {
  landscape?: boolean;
  printBackground?: boolean;
  deviceScaleFactor?: number;
  /** 0.1 – 2.0. Scales the whole page layout (like Chrome's print scale). */
  scale?: number;
  pageSize?: string | { width: number; height: number }; // inches when object
  margins?: {
    marginType?: "default" | "none" | "printableArea" | "custom";
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  }; // inches
  pageRanges?: string;
  headerTemplate?: string;
  footerTemplate?: string;
  preferCSSPageSize?: boolean;
  generateTaggedPDF?: boolean;
  generateDocumentOutline?: boolean;
  displayHeaderFooter?: boolean;
}

interface WebviewTag extends HTMLElement {
  printToPDF(options?: PrintToPDFOptions): Promise<Uint8Array>;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  getWebContentsId(): number;
  reload(): void;
  stop(): void;
}
