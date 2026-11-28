# hs2-tools

Shared tooling for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon repositories. Add it as a
development dependency; run it from the spoon's directory.

| Command             | Does                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hs2-spoon package` | Writes `<Name>.spoon2.zip` with `init.js`, `lib/`, `README.md`, `LICENSE` and a `spoon.json` stamped with `$VERSION` |
| `hs2-spoon docs`    | Writes `docs/index.html` from the JSDoc of the exported object, tagged `@namespace <Name>`, and of any typedefs      |
| `hs2-spoon sync`    | Copies the shared `lib/log.js` into the spoon; with `--check`, fails if it differs                                   |

Tests use [hs2-mock](https://github.com/hugoh/hs2-mock).
