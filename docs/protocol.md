# Engine protocol

The app runs `latty-engine` and the two talk in JSON, one object per line: input on its stdin,
output on its stdout. `t` names the message. The types are in
`crates/latty-engine/src/protocol.rs`; change both together.

```
latty-engine [--cols N] [--rows N] [--cwd DIR] [--integration DIR] [-- COMMAND...]
```

`--integration` is the repository's `integration/` folder. After `--`, a command runs in place of
the shell. Closing stdin hangs up the shell.

## App to engine

| `t` | Fields | What it does |
| --- | --- | --- |
| `key` | `key`, `text?`, `ctrl`, `alt`, `shift`, `meta`, `repeat` | Encodes a key for the running program |
| `paste` | `text` | Pastes, bracketed if the program asked |
| `resize` | `cols`, `rows`, `cw`, `ch` | Sets the grid, and one cell's size in pixels |
| `scroll` | `lines` | Scrolls; positive is toward older output |
| `select` | `phase` (`down`, `move`, `up`), `x`, `y`, `clicks` | Selects; 2 clicks a word, 3 a line |
| `select-all` | | Selects everything |
| `copy` | | Asks for `copied` |
| `colors` | `fg`, `bg`, `palette` (16) | Sets the default colours, `#rrggbb` |
| `running` | | Asks for `running` |
| `jump` | `prompts` | Scrolls to a prompt; -1 is the one before |
| `select-output` | `y` | Selects the output of the command on view row `y` |
| `clear` | | Clears the scrollback, and the screen at a prompt |

## Engine to app

| `t` | Fields | When |
| --- | --- | --- |
| `frame` | below | The screen changed; at most one per 8 ms |
| `title` | `title` | A program set the title |
| `bell` | | BEL |
| `copied` | `text` | In reply to `copy` |
| `running` | `program` | In reply to `running`; null at the shell's prompt |
| `cwd` | `path`, `host` | The shell's folder changed (OSC 7) |
| `prompt` | | A prompt was drawn (OSC 133 A) |
| `command` | `command` | A command started (OSC 133 C) |
| `done` | `code` | It ended (OSC 133 D); `code` may be null |
| `exit` | `code` | The shell exited; the engine is done |

A `frame` has `cols`, `rows`, `full`, `cursor`, `lines`, `scroll` (total rows, first row in view,
rows in view) and, when set, `ink`, `ground`, `selected` and `marks`. `lines` holds every row when
`full`, else the changed ones. Each line is a `y` and `spans`: text `s` at column `x`, `w` cells
wide, with `fg`, `bg`, `b`, `i`, `u`, `st`, `dim` and `sel` left out when unset.
