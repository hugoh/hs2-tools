const fs = require("node:fs");
const path = require("node:path");

const OVERLAY = path.join(__dirname, "..", "overlay");

/** Files the overlay creates, by template. */
const CREATED = {
  "spoon.json": "spoon.json.tmpl",
  "package.json": "package.json.tmpl",
  "tsconfig.json": "tsconfig.json.tmpl",
  "biome.json": "biome.json.tmpl",
  ".renovaterc.json": "renovaterc.json.tmpl",
  ".rumdl.toml": "rumdl.toml.tmpl",
  "init.js": "init.js.tmpl",
  "smoke.js": "smoke.js.tmpl",
  "README.md": "README.md.tmpl",
  "test/spoon.test.js": "spec.js.tmpl",
  "AGENTS.md": "AGENTS.md.tmpl",
  "CLAUDE.md": "CLAUDE.md.tmpl",
  ".agents/skills/hammerspoon2-spoons/SKILL.md":
    "skills/hammerspoon2-spoons.SKILL.md.tmpl",
};

const REPLACED = ["biome.json", ".renovaterc.json"];

const IGNORED = [
  "node_modules/",
  "docs/",
  "lib/vendor/",
  "*.spoon2.zip",
  ".rumdl_cache/",
  ".ryl_cache/",
];

const HK_TESTS = `    ["tests"] {
        check = "mise run test"
        profiles = List("ci")
    }
`;

const RELEASE_PACKAGE = `    with:
      package-command: mise run package
      package-artifacts: "*.spoon2.zip"
`;

function replace(file, text, anchor, replacement) {
  if (!text.includes(anchor))
    throw new Error(`${file} is not as scaffolded: no '${anchor.trim()}'`);
  return text.replace(anchor, () => replacement);
}

const insertAfter = (file, text, anchor, addition) =>
  replace(file, text, anchor, anchor + addition);

/**
 * Adds the Hammerspoon 2 files to a repository made by
 * `repo-admin repo scaffold --release --pages`. Nothing is written unless all of it can be.
 * @param {string} name
 * @param {string} description
 */
function newSpoon(name, description) {
  const values = {
    __NAME__: name,
    __PACKAGE__: `${name.toLowerCase()}.spoon2`,
    __DESCRIPTION_JSON__: JSON.stringify(description),
    __DESCRIPTION__: description.replace(/\.$/, ""),
  };
  const render = (template) =>
    fs
      .readFileSync(path.join(OVERLAY, template), "utf8")
      .replace(/__[A-Z_]+?__/g, (key) => values[key] ?? key);
  const existing = (file) => fs.readFileSync(file, "utf8");

  const writes = new Map();
  for (const [file, template] of Object.entries(CREATED)) {
    // The scaffold writes its own of these, which this one replaces.
    if (!REPLACED.includes(file) && fs.existsSync(file))
      throw new Error(`${file} already exists`);
    writes.set(file, render(template));
  }
  writes.set("mise.toml", existing("mise.toml") + render("mise.toml.tmpl"));
  writes.set(
    "hk.pkl",
    insertAfter("hk.pkl", existing("hk.pkl"), "    ...Base.base\n", HK_TESTS),
  );
  writes.set(".gitignore", `${existing(".gitignore")}${IGNORED.join("\n")}\n`);
  const ci = ".github/workflows/ci.yml";
  const workflow = existing(ci);
  const uses = workflow.match(/^ +uses: \S+\/release\.yml@.*\n/m)?.[0];
  writes.set(
    ci,
    insertAfter(ci, workflow, uses ?? "uses: …/release.yml\n", RELEASE_PACKAGE),
  );

  const pages = ".github/workflows/pages.yml";
  writes.set(
    pages,
    replace(pages, existing(pages), "path: site\n", "path: docs\n"),
  );

  for (const [file, content] of writes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

module.exports = { newSpoon };
