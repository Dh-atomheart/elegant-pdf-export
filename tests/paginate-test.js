/* Verification of the pagination text-boundary helper (compiled to CJS). */
const { snapBoundary } = require("./paginate.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

check(snapBoundary("hello world", 8) === 6, "snaps back to the last space", snapBoundary("hello world", 8));
check(snapBoundary("abc", 5) === 3, "clamps to text length", snapBoundary("abc", 5));
check(snapBoundary("a\nbbbbbbbb", 5) === 5, "ignores a far-away newline", snapBoundary("a\nbbbbbbbb", 5));
check(snapBoundary("aaaaaaaa\nbbbb", 10) === 9, "snaps to a newline", snapBoundary("aaaaaaaa\nbbbb", 10));
check(snapBoundary("中文内容没有空格", 3) === 3, "CJK text is cut on the character", snapBoundary("中文内容没有空格", 3));
check(snapBoundary("12345 67890", 9) === 6, "snaps back to the last space (numeric)", snapBoundary("12345 67890", 9));
check(snapBoundary("", 0) === 0, "empty text", snapBoundary("", 0));
check(snapBoundary("word break test", 4) === 4, "keeps a cut when no boundary is close", snapBoundary("word break test", 4));
check(
  snapBoundary("code line one\ncode line two", 20) === 14,
  "prefers a newline over a mid-line cut",
  snapBoundary("code line one\ncode line two", 20),
);

if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nBOUNDARY TESTS PASSED");
}
