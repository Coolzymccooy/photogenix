//! Where each pixel of the cropped, turned and straightened picture came from in the source photo. The inverse of
//! `apply_geometry` in `image_buf.rs`; `tests/layers.rs` holds the two together.

use crate::recipe::EditRecipe;

pub struct SourceMap {
    src: [f32; 2],
    /// Size after the 90-degree turns.
    turned: [f32; 2],
    crop: [f32; 2],
    steps: i32,
    flip: [bool; 2],
    warp: Option<Warp>,
}

struct Warp {
    cos: f32,
    sin: f32,
    kv: f32,
    kh: f32,
}

impl SourceMap {
    /// Expects a sanitised recipe.
    pub fn new(w: u32, h: u32, r: &EditRecipe) -> Self {
        let steps = r.rotate_90_steps.rem_euclid(4);
        let (rw, rh) = if steps % 2 == 1 { (h, w) } else { (w, h) };
        let crop = |share: f32, n: u32| ((share * n as f32).round() as u32).min(n.saturating_sub(1)) as f32;
        let has_warp = r.rotation_deg.abs() > 1e-4 || r.keystone_v.abs() > 1e-4 || r.keystone_h.abs() > 1e-4;
        let rad = -r.rotation_deg * core::f32::consts::PI / 180.0;
        Self {
            src: [w as f32, h as f32],
            turned: [rw as f32, rh as f32],
            crop: [crop(r.crop_x, rw), crop(r.crop_y, rh)],
            steps,
            flip: [r.flip_h, r.flip_v],
            warp: has_warp.then(|| Warp {
                cos: libm::cosf(rad),
                sin: libm::sinf(rad),
                kv: r.keystone_v / 100.0 * 0.45,
                kh: r.keystone_h / 100.0 * 0.45,
            }),
        }
    }

    /// Normalised source position of the centre of output pixel (x, y).
    pub fn uv(&self, x: usize, y: usize) -> [f32; 2] {
        let [rw, rh] = self.turned;
        let (mut ox, mut oy) = (self.crop[0] + x as f32, self.crop[1] + y as f32);
        if let Some(w) = &self.warp {
            let (cx, cy) = ((rw - 1.0) * 0.5, (rh - 1.0) * 0.5);
            let (half_w, half_h) = ((rw * 0.5).max(1.0), (rh * 0.5).max(1.0));
            let (nx, ny) = ((ox - cx) / half_w, (oy - cy) / half_h);
            let denom = (1.0 + w.kv * ny + w.kh * nx).max(0.25);
            let (rx, ry) = (nx / denom * half_w, ny / denom * half_h);
            ox = rx * w.cos - ry * w.sin + cx;
            oy = rx * w.sin + ry * w.cos + cy;
        }
        let [sw, sh] = self.src;
        let (sx, sy) = match self.steps {
            1 => (oy, sh - 1.0 - ox),
            2 => (sw - 1.0 - ox, sh - 1.0 - oy),
            3 => (sw - 1.0 - oy, ox),
            _ => (ox, oy),
        };
        let sx = if self.flip[0] { sw - 1.0 - sx } else { sx };
        let sy = if self.flip[1] { sh - 1.0 - sy } else { sy };
        [(sx + 0.5) / sw, (sy + 0.5) / sh]
    }
}
