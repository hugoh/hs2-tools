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

/**
 * Writes the API docs of the object exported by init.js to docs/, with TypeDoc,
 * which reads TypeScript types in JSDoc. The index page says what the Spoon is.
 */
async function buildDocs() {
  const typedoc = await import("typedoc");
  const { name, description, minimumHSVersion } = JSON.parse(
    fs.readFileSync("spoon.json", "utf8"),
  );
  const repository = process.env.GITHUB_REPOSITORY;
  const url = repository && `https://github.com/${repository}`;
  const links = url
    ? `<p><a href="${url}">GitHub</a> · <a href="${url}/releases/latest">Latest release</a></p>`
    : "";
  const requires = minimumHSVersion
    ? ` Requires ${escapeHtml(minimumHSVersion)} or later.`
    : "";
  const platform = `<p><strong>A Spoon for <a href="https://github.com/Hammerspoon/Hammerspoon2">Hammerspoon 2</a>.</strong> It does not work with Hammerspoon 1.${requires}</p>`;

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hs2-docs-"));
  try {
    const readme = path.join(scratch, "README.md");
    fs.writeFileSync(
      readme,
      `<p>${escapeHtml(description)}</p>\n\n${platform}\n\n${links}\n`,
    );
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
      readme,
      out: "docs",
      hideGenerator: true,
      disableSources: true,
      githubPages: false,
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
    fs.rmSync("docs", { recursive: true, force: true });
    await app.generateDocs(project, "docs");
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { buildDocs };
