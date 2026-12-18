//! Rate-limit real screen work. Account for the time spent extracting
//! and sending a frame, so an 8 ms budget can serve a 120 Hz stream.
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_millis(8);

pub(crate) struct Pace {
    last: Instant,
    pending: bool,
    pty: bool,
}

impl Pace {
    pub(crate) fn new(now: Instant) -> Self {
        Self {
            last: now - INTERVAL,
            pending: true,
            pty: false,
        }
    }

    pub(crate) fn wait(&self, now: Instant) -> Duration {
        if !self.pending {
            return Duration::from_secs(3600);
        }
        INTERVAL.saturating_sub(now.duration_since(self.last))
    }

    pub(crate) fn output(&mut self) {
        self.pending = true;
        self.pty = true;
    }

    pub(crate) fn input(&mut self) {
        self.pending = true;
    }

    pub(crate) fn finish(&mut self, started: Instant, drew: bool) {
        // A key at the bottom can change nothing until the shell echoes it.
        // PTY-only work (e.g. title changes in hidden tabs) is still paced.
        if self.pty || drew {
            self.last = started;
        }
        self.pending = false;
        self.pty = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_change_after_a_key_leaves_the_next_slot_free_for_echo() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        assert!(pace.wait(start).is_zero());
        pace.finish(start, true);
        let key = start + INTERVAL * 3;
        pace.input();
        pace.finish(key, false);
        assert!(!pace.wait(key).is_zero());
        pace.output();
        assert!(pace.wait(key).is_zero());
        pace.finish(key, true);
        pace.input();
        assert_eq!(
            pace.wait(key + Duration::from_millis(2)),
            Duration::from_millis(6)
        );
    }

    #[test]
    fn hidden_output_and_keys_that_scroll_to_bottom_spend_a_slot() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.output();
        pace.input();
        pace.finish(start, false);
        pace.input();
        assert_eq!(pace.wait(start), INTERVAL);
        pace.finish(start + INTERVAL, true);
        pace.output();
        assert_eq!(pace.wait(start + INTERVAL), INTERVAL);
    }
}
