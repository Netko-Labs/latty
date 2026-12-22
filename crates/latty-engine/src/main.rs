//! latty-engine: the engine behind Latty. It runs the person's
//! shell on a PTY, keeps the terminal's state in libghostty-vt (Ghostty's
//! terminal core: escape sequences, scrollback, reflow, key encoding), and
//! streams what to draw to the app as JSON lines on stdout. The app draws it
//! and sends input back on stdin (docs/protocol.md). Rust keeps the terminal; TypeScript draws it.
//!
//! Usage: `latty-engine [--cols N] [--rows N] [--cwd DIR] [--integration DIR] [--row-templates] [-- COMMAND...]`
//! (`--integration`: the shell integration's scripts, integration.rs; after
//! `--`, a command to run in place of the shell: an app whose desktop entry
//! says `Terminal=true`).

mod frame;
mod ghostty;
mod hooks;
mod inbox;
mod integration;
mod keys;
mod marks;
mod pace;
mod protocol;
mod pty;
mod selection;
mod vt;

use std::io::{BufRead, Write};
use std::sync::mpsc;
use std::time::Instant;

use protocol::{Input, Output};

/// What the main loop hears.
pub(crate) enum Message {
    Output(Vec<u8>),
    Closed,
    Input(Input),
    /// The app went away (stdin closed).
    Gone,
}

struct Options {
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    integration: Option<String>,
    row_templates: bool,
    /// What runs in place of the shell (after `--`); empty for the shell.
    command: Vec<String>,
}

fn options() -> Options {
    let mut options = Options {
        cols: 80,
        rows: 24,
        cwd: None,
        integration: None,
        row_templates: false,
        command: Vec::new(),
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--cols" => options.cols = args.next().and_then(|v| v.parse().ok()).unwrap_or(80),
            "--rows" => options.rows = args.next().and_then(|v| v.parse().ok()).unwrap_or(24),
            "--cwd" => options.cwd = args.next(),
            "--integration" => options.integration = args.next(),
            "--row-templates" => options.row_templates = true,
            "--" => {
                options.command = args.collect();
                break;
            }
            _ => {}
        }
    }
    options
}

fn send(out: &mut impl Write, message: &Output) {
    if let Ok(line) = serde_json::to_string(message) {
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

fn main() {
    let options = options();
    // The PTY first, while this is the only thread (fork).
    let pty = match pty::Pty::spawn(
        options.cols,
        options.rows,
        options.cwd.as_deref(),
        options.integration.as_deref(),
        &options.command,
    ) {
        Ok(pty) => pty,
        Err(error) => {
            eprintln!("latty-engine: could not start the shell: {error}");
            std::process::exit(1);
        }
    };
    let mut vt = match vt::Vt::new(options.cols, options.rows, pty.fd()) {
        Ok(vt) => vt,
        Err(error) => {
            eprintln!("latty-engine: {error}");
            std::process::exit(1);
        }
    };
    let (tx, mut inbox) = inbox::Inbox::open();
    if let Err(error) = pty
        .start_writer(&mut vt.hooks.writer)
        .and_then(|_| pty.read_into(tx.clone()))
    {
        eprintln!("latty-engine: {error}");
        std::process::exit(1);
    }
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            match serde_json::from_str::<Input>(&line) {
                Ok(input) => {
                    if tx.send(Message::Input(input)).is_err() {
                        return;
                    }
                }
                Err(error) => eprintln!("latty-engine: ignoring a bad line: {error}"),
            }
        }
        let _ = tx.send(Message::Gone);
    });

    let mut out = std::io::stdout().lock();
    let send_frame = |out: &mut std::io::StdoutLock<'_>, mut frame: protocol::Frame| {
        if options.row_templates {
            frame.share_row_styles();
        }
        send(out, &Output::Frame(frame));
    };
    let mut pace = pace::Pace::new(Instant::now());
    let mut visible = true;
    let mut force = true;
    loop {
        match inbox.next(pace.wait(Instant::now())) {
            Ok(Message::Output(bytes)) => {
                let may_continue = inbox.feed(&mut vt, &bytes);
                pace.output((visible && may_continue).then(Instant::now));
                // The folder and the command's steps go at once, ahead of the frame that shows them.
                for message in vt.take_outbox() {
                    send(&mut out, &message);
                }
            }
            Ok(Message::Input(input)) => {
                pace.input();
                match input {
                    Input::Key {
                        key,
                        text,
                        ctrl,
                        alt,
                        shift,
                        meta,
                        repeat,
                    } => vt.key(&key, text.as_deref(), ctrl, alt, shift, meta, repeat),
                    Input::Paste { text } => vt.paste(&text),
                    Input::Resize { cols, rows, cw, ch } => {
                        vt.resize(cols, rows, cw, ch);
                        pty.resize(cols, rows, cw, ch);
                        force = true;
                    }
                    Input::Scroll { lines } => vt.scroll(lines),
                    Input::Select {
                        phase,
                        x,
                        y,
                        clicks,
                    } => vt.select(phase, x, y, clicks),
                    Input::Visibility { visible: next } => {
                        // The PTY runs continuously. Rebuild once after omitted frames, including
                        // any colour, size or scrollback changes made in the meantime.
                        force |= next && !visible;
                        visible = next;
                        if !next {
                            pace.hide();
                        }
                    }
                    Input::Focus { active } => vt.focus(active),
                    Input::Mouse(event) => vt.mouse(event),
                    Input::SelectAll => vt.select_all(),
                    Input::Find {
                        request,
                        needle,
                        previous,
                    } => {
                        let (selected, total) = vt.find(&needle, previous);
                        send(
                            &mut out,
                            &Output::Found {
                                request,
                                selected,
                                total,
                            },
                        );
                    }
                    Input::CopyOutput => send(
                        &mut out,
                        &Output::Copied {
                            text: vt.copy_output(),
                        },
                    ),
                    Input::Copy => send(&mut out, &Output::Copied { text: vt.copy() }),
                    Input::Colors { fg, bg, palette } => {
                        vt.set_colors(&fg, &bg, &palette);
                        force = true;
                    }
                    Input::Running => send(
                        &mut out,
                        &Output::Running {
                            program: pty.foreground(),
                        },
                    ),
                    Input::Jump { prompts } => vt.jump(prompts),
                    Input::SelectOutput { y } => vt.select_output(y),
                    Input::Clear => {
                        vt.clear();
                        force = true;
                    }
                }
            }
            Ok(Message::Closed) => {
                if visible && let Some(frame) = vt.frame(force) {
                    send_frame(&mut out, frame);
                }
                send(
                    &mut out,
                    &Output::Exit {
                        code: pty::exit_code(pty.child),
                    },
                );
                return;
            }
            Ok(Message::Gone) => {
                // SAFETY: hanging up our own child's session, as closing a terminal window does.
                unsafe { libc::kill(pty.child, libc::SIGHUP) };
                return;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
        let started = Instant::now();
        if pace.wait(started).is_zero() {
            if let Some(title) = vt.take_title() {
                send(&mut out, &Output::Title { title });
            }
            if vt.take_bell() {
                send(&mut out, &Output::Bell);
            }
            let frame = if visible { vt.frame(force) } else { None };
            pace.finish(started, frame.is_some());
            if let Some(frame) = frame {
                send_frame(&mut out, frame);
            }
            force = false;
        }
    }
}
