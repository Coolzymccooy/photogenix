use crate::recipe::EditRecipe;

/// RAW-only luminance curve with a mild toe, brighter midtones and a soft white shoulder.
pub(crate) fn apply_raw_base_curve(src: &crate::image_buf::LinearImage16) -> crate::image_buf::LinearImage16 {
    let mut image = src.clone();
    for rgb in image.pixels.as_chunks_mut::<3>().0 {
        *rgb = raw_base_curve(rgb.map(|channel| f32::from(channel) / 65535.0)).map(linear_f32_to_u16);
    }
    image
}

fn raw_base_curve(rgb: [f32; 3]) -> [f32; 3] {
    let luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    let gain = 1.0 + 1.05 * (1.0 - luma) * (luma - 0.08);
    rgb.map(|channel| (gain * (luma + 1.04 * (channel - luma))).clamp(0.0, 1.0))
}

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
#[inline]
pub fn white_balance_gains(temperature_k: f32, tint: f32) -> [f32; 3] {
    let temp_norm = ((temperature_k - 5500.0) / 3500.0).clamp(-1.0, 1.5);
    let tint_norm = (tint / 100.0).clamp(-1.0, 1.0);

    let r = (1.0 + 0.28 * temp_norm + 0.08 * tint_norm).max(0.2);
    let g = (1.0 - 0.14 * tint_norm).max(0.2);
    let b = (1.0 - 0.28 * temp_norm + 0.08 * tint_norm).max(0.2);

    let norm = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    [r / norm, g / norm, b / norm]
}

/// Smoothstep helper [0, 1] for tonal zone masking.
#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Applies per-pixel linear colour maths:
/// White Balance -> Exposure -> HDR (Shadows/Highlights/Blacks/Whites) -> Dehaze ->
/// Contrast (0.18 pivot) -> Vibrance + Saturation (Rec.709).
#[inline]
pub fn apply_recipe_linear_rgb(rgb: [f32; 3], recipe: &EditRecipe) -> [f32; 3] {
    let wb = white_balance_gains(recipe.temperature_k, recipe.tint);
    let exp_mult = libm::powf(2.0, recipe.exposure_ev);

    // 1. White balance + Exposure
    let mut r = (rgb[0] * wb[0] * exp_mult).max(0.0);
    let mut g = (rgb[1] * wb[1] * exp_mult).max(0.0);
    let mut b = (rgb[2] * wb[2] * exp_mult).max(0.0);

    // 2. High Dynamic Range (Blacks, Shadows, Highlights, Whites) via luminance gain
    let has_hdr = recipe.highlights.abs() > 1e-5
        || recipe.shadows.abs() > 1e-5
        || recipe.whites.abs() > 1e-5
        || recipe.blacks.abs() > 1e-5;
    if has_hdr {
        let luma = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 1.5);
        // Smooth perceptual tonal masks anchored in linear space
        let shadow_w = 1.0 - smoothstep(0.04, 0.36, luma);
        let highlight_w = smoothstep(0.22, 0.75, luma);
        let black_w = 1.0 - smoothstep(0.0, 0.14, luma);
        let white_w = smoothstep(0.55, 1.0, luma);

        let ev_shift = (recipe.shadows / 100.0) * 0.9 * shadow_w
            + (recipe.highlights / 100.0) * 0.85 * highlight_w
            + (recipe.blacks / 100.0) * 0.65 * black_w
            + (recipe.whites / 100.0) * 0.65 * white_w;

        let gain = libm::powf(2.0, ev_shift);
        r = (r * gain).max(0.0);
        g = (g * gain).max(0.0);
        b = (b * gain).max(0.0);
    }

    // 3. Dehaze (atmospheric veil subtraction + local depth boost)
    if recipe.dehaze.abs() > 1e-5 {
        let d = recipe.dehaze / 100.0;
        let veil = 0.045 * d;
        let scale = 1.0 + 0.22 * d;
        r = ((r - veil) * scale).max(0.0);
        g = ((g - veil) * scale).max(0.0);
        b = ((b - veil) * scale).max(0.0);
    }

    // 4. Contrast around 18% linear mid-grey pivot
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

    // 5. Vibrance (chroma-weighted selective saturation) + Rec.709 Saturation
    if recipe.vibrance.abs() > 1e-5 {
        let max_c = r.max(g).max(b);
        let min_c = r.min(g).min(b);
        let chroma = if max_c > 1e-5 {
            ((max_c - min_c) / max_c).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let vib_mult = (1.0 + (recipe.vibrance / 100.0) * (1.0 - chroma * 0.75)).max(0.0);
        let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * vib_mult;
        g = luma + (g - luma) * vib_mult;
        b = luma + (b - luma) * vib_mult;
    }

    let sat = (1.0 + recipe.saturation / 100.0).max(0.0);
    if (sat - 1.0).abs() > 1e-5 {
        let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * sat;
        g = luma + (g - luma) * sat;
        b = luma + (b - luma) * sat;
    }

    [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0)]
}
