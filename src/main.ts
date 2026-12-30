import { MarkdownView, Plugin, TFile } from "obsidian";
import { DEFAULT_SETTINGS, normalizeSettings, type PdfExportSettings } from "./settings";
import { ExportModal } from "./modal";
import { L } from "./i18n";

export default class ElegantPdfExportPlugin extends Plugin {
  settings: PdfExportSettings = { ...DEFAULT_SETTINGS };
  /** Serialise data.json writes so an older snapshot cannot finish last. */
  private saveChain: Promise<void> = Promise.resolve();

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addCommand({
      id: "export-current-note-as-pdf",
      name: L("Export current note to PDF", "导出当前笔记为 PDF"),
      checkCallback: (checking: boolean) => {
        const file = this.activeMarkdownFile();
        if (!file) return false;
        if (checking) return true;
        new ExportModal(this.app, this, file).open();
        return true;
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        menu.addItem((item) => {
          item
            .setTitle(L("Export PDF (Elegant)", "导出 PDF（Elegant）"))
            .setIcon("download")
            .setSection("action")
            .onClick(() => new ExportModal(this.app, this, file).open());
        });
      }),
    );
  }

  private activeMarkdownFile(): TFile | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file ?? this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") return null;
    return file;
  }

  async loadSettings(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    const write = this.saveChain.then(
      () => this.saveData({ ...this.settings }),
      () => this.saveData({ ...this.settings }),
    );
    this.saveChain = write.catch(() => undefined);
    return write;
  }
}
