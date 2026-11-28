const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");
const LOG = fs.readFileSync(
  path.join(__dirname, "..", "lib", "log.js"),
  "utf8",
);

function inTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return (...args) => ({
    dir,
    run: () =>
      execFileSync(process.execPath, [BIN, ...args], {
        cwd: dir,
        stdio: "pipe",
      }),
  });
}

test("sync copies the logger, and --check passes while it matches", (t) => {
  const at = inTempDir(t);
  const { dir, run } = at("sync");
  run();
  assert.equal(fs.readFileSync(path.join(dir, "lib", "log.js"), "utf8"), LOG);
  at("sync", "--check").run();
});

test("sync --check fails on drift without changing the file", (t) => {
  const at = inTempDir(t);
  const { dir, run } = at("sync");
  run();
  fs.appendFileSync(path.join(dir, "lib", "log.js"), "// edited\n");
  assert.throws(() => at("sync", "--check").run(), /lib\/log\.js differs/);
  assert.match(
    fs.readFileSync(path.join(dir, "lib", "log.js"), "utf8"),
    /edited/,
  );
});
