//! Draws a layer's mask. The mask lives on a grid whose longest side is always `GRID` cells, whatever the size of
//! the photo, so a small preview and a full-size export sample the very same mask.

use super::model::{BrushStroke, LayerMask, LinearGradient, RadialGradient, RangeMask};
use crate::color::linear_to_srgb;

const GRID: usize = 1024;

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Mask weights over the whole source photo, before the range is applied.
pub struct MaskGrid {
    gw: usize,
    gh: usize,
    cells: Vec<f32>,
}

impl MaskGrid {
    /// `w` and `h` are the source photo's size; only their ratio matters.
    pub fn draw(mask: &LayerMask, w: u32, h: u32) -> Self {
        let scale = GRID as f32 / w.max(h).max(1) as f32;
        let gw = ((w as f32 * scale).round() as usize).clamp(1, GRID);
        let gh = ((h as f32 * scale).round() as usize).clamp(1, GRID);
        let mut grid = Self { gw, gh, cells: vec![if mask.fill { 1.0 } else { 0.0 }; gw * gh] };
        if let Some(l) = &mask.linear {
            grid.draw_linear(l);
        }
        if let Some(r) = &mask.radial {
            grid.draw_radial(r);
        }
        for s in &mask.strokes {
            grid.draw_stroke(s);
        }
        if mask.invert {
            for c in &mut grid.cells {
                *c = 1.0 - *c;
            }
        }
        grid
    }

    fn to_grid(&self, p: [f32; 2]) -> [f32; 2] {
        [p[0] * self.gw as f32, p[1] * self.gh as f32]
    }

    /// Raises every cell to at least `weight(centre of the cell)`.
    fn union(&mut self, weight: impl Fn([f32; 2]) -> f32) {
        for gy in 0..self.gh {
            for gx in 0..self.gw {
                let c = &mut self.cells[gy * self.gw + gx];
                *c = c.max(weight([gx as f32 + 0.5, gy as f32 + 0.5]));
            }
        }
    }

    fn draw_linear(&mut self, g: &LinearGradient) {
        let (a, b) = (self.to_grid(g.start), self.to_grid(g.end));
        let d = [b[0] - a[0], b[1] - a[1]];
        let len2 = d[0] * d[0] + d[1] * d[1];
        if len2 <= 0.0 {
            return;
        }
        self.union(|p| 1.0 - smoothstep(0.0, 1.0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len2));
    }

    fn draw_radial(&mut self, g: &RadialGradient) {
        let c = self.to_grid(g.centre);
        let (rx, ry) = (g.radius[0] * self.gw as f32, g.radius[1] * self.gw as f32);
        let (sin, cos) = libm::sincosf(g.angle.to_radians());
        let inner = 1.0 - (g.feather / 100.0).max(0.01);
        self.union(|p| {
            let (dx, dy) = (p[0] - c[0], p[1] - c[1]);
            let (ex, ey) = ((dx * cos + dy * sin) / rx, (dy * cos - dx * sin) / ry);
            1.0 - smoothstep(inner, 1.0, (ex * ex + ey * ey).sqrt())
        });
    }

    /// A stroke does not build up on itself: each cell takes the brush once, where the path passes nearest.
    fn draw_stroke(&mut self, s: &BrushStroke) {
        let pts: Vec<[f32; 2]> = s.points.iter().map(|p| self.to_grid(*p)).collect();
        let Some(first) = pts.first() else { return };
        // A brush thinner than a cell would fall between the samples.
        let radius = (s.radius * self.gw as f32).max(1.0);
        let inner = (radius * s.hardness / 100.0).min(radius - 1.0).max(0.0);
        let flow = s.flow / 100.0;

        let (mut lo, mut hi) = (*first, *first);
        for p in &pts {
            for i in 0..2 {
                lo[i] = lo[i].min(p[i]);
                hi[i] = hi[i].max(p[i]);
            }
        }
        let (bx0, bx1) = cell_span(lo[0] - radius, hi[0] + radius, self.gw);
        let (by0, by1) = cell_span(lo[1] - radius, hi[1] + radius, self.gh);
        if bx0 >= bx1 || by0 >= by1 {
            return;
        }
        let bw = bx1 - bx0;
        let mut nearest = vec![f32::MAX; bw * (by1 - by0)];
        let last = pts.len() - 1;
        for i in 0..pts.len().max(2) - 1 {
            let (a, b) = (pts[i], pts[(i + 1).min(last)]);
            let d = [b[0] - a[0], b[1] - a[1]];
            let len2 = d[0] * d[0] + d[1] * d[1];
            let (x0, x1) = cell_span(a[0].min(b[0]) - radius, a[0].max(b[0]) + radius, self.gw);
            let (y0, y1) = cell_span(a[1].min(b[1]) - radius, a[1].max(b[1]) + radius, self.gh);
            for y in y0..y1 {
                for x in x0..x1 {
                    let (px, py) = (x as f32 + 0.5 - a[0], y as f32 + 0.5 - a[1]);
                    let t = if len2 > 0.0 { ((px * d[0] + py * d[1]) / len2).clamp(0.0, 1.0) } else { 0.0 };
                    let (ex, ey) = (px - t * d[0], py - t * d[1]);
                    let cell = &mut nearest[(y - by0) * bw + x - bx0];
                    *cell = cell.min(ex * ex + ey * ey);
                }
            }
        }
        for (i, d2) in nearest.iter().enumerate() {
            if *d2 >= radius * radius {
                continue;
            }
            let m = flow * (1.0 - smoothstep(inner, radius, d2.sqrt()));
            let c = &mut self.cells[(by0 + i / bw) * self.gw + bx0 + i % bw];
            *c = if s.erase { *c * (1.0 - m) } else { *c + (1.0 - *c) * m };
        }
    }

    /// Mask weight at a normalised source position; positions outside the photo take the nearest edge.
    pub fn at(&self, uv: [f32; 2]) -> f32 {
        let fx = (uv[0] * self.gw as f32 - 0.5).clamp(0.0, (self.gw - 1) as f32);
        let fy = (uv[1] * self.gh as f32 - 0.5).clamp(0.0, (self.gh - 1) as f32);
        let (x0, y0) = (fx as usize, fy as usize);
        let (x1, y1) = ((x0 + 1).min(self.gw - 1), (y0 + 1).min(self.gh - 1));
        let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
        let c = |x: usize, y: usize| self.cells[y * self.gw + x];
        let top = c(x0, y0) + (c(x1, y0) - c(x0, y0)) * tx;
        let bottom = c(x0, y1) + (c(x1, y1) - c(x0, y1)) * tx;
        top + (bottom - top) * ty
    }
}

/// Cells whose centres may lie between `lo` and `hi`, as a half-open range inside `0..n`.
fn cell_span(lo: f32, hi: f32, n: usize) -> (usize, usize) {
    let clamp = |v: f32| v.clamp(0.0, n as f32) as usize;
    (clamp(libm::floorf(lo)), clamp(libm::ceilf(hi)))
}

/// Share of the mask kept for a pixel of the unadjusted photo (linear RGB 0-1).
pub fn range_weight(range: &RangeMask, linear: [f32; 3]) -> f32 {
    let has_luma = range.luma_min > 0.0 || range.luma_max < 100.0;
    if !has_luma && range.colour.is_none() {
        return 1.0;
    }
    let d = linear.map(linear_to_srgb);
    let luma = |c: [f32; 3]| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let y = luma(d);
    let mut w = 1.0;
    if has_luma {
        let soft = (range.luma_feather / 100.0).max(0.002);
        let (min, max) = (range.luma_min / 100.0, range.luma_max / 100.0);
        if min > 0.0 {
            w *= smoothstep(min - soft, min, y);
        }
        if max < 1.0 {
            w *= 1.0 - smoothstep(max, max + soft, y);
        }
    }
    if let Some(c) = range.colour {
        // Distance in colour difference, with brightness counting for less: shading should not split an object.
        let yc = luma(c);
        let (dy, dr, db) = (0.3 * (y - yc), (d[0] - y) - (c[0] - yc), (d[2] - y) - (c[2] - yc));
        let reach = 0.02 + 0.4 * range.colour_tolerance / 100.0;
        w *= 1.0 - smoothstep(reach * 0.5, reach, (dy * dy + dr * dr + db * db).sqrt());
    }
    w
}
