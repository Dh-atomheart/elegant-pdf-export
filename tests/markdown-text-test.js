/* Verification for the source-level Markdown helpers (title duplication fix). */
const { stripFrontmatter, startsWithH1 } = require("./markdown-text.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

const doc = `---
title: 我的标题
author: 测试
---

# 正文里的 H1

内容。
`;

check(startsWithH1(doc) === true, "note with frontmatter + H1 is detected", startsWithH1(doc));
check(stripFrontmatter(doc).trimStart().startsWith("# 正文里的 H1"), "frontmatter is stripped", stripFrontmatter(doc).trimStart().slice(0, 12));

check(startsWithH1("# 直接以 H1 开头\n正文") === true, "plain H1 start", true);
check(startsWithH1("\n\n# 前面有空行") === true, "leading blank lines are ignored", true);
check(startsWithH1("## 这是二级标题\n正文") === false, "H2 is not a document title", false);
check(startsWithH1("普通段落\n\n# 后面的 H1") === false, "H1 after a paragraph does not count", false);
check(startsWithH1("") === false, "empty note", false);
check(startsWithH1("---\ntitle: x\n---\n\n## 二级\n") === false, "frontmatter then H2", false);
check(startsWithH1("%% 注释 %%\n\n# 标题") === true, "leading comment is skipped", true);
check(startsWithH1("---\nnot: closed\n") === false, "unterminated frontmatter falls back safely", false);
check(startsWithH1("#没有空格不是标题") === false, "H1 requires a space", false);

if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nMARKDOWN TEXT TESTS PASSED");
}
