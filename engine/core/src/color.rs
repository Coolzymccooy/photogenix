use crate::recipe::EditRecipe;

/// Exact IEC 61966-2-1 sRGB [0, 1] -> linear [0, 1] transfer function.
/// Uses pure-Rust `libm::powf` so native and WASM targets produce bit-identical 16-bit outputs.
#[inline]
pub fn srgb_to_linear(c: f32) -> f32 {
    let x = c.clamp(0.0, 1.0);
    if x <= 0.04045 {
        x / 12.92
    } else {
        libm::powf((x + 0.055) / 1.055, 2.4)
    }
}

/// Exact IEC 61966-2-1 linear [0, 1] -> sRGB [0, 1] transfer function.
#[inline]
pub fn linear_to_srgb(c: f32) -> f32 {
    let x = c.clamp(0.0, 1.0);
    if x <= 0.003_130_8 {
        12.92 * x
    } else {
        1.055 * libm::powf(x, 1.0 / 2.4) - 0.055
    }
}

#[inline]
pub fn u8_srgb_to_linear_u16(v: u8) -> u16 {
    let lin = srgb_to_linear(f32::from(v) / 255.0);
    (lin * 65535.0).round().clamp(0.0, 65535.0) as u16
}

#[inline]
pub fn linear_f32_to_srgb_u8(v: f32) -> u8 {
    let srgb = linear_to_srgb(v);
    (srgb * 255.0).round().clamp(0.0, 255.0) as u8
}

#[inline]
pub fn linear_f32_to_u16(v: f32) -> u16 {
    (v.clamp(0.0, 1.0) * 65535.0).round().clamp(0.0, 65535.0) as u16
}

/// Computes normalized linear RGB white-balance multipliers anchored at 5500K / 0 tint.
/// Warmer temperature (>5500K) increases red relative to blue; positive tint lifts magenta (R+B vs G).
#[inline]
pub fn white_balance_gains(temperature_k: f32, tint: f32) -> [f32; 3] {
    let temp_norm = ((temperature_k - 5500.0) / 3500.0).clamp(-1.0, 1.5);
    let tint_norm = (tint / 100.0).clamp(-1.0, 1.0);

    let r = (1.0 + 0.28 * temp_norm + 0.08 * tint_norm).max(0.2);
    let g = (1.0 - 0.14 * tint_norm).max(0.2);
    let b = (1.0 - 0.28 * temp_norm + 0.08 * tint_norm).max(0.2);

    // Keep neutral luminance roughly preserved at 1.0.
    let norm = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    [r / norm, g / norm, b / norm]
}

/// Applies White Balance -> Exposure -> Contrast (0.18 linear pivot) -> Saturation (Rec.709)
/// to a single linear RGB triplet in [0.0, 1.0].
///
/// The WebGL2 preview fragment shader in `services/webglPreview.ts` implements this
/// exact same formula so interactive previews stay within 1 LSB of the Rust reference.
#[inline]
pub fn apply_recipe_linear_rgb(rgb: [f32; 3], recipe: &EditRecipe) -> [f32; 3] {
    let wb = white_balance_gains(recipe.temperature_k, recipe.tint);
    let exp_mult = libm::powf(2.0, recipe.exposure_ev);

    // 1. White balance + Exposure in linear space
    let mut r = (rgb[0] * wb[0] * exp_mult).max(0.0);
    let mut g = (rgb[1] * wb[1] * exp_mult).max(0.0);
    let mut b = (rgb[2] * wb[2] * exp_mult).max(0.0);

    // 2. Contrast around 18% linear mid-grey pivot
    if recipe.contrast.abs() > 1e-5 {
        let gamma = libm::powf(2.0, recipe.contrast / 100.0);
        const PIVOT: f32 = 0.18;
        let curve = |x: f32| -> f32 {
            if x <= 0.0 {
                0.0
            } else {
                PIVOT * libm::powf(x / PIVOT, gamma)
            }
        };
        r = curve(r);
        g = curve(g);
        b = curve(b);
    }

    // 3. Rec.709 luminance-preserving saturation
    let sat = (1.0 + recipe.saturation / 100.0).max(0.0);
    if (sat - 1.0).abs() > 1e-5 {
        let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * sat;
        g = luma + (g - luma) * sat;
        b = luma + (b - luma) * sat;
    }

    [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0)]
}
