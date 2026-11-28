const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");

function fixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

const MANIFEST = JSON.stringify({
  name: "Demo",
  author: "a",
  version: "0.0.0",
  description: "d",
});
const run = (dir, args, env = {}) =>
  execFileSync(process.execPath, [BIN, ...args], {
    cwd: dir,
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: "pipe",
  });
const entries = (dir) =>
  execFileSync("unzip", ["-Z1", "Demo.spoon2.zip"], {
    cwd: dir,
    encoding: "utf8",
  })
    .split("\n")
    .filter((entry) => entry && !entry.endsWith("/"))
    .sort();

test("package zips only the shipped files under Name.spoon2/", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js": "",
    "lib/helper.js": "",
    "README.md": "",
    LICENSE: "",
    "package.json": "{}",
    "test/a.test.js": "",
    "node_modules/x/index.js": "",
  });
  run(dir, ["package"], { VERSION: "1.2.3" });
  assert.deepEqual(
    entries(dir),
    ["LICENSE", "README.md", "init.js", "lib/helper.js", "spoon.json"].map(
      (f) => `Demo.spoon2/${f}`,
    ),
  );
});

test("package stamps $VERSION into the zipped manifest only", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": "" });
  run(dir, ["package"], { VERSION: "1.2.3" });
  const zipped = execFileSync(
    "unzip",
    ["-p", "Demo.spoon2.zip", "Demo.spoon2/spoon.json"],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(JSON.parse(zipped).version, "1.2.3");
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, "spoon.json"), "utf8")).version,
    "0.0.0",
  );
});

test("package replaces an earlier zip instead of adding to it", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js": "",
    "lib/old.js": "",
  });
  run(dir, ["package"], { VERSION: "1.0.0" });
  fs.rmSync(path.join(dir, "lib"), { recursive: true });
  run(dir, ["package"], { VERSION: "1.0.1" });
  assert.deepEqual(entries(dir), [
    "Demo.spoon2/init.js",
    "Demo.spoon2/spoon.json",
  ]);
});

test("package refuses to run without a version", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": "" });
  assert.throws(() => run(dir, ["package"], { VERSION: "" }), /VERSION/);
});
