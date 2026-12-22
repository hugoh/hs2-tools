const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { lintInit, lintManifest } = require("../lib/lint.js");

const GOOD = `
/** @namespace Good */
const Good = {
  verbose: false,
  bindings: { toggle: () => {}, peek: { pressed: () => {}, message: "Peek" } },
  defaultHotkeys: { toggle: [["cmd"], "t"] },
  init() {},
  start() { return Good; },
  stop() { return Good; },
  shutdown(reason) {},
};
module.exports = Good;
`;

const lint = (code) => lintInit(code);
const has = (problems, pattern) =>
  assert.ok(
    problems.some((p) => pattern.test(p)),
    problems.join("\n"),
  );

test("accepts a well-formed spoon", () => {
  assert.deepEqual(lint(GOOD), []);
});

test("accepts exports set from an object literal, or through `const x = module.exports =`", () => {
  assert.deepEqual(lint("module.exports = { start() {}, stop() {} };"), []);
  assert.deepEqual(
    lint(
      "const s = module.exports = { start, stop };\nfunction start() {}\nfunction stop() {}",
    ),
    [],
  );
});

test("requires module.exports, once, at the top level, as an object", () => {
  has(lint("const a = 1;"), /never sets module\.exports/);
  has(lint("module.exports = {};\nmodule.exports = {};"), /more than once/);
  has(lint("if (true) { module.exports = {}; }"), /top level/);
  has(lint("module.exports = function () {};"), /must be an object/);
  has(lint("module.exports = { ...other };"), /by name/);
});

test("refuses exports that spoon.json supplies", () => {
  for (const name of ["name", "author", "version", "description"])
    has(lint(`module.exports = { ${name}: "x" };`), new RegExp(`"${name}"`));
});

test("a spoon with start() needs stop(), and lifecycle names must be functions", () => {
  has(lint("module.exports = { start() {} };"), /needs a stop/);
  has(
    lint("module.exports = { start: 1, stop() {} };"),
    /start must be a function/,
  );
  assert.deepEqual(lint("module.exports = { stop() {} };"), []);
});

test("checks bindings and defaultHotkeys", () => {
  has(
    lint("module.exports = { bindings: { a: { message: 'x' } } };"),
    /needs pressed, released or repeat/,
  );
  has(
    lint("module.exports = { defaultHotkeys: { a: [[], 'a'] } };"),
    /needs bindings/,
  );
  has(
    lint(
      "module.exports = { bindings: { a() {} }, defaultHotkeys: { b: [[], 'b'] } };",
    ),
    /"b", which is not in bindings/,
  );
});

test("flags things that start at load, but not inside functions", () => {
  has(
    lint("hs.timer.doEvery(1, () => {});\nmodule.exports = {};"),
    /doEvery.*start\(\)/,
  );
  has(
    lint("const t = hs.timer.doEvery(1, () => {});\nmodule.exports = {};"),
    /doEvery/,
  );
  has(
    lint("hs.application.watcher.new(() => {}).start();\nmodule.exports = {};"),
    /start|new/,
  );
  has(
    lint('hs.application.on("didLaunch", () => {});\nmodule.exports = {};'),
    /application\.on.*start\(\)/,
  );
  assert.deepEqual(
    lint(
      "let t;\nmodule.exports = { start() { t = hs.timer.doEvery(1, () => {}); }, stop() {} };",
    ),
    [],
  );
  // Reading state at load is fine.
  assert.deepEqual(
    lint("const home = hs.fs.homeDirectory();\nmodule.exports = {};"),
    [],
  );
});

test("reports the line of a problem", () => {
  has(
    lint("\n\nhs.timer.doEvery(1, () => {});\nmodule.exports = {};"),
    /^init\.js:3:/,
  );
});

test("checks spoon.json the way hs.spoons.load() does", () => {
  const manifest = {
    name: "Good",
    author: "A",
    version: "1.0.0",
    description: "d",
    minimumHSVersion: "1.0.0-beta.4",
  };
  assert.deepEqual(lintManifest(JSON.stringify(manifest)), []);
  assert.deepEqual(
    lintManifest(JSON.stringify({ ...manifest, minimumHSVersion: undefined })),
    [],
  );
  has(lintManifest("{"), /not valid JSON/);
  has(
    lintManifest(JSON.stringify({ ...manifest, description: " " })),
    /"description"/,
  );
  has(
    lintManifest(JSON.stringify({ ...manifest, author: undefined })),
    /"author"/,
  );
  has(lintManifest(JSON.stringify({ ...manifest, name: "a b" })), /"name"/);
  has(
    lintManifest(JSON.stringify({ ...manifest, minimumHSVersion: "beta" })),
    /minimumHSVersion/,
  );
});

test("`hs2-spoon lint` exits 1 and lists the problems", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lint-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.writeFileSync(path.join(dir, "spoon.json"), JSON.stringify({ name: "X" }));
  fs.writeFileSync(
    path.join(dir, "init.js"),
    "module.exports = { start() {} };",
  );
  const bin = path.join(__dirname, "..", "bin", "hs2-spoon.js");
  assert.throws(
    () =>
      execFileSync(process.execPath, [bin, "lint"], {
        cwd: dir,
        stdio: "pipe",
      }),
    (error) =>
      error.status === 1 &&
      /spoon\.json: "author"/.test(String(error.stderr)) &&
      /needs a stop/.test(String(error.stderr)),
  );
});
