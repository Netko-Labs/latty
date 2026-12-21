# Engine protocol

The app runs `latty-engine` and the two talk in JSON, one object per line: input on its stdin,
output on its stdout. `t` names the message. The types are in
`crates/latty-engine/src/protocol.rs`; change both together.

```
latty-engine [--cols N] [--rows N] [--cwd DIR] [--integration DIR] [--row-templates] [-- COMMAND...]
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
| `visibility` | `visible` (boolean) | Suspends screen frames for a hidden tab and requests a full screen on return |
| `focus` | `active` (boolean) | Reports a window or selected tab focus change if the program enabled mode 1004 |
| `mouse` | `phase`, `x`, `y`, `ctrl?`, `alt?`, `lines?` | Encodes a pointer or vertical wheel event for a program that requested mouse tracking |
| `find` | `request` (u32), `needle`, `previous?` | Searches the terminal and scrollback, selects the result and replies with `found` |
| `copy-output` | | Copies the most recent completed command's output without replacing a manual selection |
| `copy` | | Asks for `copied` |
| `colors` | `fg`, `bg`, `palette` (16) | Sets the default colours, `#rrggbb` |
| `running` | | Asks for `running` |
| `jump` | `prompts` | Scrolls to a prompt; -1 is the one before |
| `select-output` | `y` | Selects the output of the command on view row `y` |
| `clear` | | Clears the scrollback, and the screen at a prompt |

## Engine to app

| `t` | Fields | When |
| --- | --- | --- |
| `frame` | below | The visible screen changed. The frame clock normally leaves 1/120 second between starts. |
| `title` | `title` | A program set the title |
| `bell` | | BEL |
| `copied` | `text` | In reply to `copy` or `copy-output`, empty when unavailable |
| `found` | `request`, `selected`, `total` | In reply to `find`, with a one-based index from newest to oldest |
| `status` | `id`, `app`, `title`, `message`, `state`, `kind`, `percent` | A program or job reported its state with OSC 7501 |
| `progress` | `state`, `percent` | A progress report from OSC 9;4 |
| `notice` | `title`, `body` | An in-app notification from OSC 9 or OSC 777 |
| `running` | `program` | In reply to `running`; null at the shell's prompt |
| `cwd` | `path`, `host` | The shell's folder changed (OSC 7) |
| `prompt` | | A prompt was drawn (OSC 133 A) |
| `command` | `command` | A command started (OSC 133 C) |
| `done` | `code` | It ended (OSC 133 D); `code` may be null |
| `exit` | `code` | The shell exited; the engine is done |

### Scheduling and flow control

The engine aims for 120 frame starts per second and combines output until
the next deadline. Extraction and writing count against that interval.
Consecutive visible PTY frames share an 8.33 ms schedule. A frame can
start up to a third of an interval early (2.78 ms). It spends its original
slot, so the next slot stays put. After a late wake the clock can recover
up to 1.5 ms on the next frame. It keeps actual starts at
least five eighths of an interval apart (5.21 ms) and resets after a delay
over 3.125 ms. A stall cannot build up credit for a burst of updates.

Hiding the tab clears the schedule. Hidden output and changes caused
solely by app commands use a full interval from the last actual start.
A key that leaves the screen unchanged can receive its echo
immediately after an idle period. Before reporting an exit the engine can
flush one final visible frame.

The reader queues at most 64 messages, each PTY read at most 16 KiB. Parsing starts with
the first read and combines available reads until it reaches 64 KiB, encounters a command
or closure, or runs out of data. A final read can cross the batch threshold. The 1 MiB
limit covers queued PTY output, excluding the batch, kernel buffers and app messages.

On macOS, one screen rewrite often arrives as a series of 1 KiB reads followed
by a shorter tail. If a visible tab's first batch runs out of available bytes
after a read of at least 1 KiB, the frame clock gives the tail up to 0.2 ms
to arrive. The clock uses the later of that deadline and the normal frame
deadline. The reader and VT keep working throughout. A short tail, command
or full batch cancels the extra wait. More output cannot extend it. This
heuristic never decides where a character or escape sequence ends.

The writer delivers terminal replies, keys, mouse input and pastes in order on a separate
thread. The reader keeps draining output while a program echoes a paste. A program that
fails to read its replies can tie up at most 1 MiB of pending automatic replies, counting
payload and message headers. The engine skips any reply that exceeds the remaining budget.
This limit does not apply to typed or pasted input.

### Frame contents

A `frame` has `cols`, `rows`, `full`, `cursor`, `lines`, `scroll` (total rows, first row in view,
rows in view) and, when set, `ink`, `ground`, `selected` `marks` and `mouse`. `lines` holds every row when
`full`, else the changed ones. Each line is a `y` and `spans`: text `s` at column `x`, `w` cells
wide, with `fg`, `bg`, `b`, `i`, `u`, `underline`, `st`, `dim` and `sel` left out when unset.
A single underline sets `u`. Other rules also supply `underline` as `double`, `curly`, `dotted`
or `dashed`. Cell width comes from the terminal. Grapheme clustering (mode 2027) starts on,
including after a terminal reset. An application may change it.

### Reading rows

The engine reads a borrowed row of cells while its render state stays fixed.
It checks the linked libghostty-vt type manifest once and gets field offsets
from that build. It uses the original typed cell iterator when the layout is
unrecognised or a row contains separate grapheme or background data. A
16-entry cache of resolved styles lasts for one row. Selection is applied per
column after lookup. Short strings stay inline when the engine builds spans.
Both paths write the same JSON.

### Row templates

Latty starts the engine with `--row-templates`. Without it the engine always writes complete
span objects. Older engines ignore the option and the app still accepts their frames.

For rows with the same span count, positions, cell widths, colours and flags, a line can
use `{"y":7,"like":0,"texts":["a","界"]}`. The zero-based index points into the current
frame's `lines` array. It must refer to an earlier line with complete spans. The replacement
list supplies one string for every span, in order. A missing reference, chained reference,
invalid source span, wrong length or non-string entry invalidates the referring row.
A fresh frame always carries its own templates. The engine compares up to eight
complete rows and falls back to complete spans on a miss.

## Background tabs

Engines start visible. Only a tab behind another tab receives `visibility` with `visible`
set to false. A window that loses keyboard focus may still be on screen. Keyboard focus
alone does not suspend frames. Hidden engines continue to process all program output,
answer terminal queries and report bells, titles, program activity and shell events.
They also take resizes. They skip extracting and serializing screen frames. Returning to
the tab schedules a full frame with the current dimensions, even if the cursor did not
move. The app can show its last retained screen while that update arrives.

## Pointer and focus

Each frame reports `mouse` as `button` or `any` while tracking. Absence restores local selection
and scrolling. The phases are `down`, `move`, `up`, `hover` and `wheel`. Offsets are relative
to the grid in pixels using the cell size sent with `resize`. The terminal encoder chooses
the program's active reporting format. Only `any` takes hover. Shift at press time keeps the
entire drag local. Wheel messages carry vertical `lines` at the last known grid position.
Modifiers default to false and the delta to zero. The app reports focus changes for the active
tab and window. The engine sends terminal focus sequences only while the program requests them.

## Search and command boundaries

A literal search starts at the newest result. Repeating it advances toward older results,
or newer when `previous` is true. It wraps in both directions. An empty needle releases the
tracked search. No match, an empty string or more than 1,024 UTF-8 bytes returns zero for both
counts. The app matches replies by request number and discards superseded replies. Closing
search clears its highlight but preserves a newer manual selection.

The shell marks prompts (OSC 133 A), the start of command output (C) and completion (D).
Tracked positions follow wrapping, scrolling and resizing. `select-output` uses the prompt row
under the pointer. `copy-output` targets the last completed command on the normal screen.
An unavailable command or an evicted start produces an empty reply. The app writes to the
clipboard only after a user action with a nonempty result.

## In-app activity

A status carries an empty root ID or a slash-separated job path. `state` is `idle`, `working`,
`blocked`, `done`, `error` or `clear`. A blocked report may give `kind` as `permission`, `auth`
or `question`, otherwise it is null. `percent` is 0–100 or null. A child inherits its nearest
ancestor's app name when absent. Clearing a path removes its descendants as well. Progress
messages have a separate slot and state `working`, `paused`, `error` or `clear`.

A `command` starts a running indicator even if the process never reports progress.
A program's own report takes precedence over the indicator. A quick successful result
can disappear without marking a background tab unread.

The app keeps up to 256 entries per tab. It strips control and direction characters from
program text. A notice, error, finished task, pause or request can mark a background tab
unread. An identical job report refreshes its place in the list without bringing back
an acknowledged alert. Separate command results, bells and notices can each mark a tab
unread even when their text matches. Jump to latest unread uses the newest unresolved alert
across all tabs. Clearing one job preserves the order of the remaining alerts. A prompt clears
unfinished job state. Marking read dismisses finished items and notices while leaving live
jobs in place. The tab identity comes from Latty. Program output
cannot approve a request, open a link, send input or trigger a system notification.

### Reporting from a program

[This small example](../scripts/demo/activity.ts) emits OSC 7501 status records and waits
for a reply on its own stdin. Use stable job IDs, send a complete replacement for each update,
and encode the message in Base64. A program can clear its state before exiting. For example,
run the following lines together inside one process.

```sh
printf '\033]7501;state=working:progress=50:app=example\007'
printf '\033]7501;id=tests:state=blocked:kind=question:msg=Q29udGludWU/\007'
printf '\033]7501;state=clear\007'
```

See the [status reference](https://www.superlogical.com/rex/docs/build/program-status)
for the wire format. A terminal may ignore these sequences. Always print the actual question
in the terminal and read the answer in the program.
