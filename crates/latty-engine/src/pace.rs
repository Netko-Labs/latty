//! Rate-limit real screen work. Account for the time spent extracting
//! and sending a frame. Track 120 Hz deadlines through small wakeup delays.
use std::time::{Duration, Instant};

// Rounding this down to 8 ms lets the producer run at 125 Hz. At a
// steady 120 Hz that can leave older frames waiting to be presented.
const INTERVAL: Duration = Duration::from_nanos(1_000_000_000 / 120);
// A short timer overshoot on every frame otherwise accumulates into a
// missed update. Recover at most this much of the previous interval,
// and restart the clock outright after a stall or idle period.
const MAX_CORRECTION: Duration = Duration::from_micros(450);
const RESTART_AFTER: Duration = Duration::from_micros(1_200);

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
            let late = started.saturating_duration_since(self.last + INTERVAL);
            self.last = if self.pty && drew && late <= RESTART_AFTER {
                started - late.min(MAX_CORRECTION)
            } else {
                started
            };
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
            INTERVAL - Duration::from_millis(2)
        );
    }

    #[test]
    fn an_early_update_waits_and_a_late_one_does_not_advance_the_next_deadline() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.finish(start, true);
        pace.output();
        let early = start + Duration::from_millis(8);
        assert_eq!(pace.wait(early), Duration::from_nanos(333_333));
        let late = start + Duration::from_millis(10);
        assert!(pace.wait(late).is_zero());
        pace.finish(late, true);
        pace.output();
        // Time spent extracting and sending is already part of the interval.
        let sent = late + Duration::from_millis(3);
        assert_eq!(pace.wait(sent), INTERVAL - Duration::from_millis(3));
    }

    #[test]
    fn steady_output_absorbs_small_late_wakes_without_running_ahead() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.finish(start, true);
        pace.output();
        for frame in 1..=1200 {
            let due = start + INTERVAL * frame;
            assert_eq!(
                pace.wait(due - Duration::from_nanos(1)),
                Duration::from_nanos(1)
            );
            let actual = due + Duration::from_micros(200);
            assert!(pace.wait(actual).is_zero());
            pace.finish(actual, true);
            pace.output();
            assert_eq!(pace.wait(actual), INTERVAL - Duration::from_micros(200));
        }
    }

    #[test]
    fn only_a_visible_pty_frame_recovers_a_bounded_delay() {
        let start = Instant::now();
        for (output, drew, late, saved) in [
            (true, true, RESTART_AFTER, MAX_CORRECTION),
            (
                true,
                true,
                RESTART_AFTER + Duration::from_nanos(1),
                Duration::ZERO,
            ),
            (false, true, MAX_CORRECTION, Duration::ZERO),
            (true, false, MAX_CORRECTION, Duration::ZERO),
        ] {
            let mut pace = Pace::new(start);
            pace.finish(start, true);
            if output {
                pace.output();
            } else {
                pace.input();
            }
            let actual = start + INTERVAL + late;
            pace.finish(actual, drew);
            pace.output();
            assert_eq!(pace.wait(actual), INTERVAL - saved);
        }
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
