# hs2-tools

Shared tooling for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon repositories. Add it as a
development dependency; run it from the spoon's directory.

| Command                                | Does                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hs2-spoon new <Name> "<description>"` | Adds the Hammerspoon 2 files to a repository made by `repo-admin repo scaffold --release --pages`                    |
| `hs2-spoon package`                    | Writes `<Name>.spoon2.zip` with `init.js`, `lib/`, `README.md`, `LICENSE` and a `spoon.json` stamped with `$VERSION` |
| `hs2-spoon docs`                       | Writes `docs/index.html` from the JSDoc of the exported object, tagged `@namespace <Name>`, and of any typedefs      |
| `hs2-spoon vendor [--check]`           | Copies the shared runtime into `lib/vendor/hs2-kit.js`; with `--check`, fails if that copy is missing or out of date |

Tests use [hs2-mock](https://github.com/hugoh/hs2-mock).

## The shared runtime

`runtime/hs2-kit.js` holds what Spoons would otherwise each write for themselves. A Spoon does not run from
`node_modules`, and its release zip has none, so it carries a copy in `lib/vendor/`. Make that copy at install time:

```json
"scripts": { "postinstall": "hs2-spoon vendor" }
```

and add `lib/vendor/` to `.gitignore`. Then the version of hs2-tools in `package-lock.json` is the only record of which
kit a Spoon has: a Renovate bump of hs2-tools is tested against the new kit by CI's `npm ci`, and the release build
(which runs `npm ci`) zips the current copy. A checkout needs `npm install` before it is loaded with `hs.spoons.load()`,
as its tests already do. `hs2-spoon new` sets this up.

If you would rather commit the copy, run `hs2-spoon vendor` yourself and `hs2-spoon vendor --check` in the tests.

```js
const {
  createLog,
  applySettings,
  every,
  guard,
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

## Shared configuration

`config/tsconfig.base.json` and `config/biome.base.json` are what `hs2-spoon new` has a Spoon extend, so that the
compiler options and formatting are changed in one place. The Biome one leaves `lib/vendor` alone.
