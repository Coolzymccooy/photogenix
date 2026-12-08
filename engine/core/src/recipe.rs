use serde::{Deserialize, Serialize};
#[cfg(any(test, feature = "ts-export"))]
use ts_rs::TS;

pub const RECIPE_SCHEMA_VERSION: u32 = 2;

fn default_schema_version() -> u32 {
    RECIPE_SCHEMA_VERSION
}
fn default_temp() -> f32 {
    5500.0
}
fn default_one() -> f32 {
    1.0
}

/// Non-destructive parametric edit recipe shared between Rust (native + WASM) and TypeScript.
/// Schema v2 is backwards-compatible with v1 JSON payloads via serde defaults.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct EditRecipe {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,

    // --- White balance & Exposure (v1) ---
    /// Exposure adjustment in EV stops (-5.0 to +5.0).
    #[serde(default)]
    pub exposure_ev: f32,
    /// Contrast around 18% linear mid-grey (-100.0 to +100.0).
    #[serde(default)]
    pub contrast: f32,
    /// White balance colour temperature in Kelvin (2000.0 to 12000.0; neutral = 5500.0).
    #[serde(default = "default_temp")]
    pub temperature_k: f32,
    /// Green-magenta tint (-100.0 to +100.0; neutral = 0.0).
    #[serde(default)]
    pub tint: f32,
    /// Rec.709 saturation (-100.0 = monochrome, 0.0 = neutral, +100.0 = 2x).
    #[serde(default)]
    pub saturation: f32,

    // --- High Dynamic Range (v2) ---
    #[serde(default)]
    pub highlights: f32,
    #[serde(default)]
    pub shadows: f32,
    #[serde(default)]
    pub whites: f32,
    #[serde(default)]
    pub blacks: f32,

    // --- Colour, Detail & Effects (v2) ---
    #[serde(default)]
    pub vibrance: f32,
    #[serde(default)]
    pub clarity: f32,
    #[serde(default)]
    pub dehaze: f32,
    #[serde(default)]
    pub vignette: f32,
    #[serde(default)]
    pub sharpen: f32,
    #[serde(default)]
    pub denoise: f32,
    #[serde(default)]
    pub grain: f32,

    // --- Geometry (v2) ---
    /// Fine straighten angle in degrees (-45.0 to +45.0).
    #[serde(default)]
    pub rotation_deg: f32,
    /// 90-degree clockwise steps (0, 1, 2, 3).
    #[serde(default)]
    pub rotate_90_steps: i32,
    #[serde(default)]
    pub flip_h: bool,
    #[serde(default)]
    pub flip_v: bool,
    /// Vertical keystone perspective (-50.0 to +50.0).
    #[serde(default)]
    pub keystone_v: f32,
    /// Horizontal keystone perspective (-50.0 to +50.0).
    #[serde(default)]
    pub keystone_h: f32,
    /// Normalized crop box (0.0 to 1.0).
    #[serde(default)]
    pub crop_x: f32,
    #[serde(default)]
    pub crop_y: f32,
    #[serde(default = "default_one")]
    pub crop_w: f32,
    #[serde(default = "default_one")]
    pub crop_h: f32,
}

impl Default for EditRecipe {
    fn default() -> Self {
        Self {
            schema_version: RECIPE_SCHEMA_VERSION,
            exposure_ev: 0.0,
            contrast: 0.0,
            temperature_k: 5500.0,
            tint: 0.0,
            saturation: 0.0,
            highlights: 0.0,
            shadows: 0.0,
            whites: 0.0,
            blacks: 0.0,
            vibrance: 0.0,
            clarity: 0.0,
            dehaze: 0.0,
            vignette: 0.0,
            sharpen: 0.0,
            denoise: 0.0,
            grain: 0.0,
            rotation_deg: 0.0,
            rotate_90_steps: 0,
            flip_h: false,
            flip_v: false,
            keystone_v: 0.0,
            keystone_h: 0.0,
            crop_x: 0.0,
            crop_y: 0.0,
            crop_w: 1.0,
            crop_h: 1.0,
        }
    }
}

impl EditRecipe {
    /// Returns a clamped, NaN-safe copy of this recipe.
    pub fn sanitized(&self) -> Self {
        fn cf(v: f32, min: f32, max: f32, fallback: f32) -> f32 {
            if v.is_finite() {
                v.clamp(min, max)
            } else {
                fallback
            }
        }
        let cx = cf(self.crop_x, 0.0, 0.95, 0.0);
        let cy = cf(self.crop_y, 0.0, 0.95, 0.0);
        let cw = cf(self.crop_w, 0.05, 1.0 - cx, 1.0 - cx);
        let ch = cf(self.crop_h, 0.05, 1.0 - cy, 1.0 - cy);
        Self {
            schema_version: RECIPE_SCHEMA_VERSION,
            exposure_ev: cf(self.exposure_ev, -5.0, 5.0, 0.0),
            contrast: cf(self.contrast, -100.0, 100.0, 0.0),
            temperature_k: cf(self.temperature_k, 2000.0, 12000.0, 5500.0),
            tint: cf(self.tint, -100.0, 100.0, 0.0),
            saturation: cf(self.saturation, -100.0, 100.0, 0.0),
            highlights: cf(self.highlights, -100.0, 100.0, 0.0),
            shadows: cf(self.shadows, -100.0, 100.0, 0.0),
            whites: cf(self.whites, -100.0, 100.0, 0.0),
            blacks: cf(self.blacks, -100.0, 100.0, 0.0),
            vibrance: cf(self.vibrance, -100.0, 100.0, 0.0),
            clarity: cf(self.clarity, -100.0, 100.0, 0.0),
            dehaze: cf(self.dehaze, -100.0, 100.0, 0.0),
            vignette: cf(self.vignette, -100.0, 100.0, 0.0),
            sharpen: cf(self.sharpen, 0.0, 100.0, 0.0),
            denoise: cf(self.denoise, 0.0, 100.0, 0.0),
            grain: cf(self.grain, 0.0, 100.0, 0.0),
            rotation_deg: cf(self.rotation_deg, -45.0, 45.0, 0.0),
            rotate_90_steps: self.rotate_90_steps.rem_euclid(4),
            flip_h: self.flip_h,
            flip_v: self.flip_v,
            keystone_v: cf(self.keystone_v, -50.0, 50.0, 0.0),
            keystone_h: cf(self.keystone_h, -50.0, 50.0, 0.0),
            crop_x: cx,
            crop_y: cy,
            crop_w: cw,
            crop_h: ch,
        }
    }

    pub fn has_geometry_ops(&self) -> bool {
        self.flip_h
            || self.flip_v
            || self.rotate_90_steps.rem_euclid(4) != 0
            || self.rotation_deg.abs() > 1e-4
            || self.keystone_v.abs() > 1e-4
            || self.keystone_h.abs() > 1e-4
            || self.crop_x > 1e-4
            || self.crop_y > 1e-4
            || (self.crop_w - 1.0).abs() > 1e-4
            || (self.crop_h - 1.0).abs() > 1e-4
    }
}

/// 256-bin RGB + luminance histogram computed by the Rust engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct HistogramData {
    pub r: Vec<u32>,
    pub g: Vec<u32>,
    pub b: Vec<u32>,
    pub luma: Vec<u32>,
    pub pixel_count: u32,
    pub clipped_shadows: u32,
    pub clipped_highlights: u32,
}

/// Output format for full-resolution exports.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ExportFormat {
    Jpeg { quality: u8 },
    Tiff16,
}

/// Decoded image metadata returned alongside binary preview buffers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub is_raw: bool,
    pub working_bit_depth: u8,
}
