// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Frames on the wire. A screen frame is RGBA in memory (1280 × 800 × 4 =
//! 4 MiB); on a stdio line it is a JPEG (default, quality 70) or a PNG,
//! base64 in the notification's `data`. JPEG is the default because a
//! desktop at 1280 × 800 is 40 to 120 KB as JPEG against 1 MB or more as
//! PNG, and the stream is read by eyes and by a model, not diffed. A line
//! is at most 1 MiB (the plugin framing), so an encoded frame is made to fit
//! 900 KiB of base64: the quality drops, then the picture shrinks, until it
//! does.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, RgbImage, RgbaImage};
use labib_vm::Frame;

/// The most base64 text a frame may be (a line is 1 MiB with its framing).
pub const MAX_B64: usize = 900 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Jpeg,
    Png,
}

impl Format {
    pub fn parse(text: &str) -> Option<Format> {
        match text {
            "jpeg" | "jpg" => Some(Format::Jpeg),
            "png" => Some(Format::Png),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Format::Jpeg => "jpeg",
            Format::Png => "png",
        }
    }

    pub fn mime(self) -> &'static str {
        match self {
            Format::Jpeg => "image/jpeg",
            Format::Png => "image/png",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub format: Format,
    /// 1 to 100 (JPEG only).
    pub quality: u8,
    /// The picture's width is at most this (it keeps its shape); 0 is the
    /// screen's own width.
    pub max_width: u32,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            format: Format::Jpeg,
            quality: 70,
            max_width: 0,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Encoded {
    pub format: Format,
    /// Base64.
    pub data: String,
    pub width: u32,
    pub height: u32,
}

fn compress(rgb: &RgbImage, format: Format, quality: u8) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    match format {
        Format::Jpeg => JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100))
            .write_image(rgb.as_raw(), rgb.width(), rgb.height(), ExtendedColorType::Rgb8),
        Format::Png => PngEncoder::new(&mut out).write_image(
            rgb.as_raw(),
            rgb.width(),
            rgb.height(),
            ExtendedColorType::Rgb8,
        ),
    }
    .map_err(|e| e.to_string())?;
    Ok(out)
}

/// The frame as a picture the way `options` ask, fitting a line.
pub fn encode(frame: &Frame, options: &Options) -> Result<Encoded, String> {
    if frame.width == 0 || frame.height == 0 {
        return Err("the screen has no picture yet".into());
    }
    let rgba = RgbaImage::from_raw(frame.width, frame.height, frame.rgba.as_ref().clone())
        .ok_or("the picture's size does not match its bytes")?;
    let mut width = frame.width;
    if options.max_width > 0 {
        width = width.min(options.max_width.max(16));
    }
    let mut quality = options.quality.clamp(1, 100);
    let mut rgb: RgbImage = image::DynamicImage::ImageRgba8(rgba).to_rgb8();
    if width < frame.width {
        let height = ((u64::from(frame.height) * u64::from(width)) / u64::from(frame.width)).max(1);
        rgb = image::imageops::resize(&rgb, width, height as u32, FilterType::Triangle);
    }
    loop {
        let bytes = compress(&rgb, options.format, quality)?;
        let data = STANDARD.encode(&bytes);
        if data.len() <= MAX_B64 {
            return Ok(Encoded {
                format: options.format,
                data,
                width: rgb.width(),
                height: rgb.height(),
            });
        }
        // Too big for a line: less quality first, then a smaller picture.
        if options.format == Format::Jpeg && quality > 30 {
            quality = quality.saturating_sub(20).max(30);
        } else {
            let (w, h) = (rgb.width() * 3 / 4, rgb.height() * 3 / 4);
            if w < 64 || h < 64 {
                return Err("the picture does not fit a line".into());
            }
            rgb = image::imageops::resize(&rgb, w, h, FilterType::Triangle);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn frame(w: u32, h: u32, noisy: bool) -> Frame {
        let mut rgba = Vec::with_capacity((w * h * 4) as usize);
        let mut x = 12345u32;
        for i in 0..w * h {
            if noisy {
                x = x.wrapping_mul(1664525).wrapping_add(1013904223);
                rgba.extend_from_slice(&[(x >> 24) as u8, (x >> 16) as u8, (x >> 8) as u8, 255]);
            } else {
                let band = (i % w) * 4 / w;
                rgba.extend_from_slice(&[(band * 60) as u8, 100, 200, 255]);
            }
        }
        Frame {
            width: w,
            height: h,
            rgba: Arc::new(rgba),
            seq: 1,
        }
    }

    #[test]
    fn a_desktop_is_a_small_jpeg_and_can_be_shrunk() {
        let f = frame(1280, 800, false);
        let e = encode(&f, &Options::default()).unwrap();
        assert_eq!((e.width, e.height), (1280, 800));
        let bytes = STANDARD.decode(&e.data).unwrap();
        assert_eq!(&bytes[..2], &[0xff, 0xd8]);
        assert!(bytes.len() < 100_000, "{}", bytes.len());
        let small = encode(&f, &Options { max_width: 640, ..Options::default() }).unwrap();
        assert_eq!((small.width, small.height), (640, 400));
        let png = encode(&f, &Options { format: Format::Png, ..Options::default() }).unwrap();
        assert_eq!(&STANDARD.decode(png.data).unwrap()[..4], b"\x89PNG");
    }

    #[test]
    fn noise_is_made_to_fit_a_line() {
        // Noise does not compress: the encoder gives up quality, then size.
        let f = frame(1280, 800, true);
        let e = encode(&f, &Options { format: Format::Png, ..Options::default() }).unwrap();
        assert!(e.data.len() <= MAX_B64);
        assert!(e.width < 1280);
        let j = encode(&f, &Options { quality: 100, ..Options::default() }).unwrap();
        assert!(j.data.len() <= MAX_B64);
    }

    #[test]
    fn an_empty_screen_is_an_error() {
        let f = Frame {
            width: 0,
            height: 0,
            rgba: Arc::new(Vec::new()),
            seq: 0,
        };
        assert!(encode(&f, &Options::default()).is_err());
    }
}
