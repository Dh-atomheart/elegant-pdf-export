/* Build, compile the testable modules, copy tracked tests in and run them all. */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function run(label, args) {
  console.log(`\n> ${label}`);
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Rebuild first so smoke.js tests the bundle generated from current sources.
run("build bundle", ["esbuild.config.mjs", "production"]);
run("metadata check", ["scripts/check-metadata.cjs"]);
run("typecheck", ["node_modules/typescript/bin/tsc", "--noEmit", "--skipLibCheck"]);

run("compile test subset", [
  "node_modules/typescript/bin/tsc",
  "src/settings.ts",
  "src/scaler.ts",
  "src/presets.ts",
  "src/assets.ts",
  "src/paginate.ts",
  "src/markdown-text.ts",
  "src/inspect.ts",
  "src/preview-view.ts",
  "src/sanitize.ts",
  "src/postprocess.ts",
  "src/i18n.ts",
  "--module",
  "commonjs",
  "--target",
  "es2018",
  "--lib",
  "DOM,DOM.Iterable,ES2018",
  "--skipLibCheck",
  "--outDir",
  ".test-build",
]);

const tests = [
  "smoke.js",
  "math-test.js",
  "test.js",
  "paginate-test.js",
  "paginate-dom-test.js",
  "pagination-async-test.js",
  "markdown-text-test.js",
  "features-test.js",
  "guard-test.js",
  "inspect-test.js",
  "helpers-test.js",
  "styles-test.js",
  "outline-test.js",
  "i18n-test.js",
];

const buildDir = path.join(root, ".test-build");
fs.mkdirSync(buildDir, { recursive: true });
for (const test of tests) {
  fs.copyFileSync(path.join(root, "tests", test), path.join(buildDir, test));
}

for (const test of tests) {
  run(test, [`.test-build/${test}`]);
}

console.log(`\nALL ${tests.length} TEST FILES PASSED`);
