/**
 * Image handling for PDF export.
 *
 * Obsidian renders vault images with URLs like
 *
 *     app://<random-host>/C:/vault/attachments/图.png?1712345678901
 *
 * The print webview usually loads them (the app scheme handler serves local
 * files), but that depends on the guest page origin and on Obsidian's request
 * filtering, and a failure is silent — the PDF simply misses the image.
 *
 * For export we read the bytes straight from disk and inline them as `data:`
 * URLs, so the PDF is self-contained and image loss becomes detectable.
 * Everything degrades gracefully: unknown URLs, oversized files and unreadable
 * paths are left untouched and counted, never thrown.
 */

export interface InlineImagesResult {
  /** `<img>` elements found in the document. */
  total: number;
  /** Images replaced with a `data:` URL. */
  inlined: number;
  /** Vault images that could not be read (missing file, permissions…). */
  failed: number;
  /** Images intentionally left alone (remote URLs, app assets, too large, unknown type). */
  skipped: number;
  /** Raw bytes inlined so far. */
  bytes: number;
}

/** Single image cap (raw bytes). */
const MAX_FILE_BYTES = 12 * 1024 * 1024;
/** Total cap for one export (raw bytes). */
const MAX_TOTAL_BYTES = 48 * 1024 * 1024;

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jpe: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
};

/**
 * Turn an Obsidian resource URL back into an absolute filesystem path.
 *
 * Returns `null` for anything that is not a local file the plugin can read
 * (remote URLs, app bundle assets, already-inlined data URLs).
 */
export function fsPathFromResourceUrl(src: string): string | null {
  if (!src.startsWith("app://")) return null;

  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }

  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    path = url.pathname;
  }
  if (!path) return null;

  // Windows drive paths arrive as "/C:/vault/img.png".
  if (/^\/[A-Za-z]:[\\/]/.test(path)) path = path.slice(1);

  const windows = /^[A-Za-z]:[\\/]/.test(path);
  const posix = /^\/(?:Users|home|Volumes|private|tmp|var|opt|mnt|media)\//.test(path);
  if (!windows && !posix) return null;

  return windows ? path.replace(/\//g, "\\") : path;
}

/** Images that are broken (finished loading with no pixels). */
export function countBrokenImages(root: HTMLElement): number {
  return Array.from(root.querySelectorAll("img")).filter(
    (img) => img.complete && img.naturalWidth === 0,
  ).length;
}

/**
 * True when `targetPath` resolves to a file strictly inside `rootDir`.
 *
 * Both paths are resolved first, so `..` segments cannot escape the root, and
 * a sibling directory sharing a name prefix (e.g. `vault-evil` vs `vault`) is
 * rejected by the path-segment-aware `relative` check. On Windows the compare
 * is case-insensitive to match the filesystem's semantics. The exact root path
 * is a directory, not a file inside it, and returns false.
 */
export function isPathInsideDirectory(rootDir: string, targetPath: string): boolean {
  if (typeof rootDir !== "string" || typeof targetPath !== "string") return false;
  if (rootDir.length === 0 || targetPath.length === 0) return false;

  const path = require("path") as typeof import("path");
  let root = path.resolve(rootDir);
  let target = path.resolve(targetPath);
  if (typeof process !== "undefined" && process.platform === "win32") {
    root = root.toLowerCase();
    target = target.toLowerCase();
  }

  const relative = path.relative(root, target);
  if (!relative) return false; // same path: the root directory itself
  if (path.isAbsolute(relative)) return false; // different drive (Windows)
  return (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith("../")
  );
}

/**
 * Replace every readable local image in `root` with an inline `data:` URL.
 *
 * Must run on a node that is not painted (the export clone), otherwise the
 * browser would briefly reload every image.
 *
 * When `options.vaultBasePath` is a non-empty string, only images whose
 * resolved path lies inside that directory are read; everything else is
 * counted as `skipped`. Without the option (or with an empty string) the
 * legacy behaviour applies and any readable local image is inlined.
 */
export async function inlineImages(
  root: HTMLElement,
  options?: { vaultBasePath?: string },
): Promise<InlineImagesResult> {
  const images = Array.from(root.querySelectorAll("img"));
  const result: InlineImagesResult = {
    total: images.length,
    inlined: 0,
    failed: 0,
    skipped: 0,
    bytes: 0,
  };
  if (images.length === 0) return result;

  const vaultBasePath =
    typeof options?.vaultBasePath === "string" && options.vaultBasePath.length > 0
      ? options.vaultBasePath
      : null;

  const fs = require("fs").promises as {
    stat: (path: string) => Promise<{ size: number }>;
    readFile: (path: string) => Promise<Uint8Array>;
    realpath?: (path: string) => Promise<string>;
  };

  for (const img of images) {
    const src = img.getAttribute("src") ?? "";
    if (!src || src.startsWith("data:")) continue;

    const absolute = fsPathFromResourceUrl(src);
    const extension = absolute ? (absolute.split(".").pop() ?? "").toLowerCase() : "";
    const mime = MIME_BY_EXT[extension];
    if (!absolute || !mime) {
      result.skipped += 1;
      continue;
    }

    // Scope-limited export: never touch files outside the vault, even when a
    // URL (or a `..` segment) points at one. Treat as skipped, not failed.
    if (vaultBasePath !== null && !isPathInsideDirectory(vaultBasePath, absolute)) {
      result.skipped += 1;
      continue;
    }

    try {
      // Lexical containment is not enough: a symlink or junction inside the
      // vault can point anywhere. Resolve both sides physically before reading.
      if (vaultBasePath !== null && typeof fs.realpath === "function") {
        const [realBase, realTarget] = await Promise.all([
          fs.realpath(vaultBasePath),
          fs.realpath(absolute),
        ]);
        const strip = (value: string): string =>
          value.startsWith("\\\\?\\") ? value.slice(4) : value;
        if (!isPathInsideDirectory(strip(realBase), strip(realTarget))) {
          result.skipped += 1;
          continue;
        }
      }
      const stat = await fs.stat(absolute);
      if (
        !(stat.size > 0) ||
        stat.size > MAX_FILE_BYTES ||
        result.bytes + stat.size > MAX_TOTAL_BYTES
      ) {
        result.skipped += 1;
        continue;
      }

      const bytes = await fs.readFile(absolute);
      img.setAttribute("src", `data:${mime};base64,${toBase64(bytes)}`);
      img.removeAttribute("srcset");
      img.removeAttribute("loading");
      result.inlined += 1;
      result.bytes += stat.size;
    } catch (error) {
      console.warn("Elegant PDF Export: 读取图片失败", absolute, error);
      result.failed += 1;
    }
  }

  return result;
}

function toBase64(bytes: Uint8Array): string {
  const nodeBuffer = (globalThis as unknown as {
    Buffer?: { from(data: Uint8Array): { toString(encoding: string): string } };
  }).Buffer;
  if (nodeBuffer) return nodeBuffer.from(bytes).toString("base64");

  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}
