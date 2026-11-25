// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! A VNC (RFB 3.8) client, Labib's own: frames from a screen of the
//! machine and pointer and key events to it (`docs/contracts/computer.md`
//! §3). Security type None only (the stream never leaves vsock); pixels as
//! 32-bit true colour; Raw and CopyRect rectangles and the DesktopSize
//! change. What the server sends is untrusted: sizes are bounded and any
//! rectangle outside the screen, or an encoding not asked for, ends the
//! connection.

use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// The largest screen accepted (either side).
pub const MAX_SIDE: u16 = 8192;
/// The longest desktop name or cut text read.
const MAX_TEXT: u32 = 1 << 20;
/// At most this many frames a second are asked for.
const FRAME_GAP: Duration = Duration::from_millis(33);

/// One picture of a screen: `width` × `height` pixels, four bytes each
/// (red, green, blue, 255), row by row. `seq` grows with every new picture.
#[derive(Clone, Debug)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub rgba: Arc<Vec<u8>>,
    pub seq: u64,
}

fn bad(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

fn read_u8(r: &mut impl Read) -> io::Result<u8> {
    let mut b = [0u8; 1];
    r.read_exact(&mut b)?;
    Ok(b[0])
}

fn read_u16(r: &mut impl Read) -> io::Result<u16> {
    let mut b = [0u8; 2];
    r.read_exact(&mut b)?;
    Ok(u16::from_be_bytes(b))
}

fn read_u32(r: &mut impl Read) -> io::Result<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b)?;
    Ok(u32::from_be_bytes(b))
}

fn skip(r: &mut impl Read, n: u64) -> io::Result<()> {
    let copied = io::copy(&mut r.take(n), &mut io::sink())?;
    if copied != n {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(())
}

fn read_text(r: &mut impl Read) -> io::Result<String> {
    let len = read_u32(r)?;
    if len > MAX_TEXT {
        return Err(bad("a text longer than allowed"));
    }
    let mut b = vec![0u8; len as usize];
    r.read_exact(&mut b)?;
    Ok(String::from_utf8_lossy(&b).into_owned())
}

type Writer = Arc<Mutex<Box<dyn Write + Send>>>;

struct Shared {
    frame: Mutex<Frame>,
    changed: Condvar,
    ended: AtomicBool,
    why: Mutex<Option<String>>,
    watchers: Mutex<Vec<Sender<u64>>>,
}

/// A connected screen.
pub struct Rfb {
    writer: Writer,
    shared: Arc<Shared>,
    name: String,
}

impl Rfb {
    /// Shakes hands on `reader`/`writer` (two halves of one stream) and
    /// starts reading frames on a thread of its own.
    pub fn connect(
        mut reader: Box<dyn Read + Send>,
        mut writer: Box<dyn Write + Send>,
    ) -> io::Result<Rfb> {
        let mut version = [0u8; 12];
        reader.read_exact(&mut version)?;
        if !version.starts_with(b"RFB 003.") || version[11] != b'\n' {
            return Err(bad("not a VNC server"));
        }
        let minor: u32 = std::str::from_utf8(&version[8..11])
            .ok()
            .and_then(|m| m.parse().ok())
            .ok_or_else(|| bad("not a VNC version"))?;
        if minor < 8 {
            return Err(bad("this VNC server is too old (3.8 is needed)"));
        }
        writer.write_all(b"RFB 003.008\n")?;
        let count = read_u8(&mut reader)?;
        if count == 0 {
            let why = read_text(&mut reader)?;
            return Err(bad(format!(
                "the VNC server refused: {}",
                crate::clean(&why, 200)
            )));
        }
        let mut types = vec![0u8; count as usize];
        reader.read_exact(&mut types)?;
        if !types.contains(&1) {
            return Err(bad(
                "the VNC server wants a password (Labib's screens have none)",
            ));
        }
        writer.write_all(&[1])?;
        if read_u32(&mut reader)? != 0 {
            let why = read_text(&mut reader).unwrap_or_default();
            return Err(bad(format!(
                "the VNC server refused: {}",
                crate::clean(&why, 200)
            )));
        }
        // Shared: the person's view and the agent's input use one session.
        writer.write_all(&[1])?;
        let width = read_u16(&mut reader)?;
        let height = read_u16(&mut reader)?;
        if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
            return Err(bad("a screen size out of range"));
        }
        skip(&mut reader, 16)?;
        let name = read_text(&mut reader)?;
        // 32 bits a pixel, little-endian true colour: blue, green, red, x.
        let mut set_format = vec![0u8, 0, 0, 0];
        set_format.extend_from_slice(&[32, 24, 0, 1]);
        set_format.extend_from_slice(&255u16.to_be_bytes());
        set_format.extend_from_slice(&255u16.to_be_bytes());
        set_format.extend_from_slice(&255u16.to_be_bytes());
        set_format.extend_from_slice(&[16, 8, 0, 0, 0, 0]);
        writer.write_all(&set_format)?;
        let encodings: [i32; 3] = [0, 1, -223];
        let mut set_enc = vec![2u8, 0];
        set_enc.extend_from_slice(&(encodings.len() as u16).to_be_bytes());
        for e in encodings {
            set_enc.extend_from_slice(&e.to_be_bytes());
        }
        writer.write_all(&set_enc)?;
        writer.write_all(&update_request(false, width, height))?;
        writer.flush()?;
        let shared = Arc::new(Shared {
            frame: Mutex::new(Frame {
                width: u32::from(width),
                height: u32::from(height),
                rgba: Arc::new(vec![0; usize::from(width) * usize::from(height) * 4]),
                seq: 0,
            }),
            changed: Condvar::new(),
            ended: AtomicBool::new(false),
            why: Mutex::new(None),
            watchers: Mutex::new(Vec::new()),
        });
        let writer: Writer = Arc::new(Mutex::new(writer));
        let rfb = Rfb {
            writer: writer.clone(),
            shared: shared.clone(),
            name: crate::clean(&name, 200),
        };
        std::thread::Builder::new()
            .name("labib-vm-screen".into())
            .spawn(move || {
                let result = read_loop(&mut reader, &shared, width, height, &writer);
                let why = match result {
                    Ok(()) => "the screen closed".to_string(),
                    Err(e) => e.to_string(),
                };
                if let Ok(mut w) = shared.why.lock() {
                    *w = Some(why);
                }
                shared.ended.store(true, Ordering::SeqCst);
                shared.changed.notify_all();
                if let Ok(mut watchers) = shared.watchers.lock() {
                    watchers.clear();
                }
            })?;
        Ok(rfb)
    }

    /// The desktop's name as the server gave it (data).
    pub fn name(&self) -> &str {
        &self.name
    }

    /// The latest picture.
    pub fn frame(&self) -> Frame {
        self.shared
            .frame
            .lock()
            .map(|f| f.clone())
            .unwrap_or_else(|e| e.into_inner().clone())
    }

    /// Waits until a picture newer than `seq` arrives (or `timeout`
    /// passes, or the screen ends) and returns the latest.
    pub fn wait_frame(&self, seq: u64, timeout: Duration) -> Frame {
        let until = Instant::now() + timeout;
        let mut frame = match self.shared.frame.lock() {
            Ok(f) => f,
            Err(e) => e.into_inner(),
        };
        while frame.seq <= seq && !self.ended() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            frame = match self.shared.changed.wait_timeout(frame, left) {
                Ok((f, _)) => f,
                Err(e) => e.into_inner().0,
            };
        }
        frame.clone()
    }

    /// A channel told the sequence number of every new picture; it closes
    /// when the screen ends.
    pub fn watch(&self) -> Receiver<u64> {
        let (tx, rx) = channel();
        if !self.ended() {
            if let Ok(mut w) = self.shared.watchers.lock() {
                w.push(tx);
            }
        }
        rx
    }

    /// Whether the connection ended, and why.
    pub fn ended(&self) -> bool {
        self.shared.ended.load(Ordering::SeqCst)
    }

    pub fn why_ended(&self) -> Option<String> {
        self.shared.why.lock().ok().and_then(|w| w.clone())
    }

    fn send(&self, bytes: &[u8]) -> io::Result<()> {
        if self.ended() {
            return Err(io::Error::new(
                io::ErrorKind::NotConnected,
                "the screen ended",
            ));
        }
        let mut w = self.writer.lock().map_err(|_| io::Error::other("busy"))?;
        w.write_all(bytes)?;
        w.flush()
    }

    /// The pointer at (`x`, `y`) with `buttons` held (bit 0 left, 1 middle,
    /// 2 right, 3 wheel up, 4 wheel down).
    pub fn pointer(&self, x: u16, y: u16, buttons: u8) -> io::Result<()> {
        let mut m = vec![5u8, buttons];
        m.extend_from_slice(&x.to_be_bytes());
        m.extend_from_slice(&y.to_be_bytes());
        self.send(&m)
    }

    /// A key (an X keysym) pressed or released.
    pub fn key(&self, keysym: u32, down: bool) -> io::Result<()> {
        let mut m = vec![4u8, u8::from(down), 0, 0];
        m.extend_from_slice(&keysym.to_be_bytes());
        self.send(&m)
    }
}

fn update_request(incremental: bool, width: u16, height: u16) -> Vec<u8> {
    let mut m = vec![3u8, u8::from(incremental), 0, 0, 0, 0];
    m.extend_from_slice(&width.to_be_bytes());
    m.extend_from_slice(&height.to_be_bytes());
    m
}

fn read_loop(
    r: &mut Box<dyn Read + Send>,
    shared: &Shared,
    mut width: u16,
    mut height: u16,
    writer: &Writer,
) -> io::Result<()> {
    let mut fb = vec![0u8; usize::from(width) * usize::from(height) * 4];
    let mut row = Vec::new();
    loop {
        match read_u8(r)? {
            0 => {
                skip(r, 1)?;
                let rects = read_u16(r)?;
                for _ in 0..rects {
                    let x = read_u16(r)?;
                    let y = read_u16(r)?;
                    let w = read_u16(r)?;
                    let h = read_u16(r)?;
                    let mut enc = [0u8; 4];
                    r.read_exact(&mut enc)?;
                    let enc = i32::from_be_bytes(enc);
                    if enc == -223 {
                        if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE {
                            return Err(bad("a screen size out of range"));
                        }
                        width = w;
                        height = h;
                        fb = vec![0u8; usize::from(w) * usize::from(h) * 4];
                        continue;
                    }
                    let (x, y, w, h) = (
                        usize::from(x),
                        usize::from(y),
                        usize::from(w),
                        usize::from(h),
                    );
                    if x + w > usize::from(width) || y + h > usize::from(height) {
                        return Err(bad("a picture outside the screen"));
                    }
                    let stride = usize::from(width) * 4;
                    match enc {
                        0 => {
                            row.resize(w * 4, 0);
                            for line in 0..h {
                                r.read_exact(&mut row)?;
                                let at = (y + line) * stride + x * 4;
                                let dst = &mut fb[at..at + w * 4];
                                for (d, s) in dst.chunks_exact_mut(4).zip(row.chunks_exact(4)) {
                                    d[0] = s[2];
                                    d[1] = s[1];
                                    d[2] = s[0];
                                    d[3] = 255;
                                }
                            }
                        }
                        1 => {
                            let sx = usize::from(read_u16(r)?);
                            let sy = usize::from(read_u16(r)?);
                            if sx + w > usize::from(width) || sy + h > usize::from(height) {
                                return Err(bad("a copy from outside the screen"));
                            }
                            let copy: Vec<Vec<u8>> = (0..h)
                                .map(|line| {
                                    let at = (sy + line) * stride + sx * 4;
                                    fb[at..at + w * 4].to_vec()
                                })
                                .collect();
                            for (line, bytes) in copy.into_iter().enumerate() {
                                let at = (y + line) * stride + x * 4;
                                fb[at..at + w * 4].copy_from_slice(&bytes);
                            }
                        }
                        other => return Err(bad(format!("an encoding not asked for ({other})"))),
                    }
                }
                let seq = {
                    let mut frame = shared.frame.lock().map_err(|_| io::Error::other("busy"))?;
                    frame.seq += 1;
                    frame.width = u32::from(width);
                    frame.height = u32::from(height);
                    frame.rgba = Arc::new(fb.clone());
                    frame.seq
                };
                shared.changed.notify_all();
                if let Ok(mut watchers) = shared.watchers.lock() {
                    watchers.retain(|w| w.send(seq).is_ok());
                }
                // The next frame, at most every FRAME_GAP.
                std::thread::sleep(FRAME_GAP);
                let mut w = writer.lock().map_err(|_| io::Error::other("busy"))?;
                w.write_all(&update_request(true, width, height))?;
                w.flush()?;
            }
            1 => {
                skip(r, 1)?;
                let _first = read_u16(r)?;
                let n = read_u16(r)?;
                skip(r, u64::from(n) * 6)?;
            }
            2 => {}
            3 => {
                skip(r, 3)?;
                let _ = read_text(r)?;
            }
            other => return Err(bad(format!("a VNC message Labib does not know ({other})"))),
        }
    }
}
