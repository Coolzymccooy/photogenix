//! Colour moiré: false rainbow bands where a fine weave beats against the sensor grid. The pattern is found by its
//! repeated swings in colour (a real colour edge swings once), then its colour is averaged out. Display luminance is
//! kept, so the cloth keeps its texture, and only pattern pixels are averaged, so no other colour bleeds in.

use super::{display_table, smoothstep, window, LUMA};
use crate::color::srgb_to_linear;
use crate::image_buf::LinearImage16;
use crate::recipe::EditRecipe;
use crate::retouch::blur::blur;

/// Averaging size (Gaussian sigma) at Size 0 and Size 100, as shares of the photo's long edge.
const SIGMA: [f32; 2] = [0.0008, 0.006];
const MIN_SIGMA: f32 = 1.0;
/// A swing counts when the colour departs this far from its surroundings (display values): above sensor and JPEG noise.
const SWING: f32 = 0.02;
/// Swings are counted in a window this many sigmas each way, and must come within the same distance of each other.
const WINDOW: f32 = 3.0;
/// Swings across the window at which an area starts to count as a pattern, and counts fully.
const PATTERN: [f32; 2] = [2.2, 3.5];

/// Rows cleaned at a time, so a very large photo does not need the working planes of the whole frame in memory.
const STRIP: usize = 1024;

pub fn apply(src: &LinearImage16, recipe: &EditRecipe) -> Option<LinearImage16> {
    if recipe.moire <= 1e-4 {
        return None;
    }
    let (w, h) = (src.width as usize, src.height as usize);
    let size = SIGMA[0] + (SIGMA[1] - SIGMA[0]) * recipe.moire_size / 100.0;
    let sigma = (w.max(h) as f32 * size).max(MIN_SIGMA);
    let table = display_table();
    let pixels = src.pixels.as_chunks::<3>().0;
    // How far a result can depend on other rows: two blurs and two counting windows.
    let pad = ((2.0 * WINDOW + 8.0) * sigma).ceil() as usize + 8;

    let mut out = src.clone();
    let target = out.pixels.as_chunks_mut::<3>().0;
    for y0 in (0..h).step_by(STRIP) {
        let y1 = (y0 + STRIP).min(h);
        let (top, bottom) = (y0.saturating_sub(pad), (y1 + pad).min(h));
        let rows = &pixels[top * w..bottom * w];
        clean(rows, w, sigma, recipe.moire / 100.0, &table, y0 - top, &mut target[y0 * w..y1 * w]);
    }
    Some(out)
}

/// Cleans the rows of `out`, which start `skip` rows into `pixels`; the rows around them are there to look at.
fn clean(pixels: &[[u16; 3]], w: usize, sigma: f32, amount: f32, table: &[f32], skip: usize, out: &mut [[u16; 3]]) {
    let h = pixels.len() / w;
    let luma_of = |p: &[u16; 3]| (0..3).map(|c| LUMA[c] * table[p[c] as usize]).sum::<f32>();
    // Two colour differences, red and blue against luminance.
    let plane = |c: usize| -> Vec<f32> { pixels.iter().map(|p| table[p[c] as usize] - luma_of(p)).collect() };
    let chroma = [plane(0), plane(2)];

    let mut weight = pattern(&chroma, w, h, sigma);
    weight.iter_mut().for_each(|v| *v *= amount);
    if weight.iter().all(|v| *v <= 0.0) {
        return;
    }
    let spread = blur(&weight, w, h, sigma);
    let smooth = chroma.each_ref().map(|c| {
        let weighted: Vec<f32> = c.iter().zip(&weight).map(|(v, m)| v * m).collect();
        blur(&weighted, w, h, sigma)
    });

    for (k, px) in out.iter_mut().enumerate() {
        let i = skip * w + k;
        let m = weight[i];
        if m <= 0.0 || spread[i] <= 1e-4 {
            continue;
        }
        let luma = luma_of(px);
        let [red, blue] = [0, 1].map(|c| chroma[c][i] + (smooth[c][i] / spread[i] - chroma[c][i]) * m);
        let green = -(LUMA[0] * red + LUMA[2] * blue) / LUMA[1];
        *px = [red, green, blue].map(|d| (srgb_to_linear(luma + d) * 65535.0).round() as u16);
    }
}

/// How much each pixel belongs to a repeating colour pattern (0-1).
fn pattern(chroma: &[Vec<f32>; 2], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    let r = (sigma * WINDOW).ceil() as usize;
    let mut best = vec![0.0f32; w * h];
    for c in chroma {
        let around = blur(c, w, h, sigma);
        let side: Vec<i8> = c
            .iter()
            .zip(&around)
            .map(|(v, a)| if v - a > SWING { 1 } else if v - a < -SWING { -1 } else { 0 })
            .collect();
        for along_rows in [true, false] {
            let swings = window::box_sum(&swings(&side, w, h, r, along_rows), w, h, r);
            for (i, b) in best.iter_mut().enumerate() {
                // Mean swings per line: the window's total over the lines it covers.
                let lines = if along_rows { window::span(i / w, h, r) } else { window::span(i % w, w, r) };
                *b = b.max(swings[i] as f32 / lines as f32);
            }
        }
    }
    best.iter_mut().for_each(|b| *b = smoothstep(PATTERN[0], PATTERN[1], *b));
    best
}

/// 1 where the colour has swung to the other side of its surroundings since the last swing, if that was near.
fn swings(side: &[i8], w: usize, h: usize, near: usize, along_rows: bool) -> Vec<u8> {
    let (lines, n, step, stride) = if along_rows { (h, w, w, 1) } else { (w, h, 1, w) };
    let mut out = vec![0u8; side.len()];
    for line in 0..lines {
        let mut last: Option<(i8, usize)> = None;
        for k in 0..n {
            let i = line * step + k * stride;
            if side[i] == 0 {
                continue;
            }
            if last.is_some_and(|(s, at)| s != side[i] && k - at <= near) {
                out[i] = 1;
            }
            last = Some((side[i], k));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The strips must not show: a tall photo cleaned in strips matches the same rows cleaned in one go.
    #[test]
    fn strips_join_without_a_seam() {
        let (w, h) = (60, STRIP + 400);
        let table = display_table();
        let px: Vec<[u16; 3]> = (0..w * h)
            .map(|i| {
                let band = (((i % w) as f32 * 0.9 + (i / w) as f32 * 0.4).sin() * 9000.0) as i32;
                [20000 + band, 20000, 20000 - band].map(|v| v as u16)
            })
            .collect();
        let img = LinearImage16::from_rgb16(w as u32, h as u32, px.concat(), false).unwrap();
        let recipe = EditRecipe { moire: 100.0, ..EditRecipe::default() };
        let got = apply(&img, &recipe).unwrap();
        let sigma = h as f32 * (SIGMA[0] + SIGMA[1]) / 2.0;
        let mut whole = px.clone();
        clean(&px, w, sigma, 1.0, &table, 0, &mut whole);
        assert_ne!(whole, px);
        for (a, b) in got.pixels.iter().zip(whole.as_flattened()) {
            assert!(a.abs_diff(*b) <= 2, "{a} {b}");
        }
    }

    #[test]
    fn swings_count_changes_of_side_that_are_near() {
        let row = [1, 1, 0, -1, 0, 0, 0, 0, 0, 1, -1];
        assert_eq!(swings(&row, 11, 1, 3, true), [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
        assert_eq!(swings(&row, 1, 11, 3, false), [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
    }
}
