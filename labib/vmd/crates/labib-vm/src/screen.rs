// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! One agent's screen of the machine: its frames, who drives it, and input
//! (`docs/contracts/computer.md` §3, §7). The person and the agent use the
//! same input path; who drives decides whose input is taken.

use crate::hypervisor::Duplex;
use crate::keys;
use crate::rfb::{Frame, Rfb};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The default size of a new screen.
pub const DEFAULT_WIDTH: u16 = 1280;
pub const DEFAULT_HEIGHT: u16 = 800;

/// Who has the controls of a screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Driver {
    Agent,
    Person,
}

/// Why input was not taken.
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum InputError {
    #[error("the person has the controls")]
    PersonDrives,
    #[error("take control first")]
    AgentDrives,
    #[error("that point is outside the screen ({width}×{height})")]
    Outside { width: u32, height: u32 },
    #[error("that is not a key Labib knows")]
    UnknownKey,
    #[error("the screen ended: {0}")]
    Ended(String),
}

/// A mouse button.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Button {
    Left,
    Middle,
    Right,
}

/// One input to a screen. Points are in the screen's own pixels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Input {
    /// Moves there, presses and releases `times` times.
    Click {
        x: u32,
        y: u32,
        button: Button,
        times: u8,
    },
    Move {
        x: u32,
        y: u32,
    },
    /// The pointer at a place with `buttons` held (bit 0 left, 1 middle, 2
    /// right): what a person's own pointer sends.
    Pointer {
        x: u32,
        y: u32,
        buttons: u8,
    },
    Drag {
        from: (u32, u32),
        to: (u32, u32),
    },
    /// The wheel `steps` notches at a point.
    Scroll {
        x: u32,
        y: u32,
        up: bool,
        steps: u32,
    },
    /// A combination as written (`ctrl+l`, `Return`).
    Key {
        combo: String,
    },
    /// One key (X keysym) pressed or released.
    KeySym {
        keysym: u32,
        down: bool,
    },
    /// Text, typed character by character.
    Type {
        text: String,
    },
}

/// One agent's screen.
pub struct Screen {
    /// The screen's name: the client's own (an agent's id).
    id: String,
    display: u16,
    rfb: Rfb,
    stream: Box<dyn Duplex>,
    driver: Mutex<Driver>,
    driver_watchers: Mutex<Vec<Sender<Driver>>>,
    /// The person's held buttons, so a wheel turn does not drop them.
    held: Mutex<u8>,
    /// When the computer was last used (input counts).
    used: Arc<Mutex<Instant>>,
}

impl Drop for Screen {
    fn drop(&mut self) {
        // Ends the reading thread.
        let _ = self.stream.shutdown();
    }
}

impl Screen {
    pub(crate) fn new(
        id: String,
        display: u16,
        stream: Box<dyn Duplex>,
        used: Arc<Mutex<Instant>>,
    ) -> std::io::Result<Screen> {
        let reader = stream.try_clone_duplex()?;
        let writer = stream.try_clone_duplex()?;
        reader.set_read_timeout(None)?;
        writer.set_write_timeout(Some(Duration::from_secs(10)))?;
        let rfb = Rfb::connect(Box::new(reader), Box::new(writer))?;
        Ok(Screen {
            id,
            display,
            rfb,
            stream,
            driver: Mutex::new(Driver::Agent),
            driver_watchers: Mutex::new(Vec::new()),
            held: Mutex::new(0),
            used,
        })
    }

    /// The screen's name.
    pub fn id(&self) -> &str {
        &self.id
    }

    /// The X display number in the machine.
    pub fn display(&self) -> u16 {
        self.display
    }

    /// The latest frame.
    pub fn frame(&self) -> Frame {
        self.rfb.frame()
    }

    /// Waits for a frame newer than `seq` (at most `timeout`).
    pub fn wait_frame(&self, seq: u64, timeout: Duration) -> Frame {
        self.rfb.wait_frame(seq, timeout)
    }

    /// Told each new frame's sequence number; closes when the screen ends.
    pub fn watch(&self) -> Receiver<u64> {
        self.rfb.watch()
    }

    /// Whether the screen's connection ended (the machine stopped or
    /// slept long; a new call makes a new one).
    pub fn ended(&self) -> bool {
        self.rfb.ended()
    }

    pub fn driver(&self) -> Driver {
        self.driver.lock().map(|d| *d).unwrap_or(Driver::Person)
    }

    /// Told who drives whenever it changes.
    pub fn watch_driver(&self) -> Receiver<Driver> {
        let (tx, rx) = channel();
        if let Ok(mut w) = self.driver_watchers.lock() {
            w.push(tx);
        }
        rx
    }

    fn set_driver(&self, to: Driver) {
        if let Ok(mut d) = self.driver.lock() {
            if *d == to {
                return;
            }
            *d = to;
        }
        if to == Driver::Agent {
            // Whatever the person held is let go.
            if let Ok(mut held) = self.held.lock() {
                if *held != 0 {
                    *held = 0;
                    let _ = self.rfb.pointer(0, 0, 0);
                }
            }
        }
        if let Ok(mut w) = self.driver_watchers.lock() {
            w.retain(|tx| tx.send(to).is_ok());
        }
    }

    /// The person takes the controls: from now on the agent's input is
    /// refused ("the person has the controls").
    pub fn take_control(&self) {
        self.set_driver(Driver::Person);
    }

    /// The person hands the controls back to the agent.
    pub fn hand_back(&self) {
        self.set_driver(Driver::Agent);
    }

    fn check(&self, who: Driver) -> Result<(), InputError> {
        if let Ok(mut u) = self.used.lock() {
            *u = Instant::now();
        }
        if self.ended() {
            return Err(InputError::Ended(
                self.rfb.why_ended().unwrap_or_else(|| "it closed".into()),
            ));
        }
        match (who, self.driver()) {
            (Driver::Agent, Driver::Person) => Err(InputError::PersonDrives),
            (Driver::Person, Driver::Agent) => Err(InputError::AgentDrives),
            _ => Ok(()),
        }
    }

    fn point(&self, x: u32, y: u32) -> Result<(u16, u16), InputError> {
        let f = self.frame();
        if x >= f.width || y >= f.height {
            return Err(InputError::Outside {
                width: f.width,
                height: f.height,
            });
        }
        Ok((x as u16, y as u16))
    }

    fn io(&self, r: std::io::Result<()>) -> Result<(), InputError> {
        r.map_err(|e| InputError::Ended(e.to_string()))
    }

    // ---- Input, by whoever drives.

    /// Carries out one input as `who`: refused while the other one drives.
    pub fn act(&self, who: Driver, input: &Input) -> Result<(), InputError> {
        self.check(who)?;
        match input {
            Input::Click {
                x,
                y,
                button,
                times,
            } => {
                let (x, y) = self.point(*x, *y)?;
                let bit = match button {
                    Button::Left => 1,
                    Button::Middle => 1 << 1,
                    Button::Right => 1 << 2,
                };
                self.io(self.rfb.pointer(x, y, 0))?;
                for _ in 0..(*times).clamp(1, 3) {
                    self.io(self.rfb.pointer(x, y, bit))?;
                    self.io(self.rfb.pointer(x, y, 0))?;
                }
                Ok(())
            }
            Input::Move { x, y } => {
                let (x, y) = self.point(*x, *y)?;
                self.io(self.rfb.pointer(x, y, 0))
            }
            Input::Pointer { x, y, buttons } => {
                let (x, y) = self.point(*x, *y)?;
                let buttons = buttons & 0b111;
                if let Ok(mut held) = self.held.lock() {
                    *held = buttons;
                }
                self.io(self.rfb.pointer(x, y, buttons))
            }
            Input::Drag { from, to } => {
                let (x1, y1) = self.point(from.0, from.1)?;
                let (x2, y2) = self.point(to.0, to.1)?;
                self.io(self.rfb.pointer(x1, y1, 0))?;
                self.io(self.rfb.pointer(x1, y1, 1))?;
                let steps = 12i32;
                for i in 1..=steps {
                    let x = i32::from(x1) + (i32::from(x2) - i32::from(x1)) * i / steps;
                    let y = i32::from(y1) + (i32::from(y2) - i32::from(y1)) * i / steps;
                    self.io(self.rfb.pointer(x as u16, y as u16, 1))?;
                    std::thread::sleep(Duration::from_millis(15));
                }
                self.io(self.rfb.pointer(x2, y2, 0))
            }
            Input::Scroll { x, y, up, steps } => {
                let (x, y) = self.point(*x, *y)?;
                let held = if who == Driver::Person {
                    self.held.lock().map(|h| *h).unwrap_or(0)
                } else {
                    0
                };
                self.wheel_at(x, y, *up, (*steps).clamp(1, 50), held)
            }
            Input::Key { combo } => {
                let combo = keys::combo(combo).ok_or(InputError::UnknownKey)?;
                for m in &combo.modifiers {
                    self.io(self.rfb.key(*m, true))?;
                }
                self.io(self.rfb.key(combo.key, true))?;
                self.io(self.rfb.key(combo.key, false))?;
                for m in combo.modifiers.iter().rev() {
                    self.io(self.rfb.key(*m, false))?;
                }
                Ok(())
            }
            Input::KeySym { keysym, down } => self.io(self.rfb.key(*keysym, *down)),
            Input::Type { text } => self.type_chars(text),
        }
    }

    fn wheel_at(&self, x: u16, y: u16, up: bool, steps: u32, held: u8) -> Result<(), InputError> {
        let bit = if up { 1 << 3 } else { 1 << 4 };
        for _ in 0..steps {
            self.io(self.rfb.pointer(x, y, held | bit))?;
            self.io(self.rfb.pointer(x, y, held))?;
        }
        Ok(())
    }

    fn type_chars(&self, text: &str) -> Result<(), InputError> {
        for c in text.chars() {
            if c.is_control() && c != '\n' && c != '\t' {
                continue;
            }
            let sym = keys::char_keysym(c);
            self.io(self.rfb.key(sym, true))?;
            self.io(self.rfb.key(sym, false))?;
        }
        Ok(())
    }
}
