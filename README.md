# @hugoha/hs2-tools

Shared tooling for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon repositories. Add it as a
development dependency; run it from the spoon's directory.

| Command                                | Does                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hs2-spoon new <Name> "<description>"` | Adds the Hammerspoon 2 files to a repository made by `repo-admin repo scaffold --release --pages`                    |
| `hs2-spoon package`                    | Writes `<Name>.spoon2.zip` with `init.js`, `init.d.ts`, `lib/`, `README.md`, `LICENSE` and a `spoon.json` stamped with `$VERSION` |
| `hs2-spoon lint`                       | Checks `spoon.json` and that `init.js` is structured the way Hammerspoon 2 expects (see below)                       |
| `hs2-spoon docs`                       | Writes the docs to `docs/`: the README as the home page, and at `/api/` the API, which the TypeScript compiler reads from init.js's JSDoc and types (Zensical builds the site; needs `uv`) |
| `hs2-spoon vendor [--check]`           | Copies the shared runtime into `lib/vendor/hs2-kit.js`; with `--check`, fails if that copy is missing or out of date |

Without a `README.md`, the API is the whole site. With one, the README is the home page and the API is a second page, with
both in the navigation. The site and its pages are titled `<Name>.spoon2`, and so is a README whose heading is just
`# <Name>`; code samples keep the bare name. The build is strict, so a README with a broken link fails it. Link to the
API as `https://<site>/api/`, which also works from GitHub.

`docs` documents the object that init.js exports, which must be tagged `@namespace <Name>`: TypeScript then treats its
members as a namespace's, and each gets its own entry. The API is read with this package's own TypeScript 6, because
TypeScript 7 has no JavaScript compiler API yet; a Spoon's own `typescript` is not touched.

Tests use [hs2-mock](https://github.com/hugoh/hs2-mock).

## Types

`hs2-spoon package` builds `init.d.ts` from init.js's JSDoc with the Spoon's own TypeScript (7: version 6 reads
`module.exports = X` as a list of named exports), and ships it with a `.d.ts` for each file init.js requires. It gives
configs written in TypeScript the Spoon's settings, methods and actions: with `Spoons/*/init.d.ts` in the config's
`tsconfig.json`, `hs.spoons.load("Name")`, `hs.spoons.use("Name", { config })` and `hs.spoons.Name` are all typed. The
file ends with a `declare global` block that adds the Spoon to Hammerspoon 2's `HSSpoons` interface, so it needs
declarations from a Hammerspoon 2 that has `HSSpoonOf`. Nothing is type-checked: `tsc` in the Spoon's tests does that.

- Describe a setting with `@type {...}` and a method with `@param` and `@returns`, as the docs read them too.
- A method that returns the Spoon is typed as the Spoon's shape once, then `any`: `start().stop()` works, and what
  follows is not checked. Write `@returns {typeof Name}` to type it fully.
- A type named in a public comment has to be one the declarations can see: not a global from `lib/types.d.ts`, which
  does not ship as a global. Inline it, or import it by `import("./lib/x.js").T`.

## Lint

`hs2-spoon lint` fails with a list of `file:line` problems. It checks that:

- `spoon.json` has a non-empty `name`, `author`, `version` and `description`, and that `minimumHSVersion`, if present, is a
  version: what `hs.spoons.load()` insists on.
- `init.js` sets `module.exports` once, at the top level, to an object literal (or a variable holding one), and exports
  nothing `spoon.json` supplies (`name`, `author`, `version`, `description`).
- `init`, `start`, `stop` and `shutdown` are functions, and a Spoon with `start()` has a `stop()`.
- each `bindings` action is a function or has `pressed`, `released` or `repeat`, and `defaultHotkeys` only suggests keys
  for actions that exist.
- nothing starts when `init.js` loads: a top-level `hs.timer.doEvery()`, `hs.hotkey.bind()`, `hs.*.new()`, `.on()`, `.watch()`,
  `.start()` and the like belong in `start()`.

It is a heuristic read of the syntax, not a type check: `tsc` and the tests still do that.

## The shared runtime

`runtime/hs2-kit.js` holds what Spoons would otherwise each write for themselves. A Spoon does not run from
`node_modules`, and its release zip has none, so it carries a copy in `lib/vendor/`. Make that copy at install time:

```json
"scripts": { "postinstall": "hs2-spoon vendor" }
```

and add `lib/vendor/` to `.gitignore`. Then the version of @hugoha/hs2-tools in `package-lock.json` is the only record of which
kit a Spoon has: a Renovate bump of @hugoha/hs2-tools is tested against the new kit by CI's `npm ci`, and the release build
(which runs `npm ci`) zips the current copy. A checkout needs `npm install` before it is loaded with `hs.spoons.load()`,
as its tests already do. `hs2-spoon new` sets this up.

If you would rather commit the copy, run `hs2-spoon vendor` yourself and `hs2-spoon vendor --check` in the tests.

```js
const {
  createLog,
  applySettings,
  every,
  guard,
  createMenuBarItem,
} = require("./lib/vendor/hs2-kit.js");

const log = createLog(name, { debug: () => Spoon.verbose });
// configure(options) { return applySettings(Spoon, SETTINGS, options, name); }
const timer = every(15, refresh, (error) =>
  log.error(`refresh failed: ${error}`),
);
```

- `createLog(name, { debug })`: `debug`, `info`, `warn` and `error`, each prefixed with `[name]`.
- `applySettings(target, allowed, options, name)`: for `configure()`. An unknown name throws, and nothing is set.
- `guard(fn, onError)`: `fn`, but a throw goes to `onError`; for a callback that is also called directly.
- `every(interval, fn, onError)`: a repeating timer that a throw in `fn` does not stop, as Hammerspoon 2 would.
- `createMenuBarItem(autosaveName, setup)`: a menu bar item made once, hidden, with `item()`, `show()`, `hide()`, `destroy()` and `visible`. A hidden
  item keeps its place in the menu bar, so a Spoon shows and hides one instead of destroying and recreating it.
  macOS saves the position under `autosaveName`: use the Spoon's name, with a suffix for each item if there are several.
  It needs Hammerspoon 2 2.0.0, and an hs2-mock with its types.

## Shared configuration

`config/tsconfig.base.json` holds the compiler options that `hs2-spoon new` has a Spoon's `tsconfig.json` extend, so they
are changed in one place. Biome is not shared this way: it runs (in hk) before `npm ci`, and a `biome.json` that
extends a file in `node_modules` fails there, so each Spoon's `biome.json` is a copy that leaves `lib/vendor` alone.

## Renovate

`default.json` is the whole Renovate config of a Spoon: `{ "extends": ["github>hugoh/hs2-tools"] }`, which `hs2-spoon new`
writes. It builds on `github>hugoh/renovate-config` and types a bump of `@hugoha/hs2-tools` as `fix`. A Spoon's release zip carries
the runtime that @hugoha/hs2-tools copies in on `npm install`, so a new @hugoha/hs2-tools changes what ships; as a `devDependency` it would
otherwise be `chore`, which releases nothing. `hs2-mock` and `typescript` only run the tests and stay `chore`.
