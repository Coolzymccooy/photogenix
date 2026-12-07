use serde::{Deserialize, Serialize};
#[cfg(any(test, feature = "ts-export"))]
use ts_rs::TS;

pub const RECIPE_SCHEMA_VERSION: u32 = 1;

/// Non-destructive parametric edit recipe shared between Rust (native + WASM) and TypeScript.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct EditRecipe {
    pub schema_version: u32,
    /// Exposure adjustment in EV stops (-5.0 to +5.0).
    pub exposure_ev: f32,
    /// Contrast around 18% linear mid-grey (-100.0 to +100.0).
    pub contrast: f32,
    /// White balance colour temperature in Kelvin (2000.0 to 12000.0; neutral = 5500.0).
    pub temperature_k: f32,
    /// Green-magenta tint (-100.0 to +100.0; neutral = 0.0).
    pub tint: f32,
    /// Rec.709 saturation (-100.0 = monochrome, 0.0 = neutral, +100.0 = 2x).
    pub saturation: f32,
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
        }
    }
}

impl EditRecipe {
    /// Returns a clamped, NaN-safe copy of this recipe.
    pub fn sanitized(&self) -> Self {
        fn clamp_finite(v: f32, min: f32, max: f32, fallback: f32) -> f32 {
            if v.is_finite() {
                v.clamp(min, max)
            } else {
                fallback
            }
        }
        Self {
            schema_version: RECIPE_SCHEMA_VERSION,
            exposure_ev: clamp_finite(self.exposure_ev, -5.0, 5.0, 0.0),
            contrast: clamp_finite(self.contrast, -100.0, 100.0, 0.0),
            temperature_k: clamp_finite(self.temperature_k, 2000.0, 12000.0, 5500.0),
            tint: clamp_finite(self.tint, -100.0, 100.0, 0.0),
            saturation: clamp_finite(self.saturation, -100.0, 100.0, 0.0),
        }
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
