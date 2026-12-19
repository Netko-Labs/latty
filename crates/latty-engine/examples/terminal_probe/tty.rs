//! A private PTY owned by the benchmark. Do not log incoming bytes.
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::time::{Duration, Instant};

pub(super) struct Session {
    tty: File,
    saved: libc::termios,
    pub(super) cols: usize,
    pub(super) rows: usize,
}

impl Session {
    pub(super) fn new(expected: &str) -> io::Result<Self> {
        let tty = OpenOptions::new().read(true).write(true).open("/dev/tty")?;
        let fd = tty.as_raw_fd();
        // SAFETY: tcgetattr initializes the structure on success. The descriptor
        // remains open. cfmakeraw modifies our private copy only.
        let saved = unsafe {
            let mut mode = std::mem::zeroed();
            if libc::tcgetattr(fd, &mut mode) != 0 {
                return Err(io::Error::last_os_error());
            }
            let mut raw = mode;
            libc::cfmakeraw(&mut raw);
            if libc::tcsetattr(fd, libc::TCSANOW, &raw) != 0 {
                return Err(io::Error::last_os_error());
            }
            mode
        };
        let mut session = Self {
            tty,
            saved,
            cols: 0,
            rows: 0,
        };
        // Some launchers attach the PTY before the first native resize.
        let deadline = Instant::now() + Duration::from_millis(600);
        loop {
            let (cols, rows) = session.size()?;
            if (80..=512).contains(&cols)
                && (16..=160).contains(&rows)
                && expected == format!("{cols}x{rows}")
            {
                (session.cols, session.rows) = (cols, rows);
                break;
            }
            if Instant::now() >= deadline {
                return Err(io::Error::other(format!(
                    "Expected {expected}, got {cols}x{rows}"
                )));
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        Ok(session)
    }

    pub(super) fn size(&self) -> io::Result<(usize, usize)> {
        // SAFETY: TIOCGWINSZ writes a complete winsize to this live value.
        unsafe {
            let mut size: libc::winsize = std::mem::zeroed();
            if libc::ioctl(self.tty.as_raw_fd(), libc::TIOCGWINSZ, &mut size) != 0 {
                return Err(io::Error::last_os_error());
            }
            Ok((size.ws_col.into(), size.ws_row.into()))
        }
    }

    pub(super) fn send(&mut self, data: &[u8]) -> io::Result<()> {
        self.tty.write_all(data)
    }

    pub(super) fn receive(&mut self, bytes: &mut [u8], until: Instant) -> io::Result<usize> {
        loop {
            let mut fds = libc::pollfd {
                fd: self.tty.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            };
            let ms = until
                .saturating_duration_since(Instant::now())
                .as_micros()
                .div_ceil(1000);
            if ms == 0 {
                return Ok(0);
            }
            // SAFETY: one initialized descriptor remains valid during the call.
            let result = unsafe { libc::poll(&mut fds, 1, ms.min(5000) as i32) };
            if result == 0 {
                return Ok(0);
            }
            if result > 0 {
                return match self.tty.read(bytes) {
                    Ok(0) => Err(io::Error::other("PTY closed")),
                    n => n,
                };
            }
            let error = io::Error::last_os_error();
            if error.kind() != io::ErrorKind::Interrupted {
                return Err(error);
            }
        }
    }

    pub(super) fn key(&mut self, until: Instant) -> io::Result<bool> {
        let mut byte = [0u8];
        match self.receive(&mut byte, until)? {
            0 => Ok(false),
            1 if byte[0] == b'a' => Ok(true),
            _ => Err(io::Error::other("Unexpected input during key probe")),
        }
    }

    // Each request is the only outstanding one. A cursor position report means
    // the terminal has parsed the preceding bytes, independent of any presentation.
    pub(super) fn reply(&mut self, expected: &[u8]) -> io::Result<()> {
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut bytes = [0; 32];
        let mut used = 0;
        while used < expected.len() {
            let n = self.receive(&mut bytes[used..], deadline)?;
            if n == 0 {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "No cursor reply"));
            }
            used += n;
            if !expected.starts_with(&bytes[..used]) {
                return Err(io::Error::other("Unexpected cursor reply or user input"));
            }
        }
        Ok(())
    }

    pub(super) fn fence(&mut self) -> io::Result<()> {
        self.send(b"\x1b[7;13H!\x1b[6n")?;
        self.reply(b"\x1b[7;14R")
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.send(b"\x1b[0m\x1b[?1049l\x1b[?25h");
        // SAFETY: the saved termios came from the same, still-open PTY.
        unsafe { libc::tcsetattr(self.tty.as_raw_fd(), libc::TCSANOW, &self.saved) };
    }
}
