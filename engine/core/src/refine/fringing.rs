//! Colour fringing: the thin purple or green line a lens leaves along a high-contrast edge. A pixel loses its colour
//! when its hue is in range, there is strong contrast beside it, and the coloured area is thin (so a purple dress
//! keeps its colour right up to its own edge). Luminance is kept.

use super::{display_table, smoothstep, window, LUMA};
use crate::image_buf::LinearImage16;
use crate::recipe::EditRecipe;

/// Widest fringe, as a share of the photo's long edge.
const REACH: f32 = 0.002;
const MIN_REACH: f32 = 2.0;
/// Contrast (display luminance range within reach) at which an edge starts to count, and counts fully.
const EDGE: [f32; 2] = [0.15, 0.35];
/// How much of the surrounding window (three reaches each way) may share the hue: a fringe is a thin line, an object
/// fills half the window even at its own edge.
const THIN_WINDOW: usize = 3;
const THIN: [f32; 2] = [0.35, 0.48];
/// Colourfulness (largest minus smallest display channel) below which a pixel is grey enough already.
const COLOURED: [f32; 2] = [0.03, 0.1];
/// Softness of the hue range's ends, in degrees.
const HUE_FEATHER: f32 = 15.0;

struct Band {
    amount: f32,
    from: f32,
    to: f32,
}

impl Band {
    /// 1 inside the range, fading to 0 over the feather outside it.
    fn weight(&self, hue: f32) -> f32 {
        let width = (self.to - self.from).rem_euclid(360.0);
        let along = (hue - self.from).rem_euclid(360.0);
        if along <= width {
            return 1.0;
        }
        let outside = (along - width).min(360.0 - along);
        1.0 - smoothstep(0.0, HUE_FEATHER, outside)
    }
}

/// Hue in degrees (0-360) and colourfulness of display values.
fn hue_and_chroma(rgb: [f32; 3]) -> (f32, f32) {
    let [r, g, b] = rgb;
    let max = r.max(g).max(b);
    let chroma = max - r.min(g).min(b);
    if chroma <= 0.0 {
        return (0.0, 0.0);
    }
    let sixth = if max == r {
        (g - b) / chroma
    } else if max == g {
        (b - r) / chroma + 2.0
    } else {
        (r - g) / chroma + 4.0
    };
    ((sixth * 60.0).rem_euclid(360.0), chroma)
}

pub fn apply(src: &LinearImage16, recipe: &EditRecipe) -> Option<LinearImage16> {
    let bands: Vec<Band> = [
        (recipe.fringe_purple, recipe.fringe_purple_from, recipe.fringe_purple_to),
        (recipe.fringe_green, recipe.fringe_green_from, recipe.fringe_green_to),
    ]
    .into_iter()
    .filter(|(amount, ..)| *amount > 1e-4)
    .map(|(amount, from, to)| Band { amount: amount / 100.0, from, to })
    .collect();
    if bands.is_empty() {
        return None;
    }
    let (w, h) = (src.width as usize, src.height as usize);
    let reach = (w.max(h) as f32 * REACH).max(MIN_REACH).round() as usize;
    let table = display_table();
    let pixels = src.pixels.as_chunks::<3>().0;
    let display = |p: &[u16; 3]| p.map(|v| table[v as usize]);

    let luma: Vec<u16> = pixels
        .iter()
        .map(|p| {
            let d = display(p);
            ((LUMA[0] * d[0] + LUMA[1] * d[1] + LUMA[2] * d[2]) * 65535.0).round() as u16
        })
        .collect();
    let contrast = window::range(&luma, w, h, reach);
    drop(luma);

    let mut out = src.clone();
    for band in &bands {
        let candidate: Vec<u8> = pixels
            .iter()
            .map(|p| {
                let (hue, chroma) = hue_and_chroma(display(p));
                (band.weight(hue) * smoothstep(COLOURED[0], COLOURED[1], chroma) * 255.0).round() as u8
            })
            .collect();
        let radius = reach * THIN_WINDOW;
        let crowd = window::box_sum(&candidate, w, h, radius);
        for (i, px) in out.pixels.as_chunks_mut::<3>().0.iter_mut().enumerate() {
            if candidate[i] == 0 {
                continue;
            }
            let edge = smoothstep(EDGE[0], EDGE[1], f32::from(contrast[i]) / 65535.0);
            let area = window::span(i % w, w, radius) * window::span(i / w, h, radius);
            let share = crowd[i] as f32 / (area as f32 * 255.0);
            let thin = 1.0 - smoothstep(THIN[0], THIN[1], share);
            let weight = band.amount * edge * thin * f32::from(candidate[i]) / 255.0;
            if weight <= 0.0 {
                continue;
            }
            let rgb = px.map(f32::from);
            let grey = LUMA[0] * rgb[0] + LUMA[1] * rgb[1] + LUMA[2] * rgb[2];
            *px = rgb.map(|v| (v + (grey - v) * weight).round().clamp(0.0, 65535.0) as u16);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hue_and_range_weights() {
        assert_eq!(hue_and_chroma([0.5, 0.5, 0.5]), (0.0, 0.0));
        assert!((hue_and_chroma([0.0, 1.0, 0.0]).0 - 120.0).abs() < 1e-3);
        assert!((hue_and_chroma([1.0, 0.0, 1.0]).0 - 300.0).abs() < 1e-3);
        let band = Band { amount: 1.0, from: 330.0, to: 20.0 };
        assert_eq!([band.weight(350.0), band.weight(10.0), band.weight(90.0)], [1.0, 1.0, 0.0]);
        let soft = band.weight(25.0);
        assert!(soft > 0.5 && soft < 1.0);
        assert!((band.weight(325.0) - soft).abs() < 1e-3);
    }
}
