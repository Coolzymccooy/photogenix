//! Release 4 colour tools, applied per pixel after the base tone and colour stage:
//! Colour editor -> Colour balance -> Black and white -> Levels -> Curve.
//!
//! Levels, curves and colour balance work on display values (sRGB-encoded 0-1), as photographers read them on
//! a histogram. Lightness changes work on linear light, so they behave like exposure. Everything is prepared once
//! per render (curve tables, band weights) so the per-pixel work stays cheap.

use crate::color::{linear_to_srgb, srgb_to_linear};
use crate::recipe::{EditRecipe, HSL_BANDS};

/// Colour editor band centres (degrees): red, orange, yellow, green, aqua, blue, purple, magenta.
const HSL_CENTRES: [f32; HSL_BANDS] = [0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0];
/// Black and white sensitivity centres: red, yellow, green, cyan, blue, magenta.
const BW_CENTRES: [f32; 6] = [0.0, 60.0, 120.0, 180.0, 240.0, 300.0];
/// Largest hue turn of a colour editor band at +/-100.
const HSL_MAX_HUE_TURN: f32 = 30.0;
/// Largest lightness change of a band at +/-100, in stops.
const HSL_MAX_LIGHTNESS_EV: f32 = 1.0;
/// Largest black-and-white sensitivity change at +/-100 for a fully saturated colour, in stops.
const BW_MAX_EV: f32 = 1.5;
/// How far colour balance moves a pixel at amount 100, in display units.
const CB_STRENGTH: f32 = 0.2;
const CURVE_LUT: usize = 1024;

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

#[inline]
fn luma(c: [f32; 3]) -> f32 {
    LUMA[0] * c[0] + LUMA[1] * c[1] + LUMA[2] * c[2]
}

#[inline]
fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn to_display(c: [f32; 3]) -> [f32; 3] {
    c.map(linear_to_srgb)
}

fn to_linear(c: [f32; 3]) -> [f32; 3] {
    c.map(srgb_to_linear)
}

/// HSV hue (degrees) and saturation (0-1) of a display colour.
fn hue_sat(c: [f32; 3]) -> (f32, f32) {
    let max = c[0].max(c[1]).max(c[2]);
    let min = c[0].min(c[1]).min(c[2]);
    let delta = max - min;
    if max <= 1e-6 || delta <= 1e-6 {
        return (0.0, 0.0);
    }
    let h = if max == c[0] {
        60.0 * ((c[1] - c[2]) / delta)
    } else if max == c[1] {
        60.0 * ((c[2] - c[0]) / delta + 2.0)
    } else {
        60.0 * ((c[0] - c[1]) / delta + 4.0)
    };
    (h.rem_euclid(360.0), delta / max)
}

/// Weight of each band for a hue: linear between neighbouring centres, so the weights always sum to 1.
fn band_weights<const N: usize>(hue: f32, centres: &[f32; N]) -> [f32; N] {
    let mut w = [0.0; N];
    for i in 0..N {
        let a = centres[i];
        let b = if i + 1 < N { centres[i + 1] } else { centres[0] + 360.0 };
        let h = if hue < a { hue + 360.0 } else { hue };
        if h >= a && h < b {
            let t = (h - a) / (b - a);
            w[i] = 1.0 - t;
            w[(i + 1) % N] = t;
            break;
        }
    }
    w
}

fn dot<const N: usize>(w: &[f32; N], v: &[f32; N]) -> f32 {
    w.iter().zip(v).map(|(a, b)| a * b).sum()
}

/// Turns a colour about the grey axis by `deg` degrees (red towards yellow for positive angles).
fn rotate_hue(c: [f32; 3], deg: f32) -> [f32; 3] {
    let (s, co) = libm::sincosf(deg.to_radians());
    let k = 1.0 / 3.0;
    let sq = libm::sqrtf(k);
    let m = [
        [co + (1.0 - co) * k, k * (1.0 - co) - sq * s, k * (1.0 - co) + sq * s],
        [k * (1.0 - co) + sq * s, co + k * (1.0 - co), k * (1.0 - co) - sq * s],
        [k * (1.0 - co) - sq * s, k * (1.0 - co) + sq * s, co + k * (1.0 - co)],
    ];
    [0, 1, 2].map(|r| m[r][0] * c[0] + m[r][1] * c[1] + m[r][2] * c[2])
}

/// Monotone cubic (Fritsch-Carlson) through sorted points, tabulated over 0-1; flat beyond the end points.
fn curve_table(points: &[[f32; 2]]) -> Option<Vec<f32>> {
    if points.len() < 2 {
        return None;
    }
    let n = points.len();
    let x: Vec<f32> = points.iter().map(|p| p[0]).collect();
    let y: Vec<f32> = points.iter().map(|p| p[1]).collect();
    let d: Vec<f32> = (0..n - 1).map(|i| (y[i + 1] - y[i]) / (x[i + 1] - x[i])).collect();
    let mut m = vec![0.0f32; n];
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for i in 1..n - 1 {
        m[i] = if d[i - 1] * d[i] <= 0.0 { 0.0 } else { (d[i - 1] + d[i]) / 2.0 };
    }
    for i in 0..n - 1 {
        if d[i] == 0.0 {
            m[i] = 0.0;
            m[i + 1] = 0.0;
            continue;
        }
        let a = m[i] / d[i];
        let b = m[i + 1] / d[i];
        let s = a * a + b * b;
        if s > 9.0 {
            let t = 3.0 / libm::sqrtf(s);
            m[i] = t * a * d[i];
            m[i + 1] = t * b * d[i];
        }
    }
    let eval = |v: f32| -> f32 {
        if v <= x[0] {
            return y[0];
        }
        if v >= x[n - 1] {
            return y[n - 1];
        }
        let i = (0..n - 1).find(|&i| v < x[i + 1]).unwrap_or(n - 2);
        let h = x[i + 1] - x[i];
        let t = (v - x[i]) / h;
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * y[i]
            + (t3 - 2.0 * t2 + t) * h * m[i]
            + (-2.0 * t3 + 3.0 * t2) * y[i + 1]
            + (t3 - t2) * h * m[i + 1]
    };
    Some((0..=CURVE_LUT).map(|i| eval(i as f32 / CURVE_LUT as f32).clamp(0.0, 1.0)).collect())
}

fn lookup(table: &[f32], v: f32) -> f32 {
    let pos = v.clamp(0.0, 1.0) * CURVE_LUT as f32;
    let i = (pos as usize).min(CURVE_LUT - 1);
    let t = pos - i as f32;
    table[i] + (table[i + 1] - table[i]) * t
}

struct Levels {
    in_black: f32,
    in_range: f32,
    inv_gamma: f32,
    out_black: f32,
    out_range: f32,
}

impl Levels {
    fn apply(&self, v: f32) -> f32 {
        let t = ((v - self.in_black) / self.in_range).clamp(0.0, 1.0);
        let t = if (self.inv_gamma - 1.0).abs() > 1e-6 { libm::powf(t, self.inv_gamma) } else { t };
        self.out_black + t * self.out_range
    }
}

struct Hsl {
    hue: [f32; HSL_BANDS],
    sat: [f32; HSL_BANDS],
    light: [f32; HSL_BANDS],
}

struct Balance {
    shadow: [f32; 3],
    mid: [f32; 3],
    high: [f32; 3],
}

/// Luma-neutral push towards a hue, `amount` 0-100.
fn balance_vector(hue: f32, amount: f32) -> [f32; 3] {
    if amount <= 1e-5 {
        return [0.0; 3];
    }
    let pure = hue_colour(hue);
    let y = luma(pure);
    pure.map(|c| (c - y) * amount / 100.0 * CB_STRENGTH)
}

/// Fully saturated display colour for a hue.
fn hue_colour(hue: f32) -> [f32; 3] {
    let h = hue.rem_euclid(360.0) / 60.0;
    let x = 1.0 - (h % 2.0 - 1.0).abs();
    match h as u32 {
        0 => [1.0, x, 0.0],
        1 => [x, 1.0, 0.0],
        2 => [0.0, 1.0, x],
        3 => [0.0, x, 1.0],
        4 => [x, 0.0, 1.0],
        _ => [1.0, 0.0, x],
    }
}

/// The colour tools of one recipe, ready to run on every pixel. `None` when every tool is neutral.
pub struct ColourTools {
    hsl: Option<Hsl>,
    balance: Option<Balance>,
    bw: Option<[f32; 6]>,
    levels: Option<Levels>,
    curve_rgb: Option<Vec<f32>>,
    curve_channels: [Option<Vec<f32>>; 3],
}

impl ColourTools {
    /// Expects a sanitised recipe.
    pub fn prepare(r: &EditRecipe) -> Option<Self> {
        let any = |v: &[f32]| v.iter().any(|x| x.abs() > 1e-4);
        let hsl = (any(&r.hsl_hue) || any(&r.hsl_saturation) || any(&r.hsl_lightness)).then_some(Hsl {
            hue: r.hsl_hue,
            sat: r.hsl_saturation,
            light: r.hsl_lightness,
        });
        let balance = (r.cb_shadow_amount > 1e-4 || r.cb_mid_amount > 1e-4 || r.cb_highlight_amount > 1e-4).then(|| Balance {
            shadow: balance_vector(r.cb_shadow_hue, r.cb_shadow_amount),
            mid: balance_vector(r.cb_mid_hue, r.cb_mid_amount),
            high: balance_vector(r.cb_highlight_hue, r.cb_highlight_amount),
        });
        let bw = r.bw_enabled.then_some([r.bw_red, r.bw_yellow, r.bw_green, r.bw_cyan, r.bw_blue, r.bw_magenta]);
        let levels_on = r.levels_in_black > 1e-4
            || r.levels_in_white < 255.0 - 1e-4
            || (r.levels_gamma - 1.0).abs() > 1e-4
            || r.levels_out_black > 1e-4
            || r.levels_out_white < 255.0 - 1e-4;
        let levels = levels_on.then(|| Levels {
            in_black: r.levels_in_black / 255.0,
            in_range: (r.levels_in_white - r.levels_in_black).max(2.0) / 255.0,
            inv_gamma: 1.0 / r.levels_gamma,
            out_black: r.levels_out_black / 255.0,
            out_range: (r.levels_out_white - r.levels_out_black) / 255.0,
        });
        let tools = Self {
            hsl,
            balance,
            bw,
            levels,
            curve_rgb: curve_table(&r.curve_rgb),
            curve_channels: [curve_table(&r.curve_red), curve_table(&r.curve_green), curve_table(&r.curve_blue)],
        };
        let active = tools.hsl.is_some()
            || tools.balance.is_some()
            || tools.bw.is_some()
            || tools.levels.is_some()
            || tools.curve_rgb.is_some()
            || tools.curve_channels.iter().any(Option::is_some);
        active.then_some(tools)
    }

    /// Runs the tools on one linear RGB pixel (0-1) and returns linear RGB.
    pub fn apply(&self, linear: [f32; 3]) -> [f32; 3] {
        let mut lin = linear;
        if let Some(h) = &self.hsl {
            lin = apply_hsl(h, lin);
        }
        if let Some(b) = &self.balance {
            let d = to_display(lin);
            let y = luma(d).clamp(0.0, 1.0);
            let ws = 1.0 - smoothstep(0.0, 0.55, y);
            let wh = smoothstep(0.45, 1.0, y);
            let wm = (1.0 - ((y - 0.5) * 2.0).powi(2)).max(0.0);
            let out = [0, 1, 2].map(|i| d[i] + ws * b.shadow[i] + wm * b.mid[i] + wh * b.high[i]);
            lin = to_linear(out);
        }
        if let Some(sens) = &self.bw {
            let (hue, sat) = hue_sat(to_display(lin));
            let ev = dot(&band_weights(hue, &BW_CENTRES), sens) / 100.0 * sat * BW_MAX_EV;
            let grey = (luma(lin) * libm::exp2f(ev)).clamp(0.0, 1.0);
            lin = [grey; 3];
        }
        if self.levels.is_some() || self.curve_rgb.is_some() || self.curve_channels.iter().any(Option::is_some) {
            let mut d = to_display(lin);
            if let Some(l) = &self.levels {
                d = d.map(|v| l.apply(v));
            }
            if let Some(t) = &self.curve_rgb {
                d = d.map(|v| lookup(t, v));
            }
            for (i, t) in self.curve_channels.iter().enumerate() {
                if let Some(t) = t {
                    d[i] = lookup(t, d[i]);
                }
            }
            lin = to_linear(d);
        }
        lin.map(|v| v.clamp(0.0, 1.0))
    }
}

fn apply_hsl(h: &Hsl, lin: [f32; 3]) -> [f32; 3] {
    let d = to_display(lin);
    let (hue, sat) = hue_sat(d);
    if sat <= 1e-5 {
        return lin;
    }
    let w = band_weights(hue, &HSL_CENTRES);
    let turn = dot(&w, &h.hue) / 100.0 * HSL_MAX_HUE_TURN;
    let sat_scale = (1.0 + dot(&w, &h.sat) / 100.0).max(0.0);
    let light_ev = dot(&w, &h.light) / 100.0 * HSL_MAX_LIGHTNESS_EV * smoothstep(0.0, 0.3, sat);

    let mut c = d;
    if turn.abs() > 1e-4 {
        c = rotate_hue(c, turn);
    }
    if (sat_scale - 1.0).abs() > 1e-5 {
        let y = luma(c);
        c = c.map(|v| y + (v - y) * sat_scale);
    }
    let mut out = to_linear(c.map(|v| v.clamp(0.0, 1.0)));
    if light_ev.abs() > 1e-5 {
        let g = libm::exp2f(light_ev);
        out = out.map(|v| v * g);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn band_weights_sum_to_one_and_wrap_round_red() {
        for hue in [0.0, 15.0, 45.0, 100.0, 200.0, 285.0, 330.0, 359.9] {
            let w = band_weights(hue, &HSL_CENTRES);
            assert!((w.iter().sum::<f32>() - 1.0).abs() < 1e-5, "hue {hue}: {w:?}");
        }
        let w = band_weights(330.0, &HSL_CENTRES);
        assert!((w[7] - 0.5).abs() < 1e-5 && (w[0] - 0.5).abs() < 1e-5);
    }

    #[test]
    fn positive_hue_turn_moves_red_towards_yellow() {
        let turned = rotate_hue([1.0, 0.0, 0.0], 30.0);
        assert!(turned[1] > turned[2], "{turned:?}");
    }

    #[test]
    fn hue_colour_matches_hue_sat() {
        for hue in [0.0, 30.0, 95.0, 180.0, 250.0, 330.0] {
            let (h, s) = hue_sat(hue_colour(hue));
            assert!((h - hue).abs() < 0.01 && (s - 1.0).abs() < 1e-5, "{hue} -> {h}");
        }
    }
}
