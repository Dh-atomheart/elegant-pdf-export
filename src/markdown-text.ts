/**
 * Small Markdown source helpers (kept free of the Obsidian API so they can be
 * unit tested in plain Node).
 */

/** Drop the YAML frontmatter block (if any). */
export function stripFrontmatter(markdown: string): string {
  if (!markdown.startsWith("---")) return markdown;
  const end = markdown.indexOf("\n---", 3);
  if (end < 0) return markdown;
  return markdown.slice(end + 4);
}

/**
 * True when the note body starts with a level-1 heading, i.e. the note brings
 * its own title and the export must not add a second one.
 */
export function startsWithH1(markdown: string): boolean {
  for (const line of stripFrontmatter(markdown).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("%%") || trimmed.startsWith("<!--")) continue;
    return /^#\s+\S/.test(trimmed);
  }
  return false;
}
