# hs2-tools

Shared tooling for [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon repositories. Add it as a
development dependency; run it from the spoon's directory.

| Command                                | Does                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hs2-spoon new <Name> "<description>"` | Adds the Hammerspoon 2 files to a repository made by `repo-admin repo scaffold --release --pages`                    |
| `hs2-spoon package`                    | Writes `<Name>.spoon2.zip` with `init.js`, `lib/`, `README.md`, `LICENSE` and a `spoon.json` stamped with `$VERSION` |
| `hs2-spoon docs`                       | Writes `docs/index.html` from the JSDoc of the exported object, tagged `@namespace <Name>`, and of any typedefs      |

Tests use [hs2-mock](https://github.com/hugoh/hs2-mock).
