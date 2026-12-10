//! Local adjustments: an ordered list of layers, each blending its own adjustments into the picture through a mask.
//! Layers run after the photo's own colour stages and before its sharpening, vignette and grain.

mod mask;
mod model;
mod source_map;

pub use model::{
    sanitize_layers, AdjustmentLayer, BrushStroke, LayerAdjustments, LayerMask, LinearGradient, RadialGradient,
    RangeMask, MAX_LAYERS, MAX_LAYER_NAME, MAX_STROKES, MAX_STROKE_POINTS,
};

use crate::color::{apply_recipe_linear_rgb, linear_to_srgb, srgb_to_linear};
use crate::colour_tools::ColourTools;
use crate::image_buf::LinearImage16;
use crate::recipe::EditRecipe;
use crate::retouch::blur::blur;
use mask::{range_weight, MaskGrid};
use source_map::SourceMap;

/// Blur sizes as shares of the photo's longest side, so previews and exports look alike.
const CLARITY_RADIUS: f32 = 0.012;
const SMOOTH_FINE: f32 = 0.0008;
const SMOOTH_BASE: f32 = 0.006;
const CLARITY_STRENGTH: f32 = 0.8;
const SMOOTH_STRENGTH: f32 = 0.9;

/// The picture a layer is drawn on: the geometry stage's output, plus what it came from.
pub struct Canvas<'a> {
    pub src_w: u32,
    pub src_h: u32,
    /// The photo after crop and rotation, before any colour change (the range masks read it).
    pub picture: &'a LinearImage16,
    pub recipe: &'a EditRecipe,
}

impl Canvas<'_> {
    /// Mask weight (0-1) of every output pixel, opacity not included. `None` for a mask that covers nothing.
    pub fn weights(&self, mask: &LayerMask) -> Option<Vec<f32>> {
        let drawn = mask.fill || mask.linear.is_some() || mask.radial.is_some() || mask.strokes.iter().any(|s| !s.erase);
        if !drawn && !mask.invert {
            return None;
        }
        let grid = MaskGrid::draw(mask, self.src_w, self.src_h);
        let map = SourceMap::new(self.src_w, self.src_h, self.recipe);
        let w = self.picture.width as usize;
        let weights = self.picture.pixels.as_chunks::<3>().0.iter().enumerate().map(|(i, px)| {
            let m = grid.at(map.uv(i % w, i / w));
            if m <= 0.0 {
                return 0.0;
            }
            m * range_weight(&mask.range, px.map(|c| f32::from(c) / 65535.0))
        });
        Some(weights.collect())
    }

    /// Blends every visible layer into `buf` (linear RGB 0-1), in order.
    pub fn apply(&self, buf: &mut [[f32; 3]]) {
        for layer in &self.recipe.layers {
            if layer.enabled && layer.opacity > 1e-4 && layer.adjust != LayerAdjustments::default() {
                self.apply_layer(buf, layer);
            }
        }
    }

    fn apply_layer(&self, buf: &mut [[f32; 3]], layer: &AdjustmentLayer) {
        let Some(weights) = self.weights(&layer.mask) else { return };
        let rcp = layer.adjust.as_recipe();
        let tools = ColourTools::prepare(&rcp);
        let detail = self.detail(buf, &weights, &layer.adjust);
        let opacity = layer.opacity / 100.0;
        for (i, (px, m)) in buf.iter_mut().zip(&weights).enumerate() {
            let m = m * opacity;
            if m <= 0.0 {
                continue;
            }
            let start = match &detail {
                Some(d) => px.map(|c| srgb_to_linear(linear_to_srgb(c) + d.at(i))),
                None => *px,
            };
            let base = apply_recipe_linear_rgb(start, &rcp);
            let out = tools.as_ref().map_or(base, |t| t.apply(base));
            for (p, o) in px.iter_mut().zip(out) {
                *p += (o - *p) * m;
            }
        }
    }

    /// Clarity and smoothing: how much to lift or lower each pixel's brightness, worked out only round the mask.
    fn detail(&self, buf: &[[f32; 3]], weights: &[f32], adjust: &LayerAdjustments) -> Option<Detail> {
        if adjust.clarity.abs() <= 1e-4 && adjust.smooth <= 1e-4 {
            return None;
        }
        let w = self.picture.width as usize;
        let side = self.src_w.max(self.src_h) as f32;
        let area = Area::covering(weights, w, (side * CLARITY_RADIUS * 3.0) as usize)?;
        let luma: Vec<f32> = area
            .indices(w)
            .map(|i| {
                let [r, g, b] = buf[i].map(linear_to_srgb);
                0.2126 * r + 0.7152 * g + 0.0722 * b
            })
            .collect();
        let mut delta = vec![0.0; luma.len()];
        if adjust.clarity.abs() > 1e-4 {
            let around = blur(&luma, area.w, area.h, side * CLARITY_RADIUS);
            let a = adjust.clarity / 100.0 * CLARITY_STRENGTH;
            for ((d, l), soft) in delta.iter_mut().zip(&luma).zip(&around) {
                // Strongest in the midtones, so highlights and shadows do not clip.
                *d += a * (l - soft) * 4.0 * l * (1.0 - l);
            }
        }
        if adjust.smooth > 1e-4 {
            let fine = blur(&luma, area.w, area.h, side * SMOOTH_FINE);
            let base = blur(&luma, area.w, area.h, side * SMOOTH_BASE);
            let a = adjust.smooth / 100.0 * SMOOTH_STRENGTH;
            for ((d, f), b) in delta.iter_mut().zip(&fine).zip(&base) {
                // Large steps are edges, not texture: leave them.
                let step = f - b;
                *d -= a * step * (1.0 - ((step.abs() - 0.06) / 0.12).clamp(0.0, 1.0));
            }
        }
        Some(Detail { area, picture_w: w, delta })
    }
}

struct Area {
    x0: usize,
    y0: usize,
    w: usize,
    h: usize,
}

impl Area {
    /// The box holding every covered pixel, plus `pad` on each side.
    fn covering(weights: &[f32], w: usize, pad: usize) -> Option<Self> {
        let h = weights.len() / w;
        let (mut x0, mut x1, mut y0, mut y1) = (w, 0, h, 0);
        for (i, _) in weights.iter().enumerate().filter(|(_, m)| **m > 0.0) {
            let (x, y) = (i % w, i / w);
            (x0, x1, y0, y1) = (x0.min(x), x1.max(x + 1), y0.min(y), y1.max(y + 1));
        }
        if x1 <= x0 {
            return None;
        }
        let (x0, y0) = (x0.saturating_sub(pad), y0.saturating_sub(pad));
        Some(Self { x0, y0, w: (x1 + pad).min(w) - x0, h: (y1 + pad).min(h) - y0 })
    }

    /// Picture indices of the box's pixels, row by row.
    fn indices(&self, picture_w: usize) -> impl Iterator<Item = usize> + '_ {
        (0..self.h).flat_map(move |y| (0..self.w).map(move |x| (self.y0 + y) * picture_w + self.x0 + x))
    }
}

struct Detail {
    area: Area,
    picture_w: usize,
    delta: Vec<f32>,
}

impl Detail {
    /// Only asked for covered pixels, which the area always holds.
    fn at(&self, i: usize) -> f32 {
        let (x, y) = (i % self.picture_w, i / self.picture_w);
        self.delta[(y - self.area.y0) * self.area.w + x - self.area.x0]
    }
}
