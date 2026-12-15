const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

/**
 * A method that ends with `return Spoon` has the whole shape of the Spoon as its
 * return type, which TypeDoc spells out in full. Say the Spoon's name instead.
 */
function nameSelfReturns(typedoc, project, spoon) {
  const names = spoon.children.map((child) => child.name);
  const isSpoon = (type) =>
    type?.type === "reflection" &&
    names.every((member) =>
      type.declaration.children?.some((child) => child.name === member),
    );
  for (const member of spoon.children) {
    for (const signature of member.signatures ?? []) {
      if (isSpoon(signature.type)) {
        signature.type = typedoc.ReferenceType.createResolvedReference(
          spoon.name,
          spoon,
          project,
        );
      }
    }
  }
}

const ZENSICAL = "zensical>=0.1.6";

/**
 * The page: variables, methods, then the types they mention, each entry with a
 * highlighted signature and tables for what it takes.
 */
function renderPage(
  typedoc,
  project,
  spoon,
  { description, platform, links, withReadme },
) {
  const { Comment, ReflectionKind } = typedoc;
  const text = (parts) => Comment.combineDisplayParts(parts ?? []).trim();
  const cell = (value) => value.replace(/\s+/g, " ").replaceAll("|", "\\|");
  const documented = project.children.filter((child) => child !== spoon);
  const names = documented.map((child) => child.name).join("|");
  const mentions = new RegExp(`\\b(${names || "(?!)"})\\b`, "g");
  // HTML, because a Markdown code span cannot hold a link.
  const linked = (type) => {
    const html = escapeHtml(String(type).replace(/\s+/g, " "))
      .replaceAll("|", "&#124;")
      .replace(mentions, '<a href="#$1">$1</a>');
    return `<code>${html}</code>`;
  };
  const table = (heading, rows) => {
    const described = rows.some((row) => row.comment?.summary.length);
    const line = (cells) => `| ${cells.join(" | ")} |`;
    const columns = [heading, "Type", ...(described ? ["Description"] : [])];
    return [
      line(columns),
      line(columns.map(() => "---")),
      ...rows.map((row) =>
        line([
          `\`${row.name}\``,
          linked(row.type),
          ...(described ? [cell(text(row.comment?.summary))] : []),
        ]),
      ),
    ].join("\n");
  };
  const block = (source) => `\`\`\`ts\n${source}\n\`\`\``;
  const tags = (comment) =>
    (comment?.blockTags ?? [])
      .filter(({ tag }) => tag !== "@returns")
      .flatMap(({ tag, content }) => [
        `**${tag[1].toUpperCase()}${tag.slice(2)}**`,
        text(content),
      ]);
  const entry = (kind, title, anchor, body) => [
    `### <span class="badge badge-${kind}"></span> ${title} { #${anchor} }`,
    ...body,
    "---",
  ];

  const variable = (member) => {
    const value = member.defaultValue ? ` = ${member.defaultValue}` : "";
    const type = String(member.type);
    return entry("var", member.name, member.name, [
      block(`${spoon.name}.${member.name}: ${type}${value}`),
      type.match(mentions) ? `**Type** ${linked(type)}` : "",
      text(member.comment?.summary),
      ...tags(member.comment),
    ]);
  };
  const method = (member) =>
    member.signatures.flatMap((signature) => {
      const parameters = signature.parameters ?? [];
      const returned = String(signature.type);
      const comment = signature.comment;
      const returns = text(comment?.getTag("@returns")?.content);
      const list = parameters
        .map(
          (p) => `${p.name}${p.flags.isOptional ? "?" : ""}: ${String(p.type)}`,
        )
        .join(", ");
      const shown = ["void", "any"].includes(returned) ? "" : `: ${returned}`;
      return entry("method", `${member.name}()`, member.name, [
        block(`${spoon.name}.${member.name}(${list})${shown}`),
        text(comment?.summary),
        parameters.length ? table("Parameter", parameters) : "",
        returns ? `**Returns** ${linked(returned)} - ${returns}` : "",
        ...tags(comment),
      ]);
    });
  const type = (item) => {
    const properties = item.children ?? item.type?.declaration?.children;
    return entry("type", item.name, item.name, [
      text(item.comment?.summary),
      properties?.length
        ? table("Property", properties)
        : block(`type ${item.name} = ${item.type}`),
    ]);
  };

  const section = (title, members, render) =>
    members.length ? [`## ${title}`, ...members.flatMap(render)] : [];
  const isMethod = (member) => member.kind === ReflectionKind.Function;
  // TypeDoc ends the description with the name given to @namespace.
  const summary = text(spoon.comment?.summary).replace(
    new RegExp(`(^|\\n)\\s*${spoon.name}$`),
    "",
  );
  const parts = [
    // Alone, the page has nothing to navigate to; beside the README it is the API tab.
    withReadme ? "" : "---\nhide:\n  - navigation\n---",
    withReadme ? `# ${spoon.name} API` : `# ${spoon.name}`,
    summary.trim() || description,
    links,
    `!!! info "Hammerspoon 2"\n\n    ${platform}`,
    ...section(
      "Variables",
      spoon.children.filter((member) => !isMethod(member)),
      variable,
    ),
    ...section("Methods", spoon.children.filter(isMethod), method),
    ...section(
      "Types",
      project.children.filter((child) => child !== spoon),
      type,
    ),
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
 * Writes the docs to docs/: the API of the object exported by init.js, which
 * TypeDoc reads from the TypeScript types in JSDoc, and the README if there is one.
 * Zensical builds the site.
 */
async function buildDocs() {
  const typedoc = await import("typedoc");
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
  const platform = `A Spoon for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2). It does not work with Hammerspoon 1.${requires}`;

  const readme = fs.existsSync("README.md")
    ? fs.readFileSync("README.md", "utf8")
    : null;

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hs2-typedoc-"));
  try {
    const tsconfig = path.join(scratch, "tsconfig.json");
    fs.writeFileSync(
      tsconfig,
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          lib: ["ES2022"],
          module: "commonjs",
          types: [],
          allowJs: true,
          noEmit: true,
          skipLibCheck: true,
        },
        files: [path.resolve("init.js")],
      }),
    );
    const app = await typedoc.Application.bootstrapWithPlugins({
      entryPoints: ["init.js"],
      tsconfig,
      skipErrorChecking: true,
      name,
      logLevel: "Warn",
    });
    const project = await app.convert();
    if (!project) throw new Error("TypeDoc could not read init.js");
    // TypeDoc names what `module.exports = X` exports "export=".
    const exported = project.children?.find(
      (child) => child.name === "export=",
    );
    if (!exported?.children?.length) {
      throw new Error(
        `init.js exports nothing to document: tag the exported object with @namespace ${name}`,
      );
    }
    exported.name = name;
    nameSelfReturns(typedoc, project, exported);
    buildSite(
      renderPage(typedoc, project, exported, {
        description: escapeHtml(description),
        platform,
        links,
        withReadme: readme !== null,
      }),
      {
        site_name: name,
        site_description: description,
        ...(url && { repo_url: url, repo_name: repository }),
      },
      readme,
    );
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { buildDocs };
