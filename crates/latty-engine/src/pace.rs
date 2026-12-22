//! Rate-limit real screen work. Account for the time spent extracting
//! and sending a frame. Track 120 Hz deadlines through small wakeup delays.
use std::time::{Duration, Instant};

// Rounding this down to 8 ms lets the producer run at 125 Hz. At a
// steady 120 Hz that can leave older frames waiting to be presented.
const PERIOD_NS: u64 = 1_000_000_000 / 120;
const INTERVAL: Duration = Duration::from_nanos(PERIOD_NS);
// A writer aiming at 120 Hz can arrive a few milliseconds either side
// of the ideal slot. Let one visible update start up to a third of a
// period early, without moving the following slots forward. Limit the
// amount of time two consecutive draws can make up between them.
const ADVANCE: Duration = Duration::from_nanos(PERIOD_NS / 3);
const RECOVERY: Duration = Duration::from_micros(1_500);
const RESTART_AFTER: Duration = Duration::from_nanos(PERIOD_NS * 3 / 8);
// A short tail often follows a large PTY read. A partial frame would
// leave that tail waiting for the next 8.33 ms slot.
const TAIL_WAIT: Duration = Duration::from_micros(200);

pub(crate) struct Pace {
    // Real starts bound the shortest gap. Only visible PTY frames
    // carry a position on the 120 Hz clock into the next update.
    started: Instant,
    slot: Option<Instant>,
    pending: bool,
    pty: bool,
    collect_until: Option<Instant>,
}

impl Pace {
    pub(crate) fn new(now: Instant) -> Self {
        Self {
            started: now - INTERVAL,
            slot: None,
            pending: true,
            pty: false,
            collect_until: None,
        }
    }

    pub(crate) fn wait(&self, now: Instant) -> Duration {
        if !self.pending {
            return Duration::from_secs(3600);
        }
        let due = match self.slot {
            Some(slot) if self.pty => {
                let earliest = self.started + (INTERVAL - RESTART_AFTER);
                (slot + INTERVAL - ADVANCE).max(earliest)
            }
            _ => self.started + INTERVAL,
        };
        self.collect_until
            .unwrap_or(due)
            .max(due)
            .saturating_duration_since(now)
    }

    /// Only the first batch can open a window. Later reads can close
    /// it early, but cannot extend or restart it before this frame.
    pub(crate) fn output(&mut self, partial_at: Option<Instant>) {
        if !self.pty {
            self.collect_until = partial_at.map(|at| at + TAIL_WAIT);
        } else if partial_at.is_none() {
            self.collect_until = None;
        }
        self.pending = true;
        self.pty = true;
    }

    pub(crate) fn input(&mut self) {
        self.pending = true;
        self.collect_until = None;
    }

    pub(crate) fn hide(&mut self) {
        self.slot = None;
    }

    pub(crate) fn finish(&mut self, started: Instant, drew: bool) {
        // A key at the bottom can change nothing until the shell echoes it.
        // PTY-only work (e.g. title changes in hidden tabs) is still paced.
        if self.pty || drew {
            self.slot = (self.pty && drew).then(|| {
                let due = self.slot.unwrap_or(self.started) + INTERVAL;
                if started.saturating_duration_since(due) > RESTART_AFTER {
                    started
                } else {
                    // An early draw spends this slot, never the next one.
                    due.max(started - RECOVERY)
                }
            });
            self.started = started;
        }
        self.pending = false;
        self.pty = false;
        self.collect_until = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_reads_share_one_deadline_and_never_add_to_an_existing_wait() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.output(Some(start));
        assert_eq!(pace.wait(start), TAIL_WAIT);
        let later = start + TAIL_WAIT / 2;
        pace.output(Some(later));
        assert_eq!(pace.wait(later), TAIL_WAIT / 2);
        assert!(pace.wait(start + TAIL_WAIT).is_zero());

        let drawn = start + TAIL_WAIT;
        pace.finish(drawn, true);
        pace.output(Some(drawn));
        // Collection time is part of the period, even on an early draw.
        assert_eq!(pace.wait(drawn), INTERVAL - TAIL_WAIT - ADVANCE);
        let due = start + INTERVAL;
        pace.output(Some(due));
        assert!(pace.wait(due).is_zero());
    }

    #[test]
    fn short_tails_and_commands_cancel_collection_without_reopening() {
        let now = Instant::now();
        for command in [false, true] {
            let mut pace = Pace::new(now);
            pace.output(Some(now));
            if command {
                pace.input();
            } else {
                pace.output(None);
            }
            assert!(pace.wait(now).is_zero());
            pace.output(Some(now));
            assert!(pace.wait(now).is_zero());
            pace.finish(now, true);
            pace.output(Some(now + INTERVAL));
            assert_eq!(pace.wait(now + INTERVAL), TAIL_WAIT);
        }
    }

    #[test]
    fn ordinary_echoes_and_a_batch_that_is_already_complete_are_immediate() {
        let now = Instant::now();
        let mut pace = Pace::new(now);
        pace.output(None);
        assert!(pace.wait(now).is_zero());
        pace.output(Some(now));
        assert!(pace.wait(now).is_zero());
    }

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
        pace.output(None);
        assert!(pace.wait(key).is_zero());
        pace.finish(key, true);
        pace.input();
        assert_eq!(
            pace.wait(key + Duration::from_millis(2)),
            INTERVAL - Duration::from_millis(2)
        );
    }

    #[test]
    fn the_first_update_waits_and_a_stall_restarts_the_clock() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.finish(start, true);
        pace.output(None);
        let early = start + Duration::from_millis(8);
        assert_eq!(pace.wait(early), Duration::from_nanos(333_333));
        let late = start + INTERVAL + RESTART_AFTER + Duration::from_millis(1);
        assert!(pace.wait(late).is_zero());
        pace.finish(late, true);
        pace.output(None);
        // Time spent extracting and sending is already part of the interval.
        let sent = late + Duration::from_millis(3);
        assert_eq!(
            pace.wait(sent),
            INTERVAL - ADVANCE - Duration::from_millis(3)
        );
    }

    #[test]
    fn early_and_late_starts_cannot_accelerate_the_120_hz_clock() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.output(None);
        pace.finish(start, true);
        let mut last = start;
        for frame in 1..=1200 {
            let due = start + INTERVAL * frame;
            pace.output(None);
            let ready = last + pace.wait(last);
            assert!(ready >= due - ADVANCE);
            assert!(ready >= last + INTERVAL - RESTART_AFTER);
            assert_eq!(
                pace.wait(ready - Duration::from_nanos(1)),
                Duration::from_nanos(1)
            );
            let actual = if frame % 3 == 0 {
                due + RECOVERY
            } else {
                ready
            };
            assert!(pace.wait(actual).is_zero());
            pace.finish(actual, true);
            last = actual;
        }
        assert_eq!(last, start + INTERVAL * 1200 + RECOVERY);
    }

    #[test]
    fn bounded_recovery_only_applies_to_consecutive_visible_pty_updates() {
        let start = Instant::now();
        let stall = RESTART_AFTER + Duration::from_nanos(1);
        for (output, drew, late, gain) in [
            (true, true, Duration::ZERO, ADVANCE),
            (true, true, RESTART_AFTER, RESTART_AFTER),
            (true, true, stall, ADVANCE),
            (false, true, RECOVERY, Duration::ZERO),
            (true, false, RECOVERY, Duration::ZERO),
        ] {
            let mut pace = Pace::new(start);
            pace.finish(start, true);
            if output {
                pace.output(None);
            } else {
                pace.input();
            }
            let actual = start + INTERVAL + late;
            pace.finish(actual, drew);
            pace.input();
            assert_eq!(pace.wait(actual), INTERVAL);
            pace.output(None);
            assert_eq!(pace.wait(actual), INTERVAL - gain);
        }
    }

    #[test]
    fn hiding_a_window_restores_the_full_interval_even_after_an_early_draw() {
        let now = Instant::now();
        let mut pace = Pace::new(now);
        pace.output(None);
        pace.finish(now, true);
        pace.output(None);
        let early = now + INTERVAL - ADVANCE;
        assert!(pace.wait(early).is_zero());
        pace.finish(early, true);
        pace.input();
        assert_eq!(pace.wait(early), INTERVAL);
        pace.hide();
        pace.output(None);
        assert_eq!(pace.wait(early), INTERVAL);
    }

    #[test]
    fn hidden_output_and_keys_that_scroll_to_bottom_spend_a_slot() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        pace.output(None);
        pace.input();
        pace.finish(start, false);
        pace.input();
        assert_eq!(pace.wait(start), INTERVAL);
        pace.finish(start + INTERVAL, true);
        pace.output(None);
        assert_eq!(pace.wait(start + INTERVAL), INTERVAL);
    }
}
