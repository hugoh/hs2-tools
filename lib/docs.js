const fs = require("node:fs");

const STYLE = `
  :root { --fg: #1a1a1a; --muted: #6b7280; --bg: #fff; --accent: #2563eb; --border: #e5e7eb; --code-bg: #f6f7f9; }
  @media (prefers-color-scheme: dark) {
    :root { --fg: #e5e7eb; --muted: #9ca3af; --bg: #111; --accent: #60a5fa; --border: #374151; --code-bg: #1a1d23; }
  }
  body { font: 16px/1.6 system-ui, sans-serif; color: var(--fg); background: var(--bg);
         max-width: 860px; margin: 0 auto; padding: 2rem 1rem; }
  a { color: var(--accent); overflow-wrap: anywhere; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .875em; background: var(--code-bg);
         border: 1px solid var(--border); border-radius: 4px; padding: .05em .3em; }
  h2 { margin-top: 2.5rem; border-bottom: 1px solid var(--border); }
  table { border-collapse: collapse; }
  th, td { border: 1px solid var(--border); padding: .25rem .6rem; text-align: left; }
  dd p { margin-top: 0; }
`;

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

/**
 * Writes docs/index.html from the JSDoc of the object exported by init.js, which
 * must be tagged `@namespace <spoon name>`, and of any typedefs.
 */
async function buildDocs() {
  const jsdoc2md = require("jsdoc-to-markdown");
  const { marked } = require("marked");
  const { name, description, minimumHSVersion } = JSON.parse(
    fs.readFileSync("spoon.json", "utf8"),
  );
  const all = await jsdoc2md.getTemplateData({
    files: ["init.js"],
    "no-cache": true,
  });
  if (!all.some((d) => d.kind === "namespace" && d.name === name)) {
    throw new Error(`init.js has no object tagged @namespace ${name}`);
  }
  const data = all.filter(
    (d) => d.name === name || d.memberof === name || d.kind === "typedef",
  );
  const body = marked.parse(await jsdoc2md.render({ data, "no-cache": true }));
  const repository = process.env.GITHUB_REPOSITORY;
  const url = repository && `https://github.com/${repository}`;
  const links = url
    ? `<p><a href="${url}">GitHub</a> · <a href="${url}/releases/latest">Latest release</a></p>`
    : "";
  const requires = minimumHSVersion
    ? ` Requires ${escapeHtml(minimumHSVersion)} or later.`
    : "";
  const platform = `<p><strong>A Spoon for <a href="https://github.com/Hammerspoon/Hammerspoon2">Hammerspoon 2</a>.</strong> It does not work with Hammerspoon 1.${requires}</p>`;
  fs.mkdirSync("docs", { recursive: true });
  fs.writeFileSync(
    "docs/index.html",
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} — Hammerspoon 2 Spoon</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${name}</h1>
<p>${escapeHtml(description)}</p>
${platform}
${links}
${body}
</body>
</html>
`,
  );
}

module.exports = { buildDocs };
