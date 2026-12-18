//! The engine with real shells and the repository's integration/: each says
//! its folder, its command and how it ended, after the person's own files.

#![allow(
    clippy::unwrap_used,
    reason = "a test file: a failed setup should fail the test"
)]

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

use serde_json::Value;

const PATIENCE: Duration = Duration::from_secs(20);

struct Engine {
    child: Child,
    said: Receiver<Value>,
    home: PathBuf,
}

impl Engine {
    fn start(shell: &str, dotfile: &str) -> Engine {
        let home = std::env::temp_dir().join(format!("latty-{}-{}", dotfile, std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        // /tmp is a link on macOS; the shell names the folder it leads to.
        let home = home.canonicalize().unwrap();
        std::fs::write(home.join(dotfile), "export LATTY_TEST=own\n").unwrap();
        // Ubuntu's zsh runs compinit for everyone, which stops to ask a question
        // where a completion folder is writable by all, as on GitHub's runners.
        std::fs::write(home.join(".zshenv"), "skip_global_compinit=1\n").unwrap();
        let integration = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../integration");
        let mut child = Command::new(env!("CARGO_BIN_EXE_latty-engine"))
            .arg("--integration")
            .arg(integration.canonicalize().unwrap())
            .arg("--cwd")
            .arg(&home)
            .env("SHELL", shell)
            .env("HOME", &home)
            .env_remove("ZDOTDIR")
            .env_remove("ENV")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let out = BufReader::new(child.stdout.take().unwrap());
        let (tx, said) = channel();
        std::thread::spawn(move || {
            for line in out.lines().map_while(Result::ok) {
                if tx.send(serde_json::from_str(&line).unwrap()).is_err() {
                    return;
                }
            }
        });
        Engine { child, said, home }
    }

    fn send(&mut self, line: &str) {
        let stdin = self.child.stdin.as_mut().unwrap();
        writeln!(stdin, "{line}").unwrap();
    }

    /// The next message of kind `t`, past any other.
    fn hears(&self, t: &str) -> Value {
        loop {
            let message = self
                .said
                .recv_timeout(PATIENCE)
                .unwrap_or_else(|_| panic!("the engine never said {t}"));
            if message["t"] == t {
                return message;
            }
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.home);
    }
}

fn speaks(shell: &str, dotfile: &str) {
    let mut engine = Engine::start(shell, dotfile);
    assert_eq!(engine.hears("cwd")["path"], engine.home.to_str().unwrap());
    engine.hears("prompt");
    // Exits 3 only if the person's own file was read.
    engine.send(r#"{"t":"paste","text":"test $LATTY_TEST = own && (exit 3)"}"#);
    engine.send(r#"{"t":"key","key":"enter"}"#);
    assert_eq!(
        engine.hears("command")["command"],
        "test $LATTY_TEST = own && (exit 3)"
    );
    assert_eq!(engine.hears("done")["code"], 3);
}

#[test]
fn zsh_speaks() {
    speaks("/bin/zsh", ".zshrc");
}

/// macOS's bash is 3.2, which has no PS0 to mark a command with.
#[cfg(target_os = "linux")]
#[test]
fn bash_speaks() {
    speaks("/bin/bash", ".bash_profile");
}

#[test]
fn hidden_tabs_keep_the_shell_and_activity_live_and_resume_with_one_full_screen() {
    // Use a distinct temporary home even when zsh_speaks runs concurrently.
    let mut engine = Engine::start("/bin/zsh", ".hidden");
    engine.hears("prompt");
    engine.send(r#"{"t":"visibility","visible":false}"#);
    engine.send(r#"{"t":"running"}"#);
    engine.hears("running"); // All previously queued frames have arrived.
    engine.send(r#"{"t":"resize","cols":46,"rows":12,"cw":8,"ch":18}"#);
    engine.send(r#"{"t":"paste","text":"printf 'hidden-%s\\n\\033]9;4;1;63\\007\\007' output"}"#);
    engine.send(r#"{"t":"key","key":"enter"}"#);
    let (mut progress, mut bell, mut done) = (false, false, false);
    while !bell || !progress || !done {
        let message = engine.said.recv_timeout(PATIENCE).unwrap();
        match message["t"].as_str() {
            Some("frame") => panic!("hidden tab sent a frame"),
            Some("progress") => progress = message["percent"] == 63,
            Some("bell") => bell = true,
            Some("done") => done = message["code"] == 0,
            _ => {}
        }
    }
    // The bell and any frame would have been sent in the same tick.
    engine.send(r#"{"t":"running"}"#);
    loop {
        let message = engine.said.recv_timeout(PATIENCE).unwrap();
        assert_ne!(message["t"], "frame");
        if message["t"] == "running" {
            break;
        }
    }
    engine.send(r#"{"t":"visibility","visible":true}"#);
    let frame = engine.hears("frame");
    assert_eq!(frame["full"], true);
    assert_eq!(frame["cols"], 46);
    assert_eq!(frame["rows"], 12);
    assert_eq!(frame["lines"].as_array().unwrap().len(), 12);
    assert!(frame["lines"].to_string().contains("hidden-output"));
}
