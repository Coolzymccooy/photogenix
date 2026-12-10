//! Refine tools that clean up the source image: colour fringing and colour moiré. They run before crop and rotation,
//! with window sizes taken from the photo's long edge, so a small preview and a full-size export get the same look.

mod fringing;
mod moire;
mod window;

use crate::color::linear_to_srgb;
use crate::image_buf::LinearImage16;
use crate::recipe::EditRecipe;

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// Cleaned copy of `src`, or `None` when neither tool is on. `recipe` is already sanitised.
pub fn apply(src: &LinearImage16, recipe: &EditRecipe) -> Option<LinearImage16> {
    let fringed = fringing::apply(src, recipe);
    let cleaned = moire::apply(fringed.as_ref().unwrap_or(src), recipe);
    cleaned.or(fringed)
}

/// Display value (sRGB-encoded) of every 16-bit linear value: far cheaper than encoding each pixel.
fn display_table() -> Vec<f32> {
    (0..=u16::MAX).map(|v| linear_to_srgb(f32::from(v) / 65535.0)).collect()
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
