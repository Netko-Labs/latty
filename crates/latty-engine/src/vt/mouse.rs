//! Only an application which asked for focus or mouse events receives them.
//! The UI sees the tracking mode one frame later, so recheck before writing.
use super::{Vt, ok, sized};
use crate::ghostty::{self, ffi_generated as ffi};
use crate::protocol::{MouseInput, MousePhase};
use crate::{keys, pty};
use std::ptr;

pub(super) struct Mouse {
    encoder: ffi::GhosttyMouseEncoder,
    event: ffi::GhosttyMouseEvent,
    size: ffi::GhosttyMouseEncoderSize,
    wheel: f64,
}

impl Drop for Mouse {
    fn drop(&mut self) {
        // SAFETY: both handles are null or created by new, and freed only here.
        unsafe {
            ffi::ghostty_mouse_event_free(self.event);
            ffi::ghostty_mouse_encoder_free(self.encoder);
        }
    }
}

impl Mouse {
    pub(super) fn new(cols: u16, rows: u16) -> Result<Self, String> {
        let mut mouse = Self {
            encoder: ptr::null_mut(),
            event: ptr::null_mut(),
            size: sized!(ffi::GhosttyMouseEncoderSize),
            wheel: 0.0,
        };
        // SAFETY: fresh handles to be freed on drop, including partial failures.
        unsafe {
            ok(
                ffi::ghostty_mouse_encoder_new(ptr::null(), &mut mouse.encoder),
                "mouse encoder",
            )?;
            ok(
                ffi::ghostty_mouse_event_new(ptr::null(), &mut mouse.event),
                "mouse event",
            )?;
            ok(
                ffi::ghostty_mouse_encoder_set(
                    mouse.encoder,
                    ffi::GhosttyMouseEncoderOption_GHOSTTY_MOUSE_ENCODER_OPT_TRACK_LAST_CELL,
                    ptr::from_ref(&true).cast(),
                ),
                "mouse tracking",
            )?;
        }
        mouse.resize(cols, rows, 1, 1);
        Ok(mouse)
    }

    pub(super) fn resize(&mut self, cols: u16, rows: u16, cw: u16, ch: u16) {
        self.size.cell_width = cw.max(1).into();
        self.size.cell_height = ch.max(1).into();
        self.size.screen_width = u32::from(cols.max(1)) * self.size.cell_width;
        self.size.screen_height = u32::from(rows.max(1)) * self.size.cell_height;
        // SAFETY: a live encoder copies the initialized size.
        unsafe {
            ffi::ghostty_mouse_encoder_set(
                self.encoder,
                ffi::GhosttyMouseEncoderOption_GHOSTTY_MOUSE_ENCODER_OPT_SIZE,
                ptr::from_ref(&self.size).cast(),
            );
        }
    }
}

impl Vt {
    fn private_mode(&self, mode: u16) -> bool {
        let mut config = ffi::GhosttyTerminalModeConfig { mode, value: false };
        // SAFETY: the handle is live and the config identifies a private mode.
        unsafe { ghostty::terminal::mode(self.term, &mut config) };
        config.value
    }

    pub(crate) fn mouse_mode(&self) -> Option<&'static str> {
        if !self.mouse_tracking() {
            return None;
        }
        Some(if self.private_mode(1003) {
            "any"
        } else {
            "button"
        })
    }

    pub(crate) fn focus(&self, active: bool) {
        if !self.private_mode(1004) {
            return;
        }
        let event = if active {
            ffi::GhosttyFocusEvent_GHOSTTY_FOCUS_GAINED
        } else {
            ffi::GhosttyFocusEvent_GHOSTTY_FOCUS_LOST
        };
        let mut bytes = [0; 16];
        let mut n = 0;
        // SAFETY: both outputs point to writable memory sized as given.
        if unsafe { ffi::ghostty_focus_encode(event, bytes.as_mut_ptr(), bytes.len(), &mut n) }
            == ffi::GhosttyResult_GHOSTTY_SUCCESS
        {
            pty::write_all(self.hooks.fd, &bytes[..n]);
        }
    }

    pub(crate) fn mouse(&mut self, input: MouseInput) {
        if !self.mouse_tracking() || !input.x.is_finite() || !input.y.is_finite() {
            return;
        }
        let mouse = &mut self.mouse;
        let mut count = 1;
        let mut button = ffi::GhosttyMouseButton_GHOSTTY_MOUSE_BUTTON_LEFT;
        let held = matches!(input.phase, MousePhase::Down | MousePhase::Move);
        let action = match input.phase {
            MousePhase::Down => ffi::GhosttyMouseAction_GHOSTTY_MOUSE_ACTION_PRESS,
            MousePhase::Up => ffi::GhosttyMouseAction_GHOSTTY_MOUSE_ACTION_RELEASE,
            MousePhase::Move | MousePhase::Hover => {
                ffi::GhosttyMouseAction_GHOSTTY_MOUSE_ACTION_MOTION
            }
            MousePhase::Wheel => {
                mouse.wheel += input.lines.clamp(-200., 200.);
                let whole = mouse.wheel.trunc();
                mouse.wheel -= whole;
                count = whole.abs() as usize;
                button = if whole > 0. {
                    ffi::GhosttyMouseButton_GHOSTTY_MOUSE_BUTTON_FOUR
                } else {
                    ffi::GhosttyMouseButton_GHOSTTY_MOUSE_BUTTON_FIVE
                };
                ffi::GhosttyMouseAction_GHOSTTY_MOUSE_ACTION_PRESS
            }
        };
        if count == 0 {
            return;
        }
        let position = ffi::GhosttyMousePosition {
            x: input.x.clamp(0., (mouse.size.screen_width - 1) as f32),
            y: input.y.clamp(0., (mouse.size.screen_height - 1) as f32),
        };
        let mut bytes = [0; 128];
        let mut n = 0;
        // SAFETY: handles belong to this terminal and are live, and the encoder
        // copies the provided settings and writes no more than bytes.len().
        let result = unsafe {
            ffi::ghostty_mouse_encoder_set_from_terminal(mouse.encoder, self.term);
            ffi::ghostty_mouse_encoder_set(
                mouse.encoder,
                ffi::GhosttyMouseEncoderOption_GHOSTTY_MOUSE_ENCODER_OPT_ANY_BUTTON_PRESSED,
                ptr::from_ref(&held).cast(),
            );
            ffi::ghostty_mouse_event_set_action(mouse.event, action);
            if input.phase == MousePhase::Hover {
                ffi::ghostty_mouse_event_clear_button(mouse.event);
            } else {
                ffi::ghostty_mouse_event_set_button(mouse.event, button);
            }
            ffi::ghostty_mouse_event_set_position(mouse.event, position);
            ffi::ghostty_mouse_event_set_mods(
                mouse.event,
                keys::mods(input.ctrl, input.alt, false, false),
            );
            ffi::ghostty_mouse_encoder_encode(
                mouse.encoder,
                mouse.event,
                bytes.as_mut_ptr(),
                bytes.len(),
                &mut n,
            )
        };
        if result == ffi::GhosttyResult_GHOSTTY_SUCCESS && n > 0 {
            if count > 1 {
                pty::write_all(self.hooks.fd, &bytes[..n].repeat(count));
            } else {
                pty::write_all(self.hooks.fd, &bytes[..n]);
            }
        }
    }
}
