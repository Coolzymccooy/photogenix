//! Adjustment layers as stored in the recipe. Every coordinate is normalised to the uncropped source (0-1 on each
//! axis), and every radius is a share of the source width, so a mask means the same thing at any render size.

use crate::recipe::{EditRecipe, HSL_BANDS};
use serde::{Deserialize, Serialize};
#[cfg(any(test, feature = "ts-export"))]
use ts_rs::TS;

/// Most adjustment layers one photo keeps.
pub const MAX_LAYERS: usize = 16;
/// Most brush strokes one layer keeps.
pub const MAX_STROKES: usize = 256;
/// Most points one brush stroke keeps.
pub const MAX_STROKE_POINTS: usize = 256;
/// Longest layer name, in characters.
pub const MAX_LAYER_NAME: usize = 40;

const MIN_RADIUS: f32 = 0.001;
const MAX_RADIUS: f32 = 0.5;
/// A radial gradient may reach past the frame.
const MAX_GRADIENT_RADIUS: f32 = 4.0;

fn hundred() -> f32 {
    100.0
}
fn yes() -> bool {
    true
}
fn half() -> f32 {
    50.0
}
fn luma_feather() -> f32 {
    10.0
}
fn colour_tolerance() -> f32 {
    30.0
}

fn cf(v: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if v.is_finite() {
        v.clamp(min, max)
    } else {
        fallback
    }
}

fn finite(p: &[f32]) -> bool {
    p.iter().all(|v| v.is_finite())
}

/// Gradients may start or end outside the frame.
fn loose(p: [f32; 2]) -> [f32; 2] {
    p.map(|v| v.clamp(-2.0, 3.0))
}

/// One brush stroke: a round brush dragged along `points`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct BrushStroke {
    #[serde(default)]
    pub points: Vec<[f32; 2]>,
    /// Brush radius as a share of the source width.
    #[serde(default)]
    pub radius: f32,
    /// How much of the radius is at full strength before the edge fades (0-100).
    #[serde(default = "half")]
    pub hardness: f32,
    /// How much of the mask one stroke adds or removes (0-100).
    #[serde(default = "hundred")]
    pub flow: f32,
    #[serde(default)]
    pub erase: bool,
}

impl BrushStroke {
    /// `None` when nothing is left to draw.
    fn sanitized(&self) -> Option<Self> {
        let clean: Vec<[f32; 2]> = self.points.iter().filter(|p| finite(*p)).map(|p| loose(*p)).collect();
        if clean.is_empty() {
            return None;
        }
        let points = if clean.len() <= MAX_STROKE_POINTS {
            clean
        } else {
            // Keep both ends and an even spread between them.
            let n = clean.len();
            (0..MAX_STROKE_POINTS).map(|i| clean[i * (n - 1) / (MAX_STROKE_POINTS - 1)]).collect()
        };
        Some(Self {
            points,
            radius: cf(self.radius, MIN_RADIUS, MAX_RADIUS, 0.05),
            hardness: cf(self.hardness, 0.0, 100.0, 50.0),
            flow: cf(self.flow, 0.0, 100.0, 100.0),
            erase: self.erase,
        })
    }
}

/// Full effect at `start` and beyond, fading to none at `end`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct LinearGradient {
    pub start: [f32; 2],
    pub end: [f32; 2],
}

impl LinearGradient {
    fn sanitized(&self) -> Option<Self> {
        (finite(&self.start) && finite(&self.end) && self.start != self.end)
            .then(|| Self { start: loose(self.start), end: loose(self.end) })
    }
}

/// Full effect inside an ellipse, fading to none at its edge.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct RadialGradient {
    pub centre: [f32; 2],
    /// Both radii as shares of the source width.
    pub radius: [f32; 2],
    /// Clockwise turn of the ellipse in degrees.
    #[serde(default)]
    pub angle: f32,
    /// How much of the radius fades (0-100).
    #[serde(default = "half")]
    pub feather: f32,
}

impl RadialGradient {
    fn sanitized(&self) -> Option<Self> {
        (finite(&self.centre) && finite(&self.radius)).then(|| Self {
            centre: loose(self.centre),
            radius: self.radius.map(|r| r.clamp(MIN_RADIUS, MAX_GRADIENT_RADIUS)),
            angle: cf(self.angle, -360.0, 360.0, 0.0),
            feather: cf(self.feather, 0.0, 100.0, 50.0),
        })
    }
}

/// Keeps only part of a mask, by the brightness or colour of the photo before any adjustment.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct RangeMask {
    /// Brightness range kept, in display values 0-100.
    #[serde(default)]
    pub luma_min: f32,
    #[serde(default = "hundred")]
    pub luma_max: f32,
    /// Width of the fade on each side of the brightness range (0-100).
    #[serde(default = "luma_feather")]
    pub luma_feather: f32,
    /// Colour kept, as sRGB values 0-1; none keeps every colour.
    #[serde(default)]
    pub colour: Option<[f32; 3]>,
    /// How far from that colour still counts (0-100).
    #[serde(default = "colour_tolerance")]
    pub colour_tolerance: f32,
}

impl Default for RangeMask {
    fn default() -> Self {
        Self { luma_min: 0.0, luma_max: 100.0, luma_feather: luma_feather(), colour: None, colour_tolerance: colour_tolerance() }
    }
}

impl RangeMask {
    fn sanitized(&self) -> Self {
        let min = cf(self.luma_min, 0.0, 100.0, 0.0);
        Self {
            luma_min: min,
            luma_max: cf(self.luma_max, 0.0, 100.0, 100.0).max(min),
            luma_feather: cf(self.luma_feather, 0.0, 100.0, luma_feather()),
            colour: self.colour.filter(|c| finite(c)).map(|c| c.map(|v| v.clamp(0.0, 1.0))),
            colour_tolerance: cf(self.colour_tolerance, 0.0, 100.0, colour_tolerance()),
        }
    }
}

/// Where a layer applies: the union of a fill, a linear and a radial gradient, then the brush strokes in order
/// (each adds or erases), then inversion, then the range.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct LayerMask {
    /// The whole photo.
    #[serde(default)]
    pub fill: bool,
    #[serde(default)]
    pub linear: Option<LinearGradient>,
    #[serde(default)]
    pub radial: Option<RadialGradient>,
    #[serde(default)]
    pub strokes: Vec<BrushStroke>,
    #[serde(default)]
    pub invert: bool,
    #[serde(default)]
    pub range: RangeMask,
}

impl LayerMask {
    fn sanitized(&self) -> Self {
        Self {
            fill: self.fill,
            linear: self.linear.and_then(|l| l.sanitized()),
            radial: self.radial.and_then(|r| r.sanitized()),
            strokes: self.strokes.iter().filter_map(BrushStroke::sanitized).take(MAX_STROKES).collect(),
            invert: self.invert,
            range: self.range.sanitized(),
        }
    }
}

/// What a layer does inside its mask: the recipe's own parameters, same names and ranges, plus `smooth`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct LayerAdjustments {
    pub exposure_ev: f32,
    pub contrast: f32,
    pub temperature_k: f32,
    pub tint: f32,
    pub saturation: f32,
    pub vibrance: f32,
    pub highlights: f32,
    pub shadows: f32,
    pub whites: f32,
    pub blacks: f32,
    pub clarity: f32,
    pub dehaze: f32,
    pub levels_in_black: f32,
    pub levels_in_white: f32,
    pub levels_gamma: f32,
    pub levels_out_black: f32,
    pub levels_out_white: f32,
    pub curve_rgb: Vec<[f32; 2]>,
    pub curve_red: Vec<[f32; 2]>,
    pub curve_green: Vec<[f32; 2]>,
    pub curve_blue: Vec<[f32; 2]>,
    pub hsl_hue: [f32; HSL_BANDS],
    pub hsl_saturation: [f32; HSL_BANDS],
    pub hsl_lightness: [f32; HSL_BANDS],
    pub cb_shadow_hue: f32,
    pub cb_shadow_amount: f32,
    pub cb_mid_hue: f32,
    pub cb_mid_amount: f32,
    pub cb_highlight_hue: f32,
    pub cb_highlight_amount: f32,
    pub bw_enabled: bool,
    pub bw_red: f32,
    pub bw_yellow: f32,
    pub bw_green: f32,
    pub bw_cyan: f32,
    pub bw_blue: f32,
    pub bw_magenta: f32,
    /// Evens out tone between fine detail and large shapes (0-100): skin, sky, backdrops.
    pub smooth: f32,
}

/// Copies the fields a layer shares with the recipe from one struct to another.
macro_rules! shared_fields {
    ($target:ident { $($rest:tt)* } from $src:expr) => {
        $target {
            exposure_ev: $src.exposure_ev,
            contrast: $src.contrast,
            temperature_k: $src.temperature_k,
            tint: $src.tint,
            saturation: $src.saturation,
            vibrance: $src.vibrance,
            highlights: $src.highlights,
            shadows: $src.shadows,
            whites: $src.whites,
            blacks: $src.blacks,
            clarity: $src.clarity,
            dehaze: $src.dehaze,
            levels_in_black: $src.levels_in_black,
            levels_in_white: $src.levels_in_white,
            levels_gamma: $src.levels_gamma,
            levels_out_black: $src.levels_out_black,
            levels_out_white: $src.levels_out_white,
            curve_rgb: $src.curve_rgb.clone(),
            curve_red: $src.curve_red.clone(),
            curve_green: $src.curve_green.clone(),
            curve_blue: $src.curve_blue.clone(),
            hsl_hue: $src.hsl_hue,
            hsl_saturation: $src.hsl_saturation,
            hsl_lightness: $src.hsl_lightness,
            cb_shadow_hue: $src.cb_shadow_hue,
            cb_shadow_amount: $src.cb_shadow_amount,
            cb_mid_hue: $src.cb_mid_hue,
            cb_mid_amount: $src.cb_mid_amount,
            cb_highlight_hue: $src.cb_highlight_hue,
            cb_highlight_amount: $src.cb_highlight_amount,
            bw_enabled: $src.bw_enabled,
            bw_red: $src.bw_red,
            bw_yellow: $src.bw_yellow,
            bw_green: $src.bw_green,
            bw_cyan: $src.bw_cyan,
            bw_blue: $src.bw_blue,
            bw_magenta: $src.bw_magenta,
            $($rest)*
        }
    };
}

impl Default for LayerAdjustments {
    fn default() -> Self {
        Self::from_recipe(&EditRecipe::default(), 0.0)
    }
}

impl LayerAdjustments {
    fn from_recipe(r: &EditRecipe, smooth: f32) -> Self {
        shared_fields!(Self { smooth } from r)
    }

    /// The same adjustments as a recipe with everything else neutral, so layers run the engine's own colour stages.
    pub fn as_recipe(&self) -> EditRecipe {
        shared_fields!(EditRecipe { ..EditRecipe::default() } from self)
    }

    fn sanitized(&self) -> Self {
        Self::from_recipe(&self.as_recipe().sanitized(), cf(self.smooth, 0.0, 100.0, 0.0))
    }
}

/// One adjustment layer. Layers apply in list order, each on top of the result so far.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub struct AdjustmentLayer {
    #[serde(default)]
    pub name: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// 0-100.
    #[serde(default = "hundred")]
    pub opacity: f32,
    #[serde(default)]
    pub mask: LayerMask,
    #[serde(default)]
    pub adjust: LayerAdjustments,
}

impl Default for AdjustmentLayer {
    fn default() -> Self {
        Self { name: String::new(), enabled: true, opacity: 100.0, mask: LayerMask::default(), adjust: LayerAdjustments::default() }
    }
}

impl AdjustmentLayer {
    fn sanitized(&self) -> Self {
        Self {
            name: self.name.chars().filter(|c| !c.is_control()).take(MAX_LAYER_NAME).collect(),
            enabled: self.enabled,
            opacity: cf(self.opacity, 0.0, 100.0, 100.0),
            mask: self.mask.sanitized(),
            adjust: self.adjust.sanitized(),
        }
    }
}

pub fn sanitize_layers(layers: &[AdjustmentLayer]) -> Vec<AdjustmentLayer> {
    layers.iter().take(MAX_LAYERS).map(AdjustmentLayer::sanitized).collect()
}
