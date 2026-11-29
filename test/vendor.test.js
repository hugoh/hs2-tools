const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");
const KIT = fs.readFileSync(
  path.join(__dirname, "..", "runtime", "hs2-kit.js"),
  "utf8",
);

function spoonDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
}
const run = (dir, args) =>
  spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf8" });
const vendored = (dir) =>
  fs.readFileSync(path.join(dir, "lib", "vendor", "hs2-kit.js"), "utf8");

test("vendor copies the kit into lib/vendor/, under a notice", (t) => {
  const dir = spoonDir(t);
  const result = run(dir, ["vendor"]);
  assert.equal(result.status, 0, result.stderr);
  const text = vendored(dir);
  assert.match(text, /^\/\/ Vendored by `hs2-spoon vendor`/);
  assert.ok(text.endsWith(KIT));
});

test("vendor twice leaves the same file", (t) => {
  const dir = spoonDir(t);
  run(dir, ["vendor"]);
  const first = vendored(dir);
  run(dir, ["vendor"]);
  assert.equal(vendored(dir), first);
});

test("vendor --check passes on a current copy and writes nothing", (t) => {
  const dir = spoonDir(t);
  run(dir, ["vendor"]);
  const before = fs.statSync(path.join(dir, "lib/vendor/hs2-kit.js")).mtimeMs;
  const result = run(dir, ["vendor", "--check"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    fs.statSync(path.join(dir, "lib/vendor/hs2-kit.js")).mtimeMs,
    before,
  );
});

test("vendor --check fails on a missing copy, and does not create one", (t) => {
  const dir = spoonDir(t);
  const result = run(dir, ["vendor", "--check"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /hs2-spoon vendor/);
  assert.equal(fs.existsSync(path.join(dir, "lib")), false);
});

test("vendor --check fails on an edited copy", (t) => {
  const dir = spoonDir(t);
  run(dir, ["vendor"]);
  fs.appendFileSync(path.join(dir, "lib/vendor/hs2-kit.js"), "// edit\n");
  const result = run(dir, ["vendor", "--check"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /out of date/);
});

test("vendor is listed in the usage", (t) => {
  const result = run(spoonDir(t), []);
  assert.match(result.stderr, /vendor/);
});
