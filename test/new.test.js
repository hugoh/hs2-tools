const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");

// The parts of `repo-admin repo scaffold --release` output that `new` edits.
const SCAFFOLD = {
  "mise.toml": '[tools]\nhk = "2.14.0"\n',
  "hk.pkl":
    "local linters = new Mapping<String, Step> {\n    ...Base.base\n}\n\nsteps = linters\n",
  ".gitignore": "__pycache__/\n",
  ".github/workflows/ci.yml":
    "jobs:\n  release:\n    needs: ci-gate\n    uses: o/r/.github/workflows/release.yml@abc # v1\n    permissions:\n      contents: write\n      id-token: write\n      attestations: write\n",
  ".github/workflows/pages.yml":
    "steps:\n  - uses: actions/upload-pages-artifact@abc # v3\n    with:\n          path: site\n",
};

function scaffold(t, files = SCAFFOLD) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

const run = (dir, ...args) =>
  execFileSync(process.execPath, [BIN, "new", ...args], {
    cwd: dir,
    stdio: "pipe",
  });
const read = (dir, file) => fs.readFileSync(path.join(dir, file), "utf8");

test("writes the spoon's files with its name and description", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", 'Does "things"');
  assert.deepEqual(JSON.parse(read(dir, "spoon.json")), {
    name: "MyThing",
    author: "Hugo Haas",
    version: "0.0.0",
    description: 'Does "things"',
    minimumHSVersion: "1.0.0-beta.4",
  });
  assert.equal(JSON.parse(read(dir, "package.json")).name, "mything.spoon2");
  assert.match(read(dir, "init.js"), /@namespace MyThing/);
  for (const file of [
    "README.md",
    "smoke.js",
    "test/spoon.test.js",
    "tsconfig.json",
    "biome.json",
    ".rumdl.toml",
  ]) {
    assert.doesNotMatch(read(dir, file), /__[A-Z_]+__/, file);
  }
});

test("adds tests, packaging and docs to the scaffold files", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  assert.match(read(dir, "mise.toml"), /^hk = "2.14.0"$/m);
  for (const task of [
    "[tasks.test]",
    "[tasks.package]",
    "[tasks.pages-build]",
  ]) {
    assert.ok(read(dir, "mise.toml").includes(task), task);
  }
  assert.match(read(dir, "mise.toml"), /MyThing\.spoon2\.zip/);
  assert.match(
    read(dir, "hk.pkl"),
    /\.\.\.Base\.base\n {4}\["tests"\] \{[^}]*mise run test/,
  );
  assert.match(
    read(dir, ".gitignore"),
    /^__pycache__\/\n(.*\n)*node_modules\/\n/,
  );
  assert.match(
    read(dir, ".github/workflows/ci.yml"),
    /release\.yml@abc # v1\n {4}with:\n {6}package-command: mise run package\n {6}package-artifacts: "\*\.spoon2\.zip"\n/,
  );
});

test("copies the shared runtime on install, and keeps the copy out of git", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  assert.equal(
    JSON.parse(read(dir, "package.json")).scripts.postinstall,
    "hs2-spoon vendor",
  );
  assert.match(read(dir, ".gitignore"), /^lib\/vendor\/$/m);
});

// Biome is a tool the Spoon's CI installs (mise), not a dependency of this one.
const BIOME = spawnSync("biome", ["--version"], { encoding: "utf8" });

test("a new spoon's files pass Biome before anything is installed", {
  skip: BIOME.status !== 0 && "biome is not on PATH",
}, (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  assert.ok(!fs.existsSync(path.join(dir, "node_modules")));
  // What hk passes it: no node_modules, as when Biome runs before `npm ci`.
  const result = spawnSync(
    "biome",
    [
      "check",
      "--no-errors-on-unmatched",
      "init.js",
      "smoke.js",
      "test/spoon.test.js",
      "package.json",
      "tsconfig.json",
      "biome.json",
      "spoon.json",
    ],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("pins a published @hugoha/hs2-tools that has the vendor command its postinstall runs", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  const { devDependencies } = JSON.parse(read(dir, "package.json"));
  const pin = devDependencies["@hugoha/hs2-tools"];
  const [, major, minor] = /^(\d+)\.(\d+)\.\d+$/.exec(pin);
  // `hs2-spoon vendor` arrived in 0.3.0.
  assert.ok(Number(major) > 0 || Number(minor) >= 3, pin);
});

test("type-checks every module, including declarations in lib/", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  const { include } = JSON.parse(read(dir, "tsconfig.json"));
  assert.ok(include.includes("lib/**/*.d.ts"));
});

test("gives coding agents the Spoon conventions, and lints in `mise run test`", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  assert.match(read(dir, "CLAUDE.md"), /^# Claude Code\n\n@AGENTS.md\n$/);
  const skill = ".agents/skills/hammerspoon2-spoons/SKILL.md";
  assert.match(
    read(dir, "AGENTS.md"),
    /\(\.agents\/skills\/hammerspoon2-spoons\/SKILL\.md\)/,
  );
  assert.match(read(dir, skill), /^---\nname: hammerspoon2-spoons\n/);
  assert.match(read(dir, skill), /MyThing/);
  for (const file of ["AGENTS.md", "CLAUDE.md", skill]) {
    assert.doesNotMatch(read(dir, file), /__[A-Z_]+__/, file);
  }
  assert.match(read(dir, "mise.toml"), /npx --no hs2-spoon lint\nnpx --no tsc/);
});

test("says to write the lockfile that `mise run test` needs", (t) => {
  assert.match(String(run(scaffold(t), "MyThing", "d")), /npm install/);
});

test("publishes the docs the spoon builds", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  assert.match(read(dir, ".github/workflows/pages.yml"), /path: docs$/m);
});

test("refuses to overwrite an existing spoon", (t) => {
  const dir = scaffold(t, { ...SCAFFOLD, "init.js": "mine" });
  assert.throws(() => run(dir, "MyThing", "d"), /init\.js already exists/);
  assert.equal(read(dir, "init.js"), "mine");
  assert.ok(!fs.existsSync(path.join(dir, "spoon.json")));
});

test("changes nothing when the scaffold is not as expected", (t) => {
  const dir = scaffold(t, { ...SCAFFOLD, "hk.pkl": "different\n" });
  assert.throws(() => run(dir, "MyThing", "d"), /hk\.pkl/);
  assert.equal(read(dir, "mise.toml"), SCAFFOLD["mise.toml"]);
  assert.ok(!fs.existsSync(path.join(dir, "spoon.json")));
});

test("rejects a name that is not a plain identifier, and a missing description", (t) => {
  const dir = scaffold(t);
  assert.throws(() => run(dir, "my-thing", "d"), /usage/);
  assert.throws(() => run(dir, "MyThing"), /usage/);
});

test("adds packaging to the release job without splitting its permissions", (t) => {
  const dir = scaffold(t);
  run(dir, "MyThing", "d");
  const ci = read(dir, ".github/workflows/ci.yml");
  assert.match(ci, /release\.yml@abc # v1\n    with:\n      package-command:/);
  assert.match(
    ci,
    /contents: write\n      id-token: write\n      attestations: write\n$/,
  );
});
