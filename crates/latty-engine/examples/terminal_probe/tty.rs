//! A private PTY owned by the benchmark. Do not log incoming bytes.
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::{AsFd, AsRawFd, BorrowedFd};
use std::time::{Duration, Instant};

pub(super) struct Session {
    tty: File,
    saved: libc::termios,
    pub(super) cols: usize,
    pub(super) rows: usize,
}

// On macOS poll can report POLLNVAL immediately for /dev/tty even
// though it is open. Reading on that result would block until the next
// key and starve the timed screen updates. Wait on the controlling
// terminal directly and retry interruptions against the same deadline.
fn readable(tty: BorrowedFd<'_>, until: Instant) -> io::Result<bool> {
    let fd = tty.as_raw_fd();
    if fd as usize >= libc::FD_SETSIZE {
        return Err(io::Error::other("TTY descriptor exceeds FD_SETSIZE"));
    }
    loop {
        let wait = until.saturating_duration_since(Instant::now());
        if wait.is_zero() {
            return Ok(false);
        }
        let timeout = libc::timespec {
            tv_sec: wait.as_secs() as libc::time_t,
            tv_nsec: wait.subsec_nanos() as libc::c_long,
        };
        // SAFETY: fd_set is a bitset. The borrowed descriptor is valid
        // and in range. The bitset and timeout live through pselect.
        // We request only read readiness and leave the signal mask alone.
        let ready = unsafe {
            let mut reads = std::mem::zeroed::<libc::fd_set>();
            libc::FD_SET(fd, &mut reads);
            libc::pselect(
                fd + 1,
                &mut reads,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &timeout,
                std::ptr::null(),
            )
        };
        if ready > 0 {
            return Ok(true);
        }
        if ready == 0 {
            continue;
        }
        let error = io::Error::last_os_error();
        if error.kind() != io::ErrorKind::Interrupted {
            return Err(error);
        }
    }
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
        while readable(self.tty.as_fd(), until)? {
            match self.tty.read(bytes) {
                Ok(0) => return Err(io::Error::other("PTY closed")),
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                result => return result,
            }
        }
        Ok(0)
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixStream;

    #[test]
    fn a_quiet_reader_reaches_its_deadline_and_a_pending_key_wakes_it() -> io::Result<()> {
        let (reader, mut peer) = UnixStream::pair()?;
        let until = Instant::now() + Duration::from_millis(3);
        assert!(!readable(reader.as_fd(), until)?);
        assert!(Instant::now() >= until);
        peer.write_all(b"a")?;
        assert!(!readable(reader.as_fd(), until)?);
        assert!(readable(
            reader.as_fd(),
            Instant::now() + Duration::from_secs(1)
        )?);
        Ok(())
    }

    // On macOS even the slave descriptor can pass a poll test while
    // /dev/tty returns POLLNVAL. Give just this child a controlling PTY
    // so the test exercises the same path as a foreground program.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_controlling_tty_times_out_between_keys() -> io::Result<()> {
        use std::os::{fd::FromRawFd, unix::process::CommandExt};
        use std::process::Command;

        const CHILD: &str = "LATTY_TEST_CONTROLLING_TTY";
        if std::env::var_os(CHILD).is_some() {
            let tty = OpenOptions::new().read(true).write(true).open("/dev/tty")?;
            let until = Instant::now() + Duration::from_millis(8);
            assert!(!readable(tty.as_fd(), until)?);
            println!("repaint deadline reached");
            return Ok(());
        }

        let (mut master, mut slave) = (-1, -1);
        // SAFETY: openpty writes two fresh descriptors to distinct
        // outputs. On success each is transferred to exactly one File.
        let (_master, slave) = unsafe {
            if libc::openpty(
                &mut master,
                &mut slave,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) != 0
            {
                return Err(io::Error::last_os_error());
            }
            (File::from_raw_fd(master), File::from_raw_fd(slave))
        };
        let mut child = Command::new(std::env::current_exe()?);
        child
            .args([
                "--exact",
                "tty::tests::the_controlling_tty_times_out_between_keys",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .stdin(slave);
        // SAFETY: the child only creates a session and attaches its
        // private stdin as the controlling terminal before exec.
        unsafe {
            child.pre_exec(|| {
                if libc::setsid() == -1 || libc::ioctl(0, libc::TIOCSCTTY.into(), 0) == -1 {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let output = child.output()?;
        assert!(output.status.success(), "{output:?}");
        assert!(String::from_utf8_lossy(&output.stdout).contains("repaint deadline reached"));
        Ok(())
    }
}
