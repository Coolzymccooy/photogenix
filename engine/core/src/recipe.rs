use serde::{Deserialize, Serialize};
#[cfg(any(test, feature = "ts-export"))]
use ts_rs::TS;

pub const RECIPE_SCHEMA_VERSION: u32 = 4;

fn default_schema_version() -> u32 {
    RECIPE_SCHEMA_VERSION
}
fn default_temp() -> f32 {
    5500.0
}
fn default_one() -> f32 {
    1.0
}
fn default_255() -> f32 {
    255.0
}
/// Hue ranges the fringing tool starts with (degrees): violet to magenta, and green.
const FRINGE_PURPLE: [f32; 2] = [245.0, 330.0];
const FRINGE_GREEN: [f32; 2] = [90.0, 170.0];
const MOIRE_SIZE: f32 = 50.0;
fn default_fringe_purple_from() -> f32 {
    FRINGE_PURPLE[0]
}
fn default_fringe_purple_to() -> f32 {
    FRINGE_PURPLE[1]
}
fn default_fringe_green_from() -> f32 {
    FRINGE_GREEN[0]
}
fn default_fringe_green_to() -> f32 {
    FRINGE_GREEN[1]
}
fn default_moire_size() -> f32 {
    MOIRE_SIZE
}

/// Colour editor bands, in hue order: red, orange, yellow, green, aqua, blue, purple, magenta.
pub const HSL_BANDS: usize = 8;
/// Most control points a curve keeps.
pub const MAX_CURVE_POINTS: usize = 16;
/// Most faces one photo retouches (the largest are kept).
pub const MAX_FACES: usize = 8;
/// Most points one face region polygon keeps.
pub const MAX_REGION_POINTS: usize = 64;
/// Most blemish spots one face keeps.
pub const MAX_BLEMISH_SPOTS: usize = 60;
/// Most dust spots one photo keeps, and the largest radius of one (a share of image width).
pub const MAX_DUST_SPOTS: usize = 200;
pub const MAX_DUST_RADIUS: f32 = 0.03;

/// One face's retouch: its regions, found by the face landmarker and normalised to the uncropped source image
/// (x and y 0-1), and its sliders (0-100). An iris is `[centre x, centre y, radius as a share of image width]`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct FaceRetouch {
    #[serde(default)]
    pub outline: Vec<[f32; 2]>,
    #[serde(default)]
    pub left_eye: Vec<[f32; 2]>,
    #[serde(default)]
    pub right_eye: Vec<[f32; 2]>,
    #[serde(default)]
    pub left_iris: [f32; 3],
    #[serde(default)]
    pub right_iris: [f32; 3],
    #[serde(default)]
    pub left_brow: Vec<[f32; 2]>,
    #[serde(default)]
    pub right_brow: Vec<[f32; 2]>,
    #[serde(default)]
    pub lips_outer: Vec<[f32; 2]>,
    #[serde(default)]
    pub lips_inner: Vec<[f32; 2]>,
    #[serde(default)]
    pub left_under_eye: Vec<[f32; 2]>,
    #[serde(default)]
    pub right_under_eye: Vec<[f32; 2]>,
    /// The nose tip, wings and nostrils: kept clear of blemish removal (nostrils look like dark spots).
    #[serde(default)]
    pub nose: Vec<[f32; 2]>,
    /// Face skin: lowers blotches and uneven tone, keeps pores.
    #[serde(default)]
    pub skin_smooth: f32,
    /// Skin tone: even out face chroma without changing luminance.
    #[serde(default)]
    pub skin_tone_even: f32,
    /// Face skin: lifts areas under the eyes that are darker than the cheek around them.
    #[serde(default)]
    pub under_eye: f32,
    #[serde(default)]
    pub eye_whites: f32,
    #[serde(default)]
    pub iris: f32,
    #[serde(default)]
    pub teeth_whiten: f32,
    /// Face skin: how readily a spot counts as a blemish (0-100). The spots it found are healed by the inpainting
    /// step before the engine runs; the engine itself does not use these two fields.
    #[serde(default)]
    pub blemishes: f32,
    /// Spots to heal: `[centre x, centre y, radius as a share of image width]`, normalised like the regions.
    #[serde(default)]
    pub blemish_spots: Vec<[f32; 3]>,
}

impl FaceRetouch {
    pub fn is_active(&self) -> bool {
        [self.skin_smooth, self.skin_tone_even, self.under_eye, self.eye_whites, self.iris, self.teeth_whiten]
            .iter()
            .any(|v| *v > 1e-4)
            && self.outline.len() >= 3
    }

    fn sanitized(&self) -> Self {
        let region = |pts: &[[f32; 2]]| -> Vec<[f32; 2]> {
            let clean: Vec<[f32; 2]> = pts
                .iter()
                .filter(|p| p[0].is_finite() && p[1].is_finite())
                .map(|p| [p[0].clamp(0.0, 1.0), p[1].clamp(0.0, 1.0)])
                .collect();
            if clean.len() <= MAX_REGION_POINTS {
                clean
            } else {
                (0..MAX_REGION_POINTS).map(|i| clean[i * clean.len() / MAX_REGION_POINTS]).collect()
            }
        };
        let iris = |c: [f32; 3]| {
            [
                clamp_finite(c[0], 0.0, 1.0, 0.0),
                clamp_finite(c[1], 0.0, 1.0, 0.0),
                clamp_finite(c[2], 0.0, 0.25, 0.0),
            ]
        };
        let amount = |v: f32| clamp_finite(v, 0.0, 100.0, 0.0);
        Self {
            outline: region(&self.outline),
            left_eye: region(&self.left_eye),
            right_eye: region(&self.right_eye),
            left_iris: iris(self.left_iris),
            right_iris: iris(self.right_iris),
            left_brow: region(&self.left_brow),
            right_brow: region(&self.right_brow),
            lips_outer: region(&self.lips_outer),
            lips_inner: region(&self.lips_inner),
            left_under_eye: region(&self.left_under_eye),
            right_under_eye: region(&self.right_under_eye),
            nose: region(&self.nose),
            skin_smooth: amount(self.skin_smooth),
            skin_tone_even: amount(self.skin_tone_even),
            under_eye: amount(self.under_eye),
            eye_whites: amount(self.eye_whites),
            iris: amount(self.iris),
            teeth_whiten: amount(self.teeth_whiten),
            blemishes: amount(self.blemishes),
            blemish_spots: self
                .blemish_spots
                .iter()
                .filter(|s| s.iter().all(|v| v.is_finite()))
                .take(MAX_BLEMISH_SPOTS)
                .map(|s| [s[0].clamp(0.0, 1.0), s[1].clamp(0.0, 1.0), s[2].clamp(0.0, 0.1)])
                .collect(),
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(any(test, feature = "ts-export"), ts(export, export_to = "../../../services/generated/"))]
pub enum BaseCurve {
    #[default]
    Auto,
    Linear,
}

fn legacy_base_curve() -> BaseCurve {
    BaseCurve::Linear
}

/// Non-destructive parametric edit recipe shared between Rust (native + WASM) and TypeScript.
/// Each schema version reads older JSON payloads through serde defaults (v3 added the Release 4 colour tools).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(any(test, feature = "ts-export"), derive(TS))]
#[cfg_attr(
    any(test, feature = "ts-export"),
    ts(export, export_to = "../../../services/generated/")
)]
pub struct EditRecipe {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    // Recipes saved before the base curve was introduced already have a defined look.
    #[serde(default = "legacy_base_curve")]
    pub base_curve: BaseCurve,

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

    // --- Levels (v3), in sRGB 0-255 units like Capture One ---
    #[serde(default)]
    pub levels_in_black: f32,
    #[serde(default = "default_255")]
    pub levels_in_white: f32,
    /// Midtone gamma (0.1 to 9.99; 1.0 = neutral, above 1 brightens).
    #[serde(default = "default_one")]
    pub levels_gamma: f32,
    #[serde(default)]
    pub levels_out_black: f32,
    #[serde(default = "default_255")]
    pub levels_out_white: f32,

    // --- Curve (v3): control points (input, output) in 0-1 display values; empty = straight ---
    #[serde(default)]
    pub curve_rgb: Vec<[f32; 2]>,
    #[serde(default)]
    pub curve_red: Vec<[f32; 2]>,
    #[serde(default)]
    pub curve_green: Vec<[f32; 2]>,
    #[serde(default)]
    pub curve_blue: Vec<[f32; 2]>,

    // --- Colour editor (v3): per band, -100 to +100 ---
    #[serde(default)]
    pub hsl_hue: [f32; HSL_BANDS],
    #[serde(default)]
    pub hsl_saturation: [f32; HSL_BANDS],
    #[serde(default)]
    pub hsl_lightness: [f32; HSL_BANDS],

    // --- Colour balance (v3): hue in degrees, amount 0 to 100, per tonal range ---
    #[serde(default)]
    pub cb_shadow_hue: f32,
    #[serde(default)]
    pub cb_shadow_amount: f32,
    #[serde(default)]
    pub cb_mid_hue: f32,
    #[serde(default)]
    pub cb_mid_amount: f32,
    #[serde(default)]
    pub cb_highlight_hue: f32,
    #[serde(default)]
    pub cb_highlight_amount: f32,

    // --- Black and white (v3): colour sensitivity, -100 to +100 ---
    #[serde(default)]
    pub bw_enabled: bool,
    #[serde(default)]
    pub bw_red: f32,
    #[serde(default)]
    pub bw_yellow: f32,
    #[serde(default)]
    pub bw_green: f32,
    #[serde(default)]
    pub bw_cyan: f32,
    #[serde(default)]
    pub bw_blue: f32,
    #[serde(default)]
    pub bw_magenta: f32,

    // --- Per-face retouch (v4) ---
    #[serde(default)]
    pub faces: Vec<FaceRetouch>,

    // --- Refine tools (v4): dust and spots, colour fringing, colour moiré ---
    /// Spots to heal anywhere in the photo: `[centre x, centre y, radius as a share of image width]`, normalised to
    /// the uncropped source. Healed by the inpainting step before the engine runs, like blemish spots.
    #[serde(default)]
    pub dust_spots: Vec<[f32; 3]>,
    /// Purple fringe removal (0-100) and the hues it covers, in degrees; from above to wraps past red.
    #[serde(default)]
    pub fringe_purple: f32,
    #[serde(default = "default_fringe_purple_from")]
    pub fringe_purple_from: f32,
    #[serde(default = "default_fringe_purple_to")]
    pub fringe_purple_to: f32,
    /// Green fringe removal (0-100) and the hues it covers.
    #[serde(default)]
    pub fringe_green: f32,
    #[serde(default = "default_fringe_green_from")]
    pub fringe_green_from: f32,
    #[serde(default = "default_fringe_green_to")]
    pub fringe_green_to: f32,
    /// Colour moiré removal (0-100) and how wide a colour band it reaches (0-100).
    #[serde(default)]
    pub moire: f32,
    #[serde(default = "default_moire_size")]
    pub moire_size: f32,
    // --- Local adjustments: layers in the order they apply (see `layers`) ---
    #[serde(default)]
    pub layers: Vec<crate::layers::AdjustmentLayer>,
}

impl Default for EditRecipe {
    fn default() -> Self {
        Self {
            schema_version: RECIPE_SCHEMA_VERSION,
            base_curve: BaseCurve::default(),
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
            levels_in_black: 0.0,
            levels_in_white: 255.0,
            levels_gamma: 1.0,
            levels_out_black: 0.0,
            levels_out_white: 255.0,
            curve_rgb: Vec::new(),
            curve_red: Vec::new(),
            curve_green: Vec::new(),
            curve_blue: Vec::new(),
            hsl_hue: [0.0; HSL_BANDS],
            hsl_saturation: [0.0; HSL_BANDS],
            hsl_lightness: [0.0; HSL_BANDS],
            cb_shadow_hue: 0.0,
            cb_shadow_amount: 0.0,
            cb_mid_hue: 0.0,
            cb_mid_amount: 0.0,
            cb_highlight_hue: 0.0,
            cb_highlight_amount: 0.0,
            bw_enabled: false,
            bw_red: 0.0,
            bw_yellow: 0.0,
            bw_green: 0.0,
            bw_cyan: 0.0,
            bw_blue: 0.0,
            bw_magenta: 0.0,
            faces: Vec::new(),
            dust_spots: Vec::new(),
            fringe_purple: 0.0,
            fringe_purple_from: FRINGE_PURPLE[0],
            fringe_purple_to: FRINGE_PURPLE[1],
            fringe_green: 0.0,
            fringe_green_from: FRINGE_GREEN[0],
            fringe_green_to: FRINGE_GREEN[1],
            moire: 0.0,
            moire_size: MOIRE_SIZE,
            layers: Vec::new(),
        }
    }
}

fn clamp_finite(v: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if v.is_finite() {
        v.clamp(min, max)
    } else {
        fallback
    }
}

fn wrap_hue(v: f32) -> f32 {
    if v.is_finite() {
        v.rem_euclid(360.0)
    } else {
        0.0
    }
}

/// Sorted by input, inside 0-1, finite, at most `MAX_CURVE_POINTS`, inputs at least 0.01 apart.
pub fn sanitize_curve(points: &[[f32; 2]]) -> Vec<[f32; 2]> {
    let mut pts: Vec<[f32; 2]> = points
        .iter()
        .filter(|p| p[0].is_finite())
        .map(|p| [p[0].clamp(0.0, 1.0), clamp_finite(p[1], 0.0, 1.0, p[0].clamp(0.0, 1.0))])
        .collect();
    pts.sort_by(|a, b| a[0].total_cmp(&b[0]));
    let mut out: Vec<[f32; 2]> = Vec::with_capacity(pts.len());
    for p in pts {
        match out.last() {
            Some(last) if p[0] - last[0] < 0.01 => {}
            _ => out.push(p),
        }
    }
    if out.len() > MAX_CURVE_POINTS {
        // Keep both ends and an even spread between them.
        let n = out.len();
        out = (0..MAX_CURVE_POINTS)
            .map(|i| out[i * (n - 1) / (MAX_CURVE_POINTS - 1)])
            .collect();
    }
    out
}

fn clamp_bands(v: &[f32; HSL_BANDS]) -> [f32; HSL_BANDS] {
    v.map(|x| clamp_finite(x, -100.0, 100.0, 0.0))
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
            base_curve: self.base_curve,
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
            levels_in_black: clamp_finite(self.levels_in_black, 0.0, 253.0, 0.0),
            levels_in_white: {
                let black = clamp_finite(self.levels_in_black, 0.0, 253.0, 0.0);
                clamp_finite(self.levels_in_white, black + 2.0, 255.0, 255.0).max(black + 2.0)
            },
            levels_gamma: clamp_finite(self.levels_gamma, 0.1, 9.99, 1.0),
            levels_out_black: clamp_finite(self.levels_out_black, 0.0, 255.0, 0.0),
            levels_out_white: clamp_finite(self.levels_out_white, 0.0, 255.0, 255.0),
            curve_rgb: sanitize_curve(&self.curve_rgb),
            curve_red: sanitize_curve(&self.curve_red),
            curve_green: sanitize_curve(&self.curve_green),
            curve_blue: sanitize_curve(&self.curve_blue),
            hsl_hue: clamp_bands(&self.hsl_hue),
            hsl_saturation: clamp_bands(&self.hsl_saturation),
            hsl_lightness: clamp_bands(&self.hsl_lightness),
            cb_shadow_hue: wrap_hue(self.cb_shadow_hue),
            cb_shadow_amount: clamp_finite(self.cb_shadow_amount, 0.0, 100.0, 0.0),
            cb_mid_hue: wrap_hue(self.cb_mid_hue),
            cb_mid_amount: clamp_finite(self.cb_mid_amount, 0.0, 100.0, 0.0),
            cb_highlight_hue: wrap_hue(self.cb_highlight_hue),
            cb_highlight_amount: clamp_finite(self.cb_highlight_amount, 0.0, 100.0, 0.0),
            bw_enabled: self.bw_enabled,
            bw_red: clamp_finite(self.bw_red, -100.0, 100.0, 0.0),
            bw_yellow: clamp_finite(self.bw_yellow, -100.0, 100.0, 0.0),
            bw_green: clamp_finite(self.bw_green, -100.0, 100.0, 0.0),
            bw_cyan: clamp_finite(self.bw_cyan, -100.0, 100.0, 0.0),
            bw_blue: clamp_finite(self.bw_blue, -100.0, 100.0, 0.0),
            bw_magenta: clamp_finite(self.bw_magenta, -100.0, 100.0, 0.0),
            faces: self.faces.iter().take(MAX_FACES).map(FaceRetouch::sanitized).collect(),
            dust_spots: self
                .dust_spots
                .iter()
                .filter(|s| s.iter().all(|v| v.is_finite()))
                .take(MAX_DUST_SPOTS)
                .map(|s| [s[0].clamp(0.0, 1.0), s[1].clamp(0.0, 1.0), s[2].clamp(0.0, MAX_DUST_RADIUS)])
                .collect(),
            fringe_purple: clamp_finite(self.fringe_purple, 0.0, 100.0, 0.0),
            fringe_purple_from: wrap_hue(self.fringe_purple_from),
            fringe_purple_to: wrap_hue(self.fringe_purple_to),
            fringe_green: clamp_finite(self.fringe_green, 0.0, 100.0, 0.0),
            fringe_green_from: wrap_hue(self.fringe_green_from),
            fringe_green_to: wrap_hue(self.fringe_green_to),
            moire: clamp_finite(self.moire, 0.0, 100.0, 0.0),
            moire_size: clamp_finite(self.moire_size, 0.0, 100.0, MOIRE_SIZE),
            layers: crate::layers::sanitize_layers(&self.layers),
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
