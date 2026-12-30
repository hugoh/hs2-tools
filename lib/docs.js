const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { extractApi } = require("./extract.js");

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

/** What the docs call the Spoon; code keeps the bare name. */
const title = (name) => `${name}.spoon2`;

/** The README, with a heading that is only the Spoon's name turned into its title. */
const titleReadme = (readme, name) =>
  readme.replace(new RegExp(`^# ${name}[ \\t]*$`, "m"), `# ${title(name)}`);

const ZENSICAL = "zensical>=0.1.6";

/**
 * The page: variables, methods, then the types they mention, each entry with a
 * signature and tables for what it takes.
 * @param {string} name the Spoon's name
 * @param {import("./extract.js").Api} api
 */
function renderPage(name, api, { description, platform, links, withReadme }) {
  const cell = (value) => value.replace(/\s+/g, " ").replaceAll("|", "\\|");
  const mentioned = api.types.map((item) => item.name).join("|");
  const mentions = new RegExp(`\\b(${mentioned || "(?!)"})\\b`, "g");
  // HTML, because a Markdown code span cannot hold a link.
  const linked = (type) => {
    const html = escapeHtml(type.replace(/\s+/g, " "))
      .replaceAll("|", "&#124;")
      .replace(mentions, '<a href="#$1">$1</a>');
    return `<code>${html}</code>`;
  };
  const table = (heading, rows) => {
    const described = rows.some((row) => row.summary);
    const line = (cells) => `| ${cells.join(" | ")} |`;
    const columns = [heading, "Type", ...(described ? ["Description"] : [])];
    return [
      line(columns),
      line(columns.map(() => "---")),
      ...rows.map((row) =>
        line([
          `\`${row.name}\``,
          linked(row.type),
          ...(described ? [cell(row.summary)] : []),
        ]),
      ),
    ].join("\n");
  };
  const block = (source) => `\`\`\`ts\n${source}\n\`\`\``;
  const tags = (member) =>
    member.tags.flatMap(({ tag, content }) => [
      `**${tag[1].toUpperCase()}${tag.slice(2)}**`,
      content,
    ]);
  const entry = (kind, label, anchor, body) => [
    `### <span class="badge badge-${kind}"></span> ${label} { #${anchor} }`,
    ...body,
    "---",
  ];

  const variable = (member) => {
    const value = member.defaultValue ? ` = ${member.defaultValue}` : "";
    return entry("var", member.name, member.name, [
      block(`${name}.${member.name}: ${member.type}${value}`),
      member.type.match(mentions) ? `**Type** ${linked(member.type)}` : "",
      member.summary,
      ...tags(member),
    ]);
  };
  const method = (member) => {
    const list = member.parameters
      .map((p) => `${p.name}${p.optional ? "?" : ""}: ${p.type}`)
      .join(", ");
    const shown = ["void", "any"].includes(member.type)
      ? ""
      : `: ${member.type}`;
    return entry("method", `${member.name}()`, member.name, [
      block(`${name}.${member.name}(${list})${shown}`),
      member.summary,
      member.parameters.length ? table("Parameter", member.parameters) : "",
      member.returns
        ? `**Returns** ${linked(member.type)} - ${member.returns}`
        : "",
      ...tags(member),
    ]);
  };
  const type = (item) =>
    entry("type", item.name, item.name, [
      item.summary,
      item.properties.length
        ? table("Property", item.properties)
        : block(`type ${item.name} = ${item.alias}`),
    ]);

  const section = (heading, members, render) =>
    members.length ? [`## ${heading}`, ...members.flatMap(render)] : [];
  const parts = [
    // Alone, the page has nothing to navigate to; beside the README it is the API tab.
    withReadme ? "" : "---\nhide:\n  - navigation\n---",
    withReadme ? `# ${title(name)} API` : `# ${title(name)}`,
    api.summary || description,
    links,
    `!!! info "Hammerspoon 2"\n\n    ${platform}`,
    ...section(
      "Variables",
      api.members.filter((member) => !member.method),
      variable,
    ),
    ...section(
      "Methods",
      api.members.filter((member) => member.method),
      method,
    ),
    ...section("Types", api.types, type),
  ];
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}

/** The coloured kind label of an entry, in its heading and in the contents. */
const BADGES = `
.badge {
  display: inline-block;
  margin-right: 0.4em;
  padding: 0 0.35em;
  border-radius: 0.2rem;
  font: 600 0.7em/1.6 var(--md-code-font-family, monospace);
  vertical-align: middle;
}
${Object.entries({ var: "#3b82f6", method: "#8b5cf6", type: "#10b981" })
  .map(
    ([kind, color]) => `
.badge-${kind} { color: ${color}; background: ${color}1f; }
.badge-${kind}::after { content: "${kind === "method" ? "meth" : kind}"; }`,
  )
  .join("")}
`;

/** The README, then the API. */
const NAV = 'nav = [{ "Overview" = "index.md" }, { "API" = "api.md" }]';

/** Light and dark follow the system, with a button to switch. */
const THEME = `
[project.theme]
features = ["content.code.copy", "toc.follow"]

[[project.theme.palette]]
media = "(prefers-color-scheme: light)"
scheme = "default"
toggle.icon = "lucide/sun"
toggle.name = "Switch to dark mode"

[[project.theme.palette]]
media = "(prefers-color-scheme: dark)"
scheme = "slate"
toggle.icon = "lucide/moon"
toggle.name = "Switch to light mode"
`;

/**
 * Builds the site with Zensical, then replaces docs/ with it: the page alone, or,
 * given the Spoon's README, the README as the home page and the page at /api/.
 * @param {string} page the API page
 * @param {Record<string, unknown>} settings
 * @param {string | null} readme
 */
function buildSite(page, settings, readme) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "hs2-docs-"));
  try {
    fs.mkdirSync(path.join(work, "src"));
    fs.writeFileSync(path.join(work, "src", "index.md"), readme ?? page);
    if (readme) fs.writeFileSync(path.join(work, "src", "api.md"), page);
    fs.writeFileSync(path.join(work, "src", "badges.css"), BADGES);
    // JSON strings are valid TOML strings.
    const toml = Object.entries({
      ...settings,
      docs_dir: "src",
      site_dir: "site",
      extra_css: ["badges.css"],
    }).map(([key, value]) => `${key} = ${JSON.stringify(value)}`);
    fs.writeFileSync(
      path.join(work, "zensical.toml"),
      `[project]\n${toml.join("\n")}\n${readme ? `${NAV}\n` : ""}${THEME}`,
    );
    execFileSync(
      "uvx",
      ["--from", ZENSICAL, "zensical", "build", "--clean", "--strict"],
      { cwd: work, stdio: "inherit" },
    );
    fs.rmSync("docs", { recursive: true, force: true });
    fs.cpSync(path.join(work, "site"), "docs", { recursive: true });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Writes the docs to docs/: the API of the object exported by init.js, which the
 * TypeScript compiler reads from the JSDoc and the TypeScript types in it, and the
 * README if there is one.
 * Zensical builds the site.
 */
function buildDocs() {
  const { name, description, minimumHSVersion } = JSON.parse(
    fs.readFileSync("spoon.json", "utf8"),
  );
  const repository = process.env.GITHUB_REPOSITORY;
  const url = repository && `https://github.com/${repository}`;
  const links =
    url && `[GitHub](${url}) · [Latest release](${url}/releases/latest)`;
  const requires = minimumHSVersion
    ? ` Requires ${escapeHtml(minimumHSVersion)} or later.`
    : "";
  const platform = `A Spoon for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2).${requires}`;

  const readme = fs.existsSync("README.md")
    ? titleReadme(fs.readFileSync("README.md", "utf8"), name)
    : null;

  buildSite(
    renderPage(name, extractApi("init.js", name), {
      description: escapeHtml(description),
      platform,
      links,
      withReadme: readme !== null,
    }),
    {
      site_name: title(name),
      site_description: description,
      ...(url && { repo_url: url, repo_name: repository }),
    },
    readme,
  );
}

module.exports = { buildDocs };
