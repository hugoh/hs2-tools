const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const preset = () =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "default.json"), "utf8"));

test("the preset builds on the shared Renovate config from renovate-config", () => {
  assert.deepEqual(preset().extends, ["github>hugoh/renovate-config"]);
});

test("a bump of hs2-tools is a fix, so that it releases the Spoon that ships its runtime", () => {
  const rules = preset().packageRules.filter(
    (rule) => rule.semanticCommitType === "fix",
  );
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0].matchManagers, ["npm"]);
  assert.deepEqual(rules[0].matchDepNames, ["@hugoha/hs2-tools"]);
});

test("nothing else is a fix: test tooling never ships", () => {
  const typed = preset().packageRules.filter(
    (rule) => rule.semanticCommitType !== undefined,
  );
  assert.equal(typed.length, 1);
});

test("this repo uses the preset from renovate-config, not its own default.json", () => {
  const own = JSON.parse(
    fs.readFileSync(path.join(ROOT, ".renovaterc.json"), "utf8"),
  );
  assert.deepEqual(own.extends, ["github>hugoh/renovate-config"]);
});

test("hs2-spoon new gives a Spoon the preset as its whole Renovate config", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const files = {
    "mise.toml": '[tools]\nhk = "2.14.0"\n',
    "hk.pkl":
      "local linters = new Mapping<String, Step> {\n    ...Base.base\n}\n\nsteps = linters\n",
    ".gitignore": "__pycache__/\n",
    ".github/workflows/ci.yml":
      "jobs:\n  release:\n    needs: ci-gate\n    uses: o/r/.github/workflows/release.yml@abc # v1\n    permissions:\n      contents: write\n",
    ".github/workflows/pages.yml":
      "steps:\n  - uses: actions/upload-pages-artifact@abc # v3\n    with:\n          path: site\n",
    // What the scaffold writes, which `new` replaces.
    ".renovaterc.json": '{"extends": ["github>hugoh/renovate-config"]}\n',
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  execFileSync(
    process.execPath,
    [path.join(ROOT, "bin", "hs2-spoon.js"), "new", "MyThing", "d"],
    { cwd: dir, stdio: "pipe" },
  );
  const written = JSON.parse(
    fs.readFileSync(path.join(dir, ".renovaterc.json"), "utf8"),
  );
  assert.deepEqual(written.extends, ["github>hugoh/hs2-tools"]);
});
