//! Export watermark. The page turns text or a logo into RGBA pixels once; the engine places, scales and blends them
//! at the export's real size, so JPEG and TIFF, desktop and web, all carry the same mark. Never part of the preview.
//!
//! Binary form, little-endian: `"PGWM"`, version `u32`, anchor `u32`, size, margin and opacity (`f32`, 0-1),
//! `w, h` (`u32`), then `w * h * 4` bytes of straight-alpha RGBA8 in display values. An empty blob means no mark.
//! A marked export's body is `[image length u32][image][patches length u32][heal patches][watermark]`.

use crate::color::{linear_to_srgb, srgb_to_linear};
use crate::image_buf::EngineError;

const MAGIC: &[u8; 4] = b"PGWM";
const VERSION: u32 = 1;
const HEADER: usize = 32;
/// Keeps a bad blob from asking for huge allocations.
pub const MAX_WATERMARK_EDGE: u32 = 4096;

#[derive(Debug, Clone, PartialEq)]
pub struct Watermark {
    pub w: u32,
    pub h: u32,
    /// Straight-alpha RGBA8, display values.
    pub rgba: Vec<u8>,
    /// 0-8, left to right then top to bottom (0 top left, 4 centre, 8 bottom right).
    pub anchor: u32,
    /// The mark's long edge as a share of the photo's long edge.
    pub size: f32,
    /// Gap to the photo's edges as a share of the photo's long edge.
    pub margin: f32,
    pub opacity: f32,
}

/// Where a mark lands on a photo, in photo pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MarkRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

impl Watermark {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(HEADER + self.rgba.len());
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&VERSION.to_le_bytes());
        out.extend_from_slice(&self.anchor.to_le_bytes());
        for v in [self.size, self.margin, self.opacity] {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.extend_from_slice(&self.w.to_le_bytes());
        out.extend_from_slice(&self.h.to_le_bytes());
        out.extend_from_slice(&self.rgba);
        out
    }
}

fn bad(msg: &str) -> EngineError {
    EngineError::DecodeError(format!("watermark: {msg}"))
}

fn read_4(b: &[u8], at: usize) -> Result<[u8; 4], EngineError> {
    b.get(at..at + 4).map(|s| [s[0], s[1], s[2], s[3]]).ok_or_else(|| bad("truncated"))
}

fn read_u32(b: &[u8], at: usize) -> Result<u32, EngineError> {
    read_4(b, at).map(u32::from_le_bytes)
}

fn read_share(b: &[u8], at: usize) -> Result<f32, EngineError> {
    let v = f32::from_le_bytes(read_4(b, at)?);
    if v.is_finite() {
        Ok(v.clamp(0.0, 1.0))
    } else {
        Err(bad("setting is not a number"))
    }
}

pub fn parse_watermark(blob: &[u8]) -> Result<Option<Watermark>, EngineError> {
    if blob.is_empty() {
        return Ok(None);
    }
    if blob.get(0..4) != Some(MAGIC.as_slice()) {
        return Err(bad("not a watermark"));
    }
    if read_u32(blob, 4)? != VERSION {
        return Err(bad("unknown version"));
    }
    let anchor = read_u32(blob, 8)?;
    if anchor > 8 {
        return Err(bad("position out of range"));
    }
    let (size, margin, opacity) = (read_share(blob, 12)?, read_share(blob, 16)?, read_share(blob, 20)?);
    let (w, h) = (read_u32(blob, 24)?, read_u32(blob, 28)?);
    if w == 0 || h == 0 || w > MAX_WATERMARK_EDGE || h > MAX_WATERMARK_EDGE {
        return Err(bad("size out of range"));
    }
    if blob.len() != HEADER + (w as usize) * (h as usize) * 4 {
        return Err(bad("pixel count does not match its size"));
    }
    Ok(Some(Watermark { w, h, rgba: blob[HEADER..].to_vec(), anchor, size, margin, opacity }))
}

/// Builds `[image length][image][patches length][patches][watermark]`.
pub fn join_export_body(image: &[u8], patches: &[u8], watermark: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + image.len() + patches.len() + watermark.len());
    for part in [image, patches] {
        out.extend_from_slice(&(part.len() as u32).to_le_bytes());
        out.extend_from_slice(part);
    }
    out.extend_from_slice(watermark);
    out
}

fn take_part(b: &[u8]) -> Result<(&[u8], &[u8]), EngineError> {
    let len = read_u32(b, 0)? as usize;
    let rest = &b[4..];
    if len > rest.len() {
        return Err(bad("export body part past the end"));
    }
    Ok(rest.split_at(len))
}

/// Splits an export body into image, heal patches and watermark.
pub fn split_export_body(body: &[u8]) -> Result<(&[u8], &[u8], &[u8]), EngineError> {
    let (image, rest) = take_part(body)?;
    let (patches, watermark) = take_part(rest)?;
    Ok((image, patches, watermark))
}

/// The mark's box on a `photo_w` x `photo_h` photo: its long edge is `size` of the photo's, shrunk when needed so it
/// always fits inside the margins.
pub fn place(photo_w: u32, photo_h: u32, m: &Watermark) -> MarkRect {
    let long = photo_w.max(photo_h) as f32;
    let max_margin = (photo_w.min(photo_h) - 1) / 2;
    let margin = ((long * m.margin).round() as u32).min(max_margin);
    let (room_w, room_h) = (photo_w - 2 * margin, photo_h - 2 * margin);
    let (mw, mh) = (m.w as f32, m.h as f32);
    let scale = (long * m.size / mw.max(mh)).min(room_w as f32 / mw).min(room_h as f32 / mh);
    let w = ((mw * scale).round() as u32).clamp(1, room_w);
    let h = ((mh * scale).round() as u32).clamp(1, room_h);
    let along = |cell: u32, full: u32, mark: u32| match cell {
        0 => margin,
        1 => (full - mark) / 2,
        _ => full - mark - margin,
    };
    MarkRect { x: along(m.anchor % 3, photo_w, w), y: along(m.anchor / 3, photo_h, h), w, h }
}

/// Source samples and weights behind each output pixel: a box average when shrinking, linear when enlarging.
fn axis_weights(src: u32, dst: u32) -> Vec<Vec<(usize, f32)>> {
    let ratio = src as f32 / dst as f32;
    let last = src - 1;
    (0..dst)
        .map(|d| {
            if ratio >= 1.0 {
                let (a, b) = (d as f32 * ratio, ((d + 1) as f32 * ratio).min(src as f32));
                let span = (b - a).max(1e-6);
                let end = (libm::ceilf(b) as u32).clamp(1, src);
                ((a as u32).min(last)..end)
                    .map(|s| (s as usize, ((b.min((s + 1) as f32) - a.max(s as f32)).max(0.0)) / span))
                    .collect()
            } else {
                let c = ((d as f32 + 0.5) * ratio - 0.5).clamp(0.0, last as f32);
                let s = (c as u32).min(last);
                let t = c - s as f32;
                vec![(s as usize, 1.0 - t), ((s + 1).min(last) as usize, t)]
            }
        })
        .collect()
}

/// The mark resized to `w` x `h`, premultiplied so transparent pixels never tint the edges.
fn resample(m: &Watermark, w: u32, h: u32) -> Vec<[f32; 4]> {
    let premul = |x: usize, y: usize| -> [f32; 4] {
        let i = (y * m.w as usize + x) * 4;
        let a = f32::from(m.rgba[i + 3]) / 255.0;
        let c = |k: usize| f32::from(m.rgba[i + k]) / 255.0 * a;
        [c(0), c(1), c(2), a]
    };
    let cols = axis_weights(m.w, w);
    let rows = axis_weights(m.h, h);
    let narrow: Vec<[f32; 4]> = (0..m.h as usize)
        .flat_map(|y| {
            cols.iter()
                .map(move |ws| weighted(ws.iter().map(|&(x, k)| (premul(x, y), k))))
                .collect::<Vec<_>>()
        })
        .collect();
    let w = w as usize;
    rows.iter()
        .flat_map(|ws| {
            let narrow = &narrow;
            (0..w).map(move |x| weighted(ws.iter().map(|&(y, k)| (narrow[y * w + x], k))))
        })
        .collect()
}

fn weighted(samples: impl Iterator<Item = ([f32; 4], f32)>) -> [f32; 4] {
    samples.fold([0.0; 4], |acc, (c, k)| [0, 1, 2, 3].map(|i| acc[i] + c[i] * k))
}

/// Blends the mark into a rendered linear buffer. The blend itself is in display values, like the preview.
pub(crate) fn apply_watermark(linear: &mut [[f32; 3]], photo_w: u32, photo_h: u32, m: &Watermark) {
    if m.opacity <= 0.0 || photo_w == 0 || photo_h == 0 {
        return;
    }
    let r = place(photo_w, photo_h, m);
    let mark = resample(m, r.w, r.h);
    for y in 0..r.h as usize {
        for x in 0..r.w as usize {
            let c = mark[y * r.w as usize + x].map(|v| v * m.opacity);
            if c[3] <= 0.0 {
                continue;
            }
            let at = (r.y as usize + y) * photo_w as usize + r.x as usize + x;
            let keep = 1.0 - c[3];
            let p = linear[at];
            linear[at] = [0, 1, 2].map(|i| srgb_to_linear(linear_to_srgb(p[i]) * keep + c[i]));
        }
    }
}
