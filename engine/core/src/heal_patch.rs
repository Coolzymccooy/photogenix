//! Healed patches (Release 5 blemish removal). The page fills blemish spots with LaMa on a neutral render of the photo
//! and sends back only small RGBA windows; the engine blends them into its own decode (raw included) before any
//! other step, so exports keep the full bit depth everywhere else.
//!
//! Binary form, little-endian: `"PGHP"`, version `1u32`, count `u32`, then per patch `x, y, w, h` (`u32` each) and
//! `w * h * 4` bytes of RGBA8. Display values; alpha is the blend. An empty blob means no patches.
//! A healed request body is `[image length u32][image bytes][patch blob]`.

use crate::color::{linear_to_srgb, srgb_to_linear};
use crate::image_buf::{EngineError, LinearImage16};

const MAGIC: &[u8; 4] = b"PGHP";
const VERSION: u32 = 1;
/// Limits keep a bad or hostile blob from asking for huge allocations.
pub const MAX_PATCHES: usize = 1024;
pub const MAX_PATCH_EDGE: u32 = 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealPatch {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub rgba: Vec<u8>,
}

fn bad(msg: &str) -> EngineError {
    EngineError::DecodeError(format!("heal patches: {msg}"))
}

fn read_u32(b: &[u8], at: usize) -> Result<u32, EngineError> {
    b.get(at..at + 4)
        .map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
        .ok_or_else(|| bad("truncated header"))
}

pub fn encode_heal_patches(patches: &[HealPatch]) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + patches.iter().map(|p| 16 + p.rgba.len()).sum::<usize>());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&VERSION.to_le_bytes());
    out.extend_from_slice(&(patches.len() as u32).to_le_bytes());
    for p in patches {
        for v in [p.x, p.y, p.w, p.h] {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.extend_from_slice(&p.rgba);
    }
    out
}

pub fn parse_heal_patches(blob: &[u8]) -> Result<Vec<HealPatch>, EngineError> {
    if blob.is_empty() {
        return Ok(Vec::new());
    }
    if blob.get(0..4) != Some(MAGIC.as_slice()) {
        return Err(bad("not a patch blob"));
    }
    if read_u32(blob, 4)? != VERSION {
        return Err(bad("unknown version"));
    }
    let count = read_u32(blob, 8)? as usize;
    if count > MAX_PATCHES {
        return Err(bad("too many patches"));
    }
    let mut at = 12;
    let mut patches = Vec::with_capacity(count);
    for _ in 0..count {
        let [x, y, w, h] = [0, 4, 8, 12].map(|o| read_u32(blob, at + o));
        let (x, y, w, h) = (x?, y?, w?, h?);
        if w == 0 || h == 0 || w > MAX_PATCH_EDGE || h > MAX_PATCH_EDGE {
            return Err(bad("patch size out of range"));
        }
        at += 16;
        let len = (w * h * 4) as usize;
        let rgba = blob.get(at..at + len).ok_or_else(|| bad("truncated pixels"))?.to_vec();
        at += len;
        patches.push(HealPatch { x, y, w, h, rgba });
    }
    if at != blob.len() {
        return Err(bad("trailing bytes"));
    }
    Ok(patches)
}

/// Splits `[image length][image][patches]`.
pub fn split_healed_body(body: &[u8]) -> Result<(&[u8], &[u8]), EngineError> {
    let len = read_u32(body, 0)? as usize;
    let image = body.get(4..4 + len).ok_or_else(|| bad("image length past the end of the body"))?;
    Ok((image, &body[4 + len..]))
}

/// A copy of `img` with each patch blended in (display values, by alpha). Patches past the edge are clipped.
pub fn apply_heal_patches(img: &LinearImage16, patches: &[HealPatch]) -> LinearImage16 {
    let mut out = img.clone();
    for p in patches {
        for py in 0..p.h {
            let y = p.y + py;
            if y >= img.height {
                break;
            }
            for px in 0..p.w {
                let x = p.x + px;
                if x >= img.width {
                    break;
                }
                let s = ((py * p.w + px) * 4) as usize;
                let a = f32::from(p.rgba[s + 3]) / 255.0;
                if a <= 0.0 {
                    continue;
                }
                let d = ((y * img.width + x) * 3) as usize;
                for c in 0..3 {
                    let old = linear_to_srgb(f32::from(out.pixels[d + c]) / 65535.0);
                    let new = old * (1.0 - a) + (f32::from(p.rgba[s + c]) / 255.0) * a;
                    out.pixels[d + c] = (srgb_to_linear(new) * 65535.0).round() as u16;
                }
            }
        }
    }
    out
}
