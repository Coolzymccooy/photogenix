//! Release 4 colour tools: Levels, Curve, Colour editor, Colour balance and Black and white.
//! Each test pins one property a photographer relies on, through the public render path.

use photogenix_engine::{
    linear_to_srgb, render_rgba8, srgb_to_linear, EditRecipe, LinearImage16,
};

/// One-row image from sRGB 0–255 triples.
fn strip(srgb: &[[u8; 3]]) -> LinearImage16 {
    let pixels = srgb
        .iter()
        .flat_map(|px| px.map(|v| (srgb_to_linear(f32::from(v) / 255.0) * 65535.0).round() as u16))
        .collect();
    LinearImage16::from_rgb16(srgb.len() as u32, 1, pixels, false).expect("valid strip")
}

fn render(srgb: &[[u8; 3]], recipe: &EditRecipe) -> Vec<[u8; 3]> {
    render_rgba8(&strip(srgb), recipe)
        .chunks(4)
        .map(|p| [p[0], p[1], p[2]])
        .collect()
}

fn one(srgb: [u8; 3], recipe: &EditRecipe) -> [u8; 3] {
    render(&[srgb], recipe)[0]
}

const GREYS: [[u8; 3]; 5] = [[0, 0, 0], [40, 40, 40], [128, 128, 128], [200, 200, 200], [255, 255, 255]];
const COLOURS: [[u8; 3]; 6] = [
    [210, 40, 40],   // red
    [230, 150, 60],  // orange (skin)
    [220, 210, 50],  // yellow
    [60, 170, 70],   // green
    [50, 90, 210],   // blue
    [180, 60, 170],  // magenta
];

fn default_is_identity(recipe: &EditRecipe) {
    let all: Vec<[u8; 3]> = GREYS.iter().chain(COLOURS.iter()).copied().collect();
    assert_eq!(render(&all, recipe), all, "neutral settings must not change pixels");
}

#[test]
fn neutral_colour_tools_leave_the_image_untouched() {
    default_is_identity(&EditRecipe::default());
    // Old recipes without the new fields read back as neutral.
    let v2: EditRecipe = serde_json::from_str(r#"{"schema_version":2,"exposure_ev":0}"#).unwrap();
    default_is_identity(&v2);
}

// ---------- Levels ----------

#[test]
fn levels_input_points_stretch_the_range() {
    let r = EditRecipe { levels_in_black: 40.0, levels_in_white: 200.0, ..EditRecipe::default() };
    assert_eq!(one([40, 40, 40], &r), [0, 0, 0]);
    assert_eq!(one([200, 200, 200], &r), [255, 255, 255]);
    assert_eq!(one([120, 120, 120], &r), [128, 128, 128]);
}

#[test]
fn levels_output_points_compress_the_range() {
    let r = EditRecipe { levels_out_black: 30.0, levels_out_white: 220.0, ..EditRecipe::default() };
    assert_eq!(one([0, 0, 0], &r), [30, 30, 30]);
    assert_eq!(one([255, 255, 255], &r), [220, 220, 220]);
}

#[test]
fn levels_midtone_brightens_without_moving_the_ends() {
    let r = EditRecipe { levels_gamma: 1.8, ..EditRecipe::default() };
    assert!(one([128, 128, 128], &r)[0] > 160);
    assert_eq!(one([0, 0, 0], &r), [0, 0, 0]);
    assert_eq!(one([255, 255, 255], &r), [255, 255, 255]);
}

#[test]
fn levels_never_cross_input_points() {
    let r = EditRecipe { levels_in_black: 200.0, levels_in_white: 100.0, ..EditRecipe::default() }.sanitized();
    assert!(r.levels_in_white >= r.levels_in_black + 2.0);
}

// ---------- Curve ----------

#[test]
fn curve_points_are_hit_exactly_and_the_curve_is_smooth() {
    let r = EditRecipe { curve_rgb: vec![[0.0, 0.0], [0.25, 0.2], [0.75, 0.85], [1.0, 1.0]], ..EditRecipe::default() };
    assert_eq!(one([64, 64, 64], &r)[0], 51); // 0.25 -> 0.2
    assert_eq!(one([191, 191, 191], &r)[0], 217); // 0.75 -> 0.85
    // An S curve is monotone: brighter in, brighter out.
    let ramp: Vec<[u8; 3]> = (0..=255).step_by(5).map(|v| [v as u8; 3]).collect();
    let out = render(&ramp, &r);
    assert!(out.windows(2).all(|w| w[1][0] >= w[0][0]), "S curve must not fold back");
}

#[test]
fn a_curve_without_end_points_holds_flat_beyond_its_points() {
    let r = EditRecipe { curve_rgb: vec![[0.2, 0.3], [0.8, 0.7]], ..EditRecipe::default() };
    assert_eq!(one([0, 0, 0], &r)[0], 77);
    assert_eq!(one([255, 255, 255], &r)[0], 179);
}

#[test]
fn channel_curves_move_one_channel_only() {
    let r = EditRecipe { curve_red: vec![[0.0, 0.0], [0.5, 0.7], [1.0, 1.0]], ..EditRecipe::default() };
    let out = one([128, 128, 128], &r);
    assert!(out[0] > 170);
    assert_eq!([out[1], out[2]], [128, 128]);
}

#[test]
fn curve_sanitizing_sorts_clamps_and_limits_points() {
    let mut pts: Vec<[f32; 2]> = (0..40).map(|i| [1.0 - i as f32 / 39.0, f32::NAN]).collect();
    pts.push([2.0, -1.0]);
    let r = EditRecipe { curve_rgb: pts, ..EditRecipe::default() }.sanitized();
    assert!(r.curve_rgb.len() <= 16);
    assert!(r.curve_rgb.windows(2).all(|w| w[1][0] > w[0][0]));
    assert!(r.curve_rgb.iter().all(|p| (0.0..=1.0).contains(&p[0]) && (0.0..=1.0).contains(&p[1])));
}

// ---------- Colour editor ----------

#[test]
fn colour_editor_desaturates_one_band_and_leaves_others_and_greys() {
    let mut r = EditRecipe::default();
    r.hsl_saturation[3] = -100.0; // green
    let out = render(&[[60, 170, 70], [50, 90, 210], [128, 128, 128]], &r);
    let green = out[0];
    let spread = green.iter().max().unwrap() - green.iter().min().unwrap();
    assert!(spread < 12, "green should be nearly grey, got {green:?}");
    assert_eq!(out[1], [50, 90, 210], "blue untouched");
    assert_eq!(out[2], [128, 128, 128], "grey untouched");
}

#[test]
fn colour_editor_hue_turns_orange_towards_red_or_yellow() {
    let mut warmer = EditRecipe::default();
    warmer.hsl_hue[1] = -100.0; // orange towards red
    let mut cooler = EditRecipe::default();
    cooler.hsl_hue[1] = 100.0; // orange towards yellow
    let skin = [230, 150, 60];
    assert!(one(skin, &warmer)[1] < skin[1]);
    assert!(one(skin, &cooler)[1] > skin[1]);
}

#[test]
fn colour_editor_lightness_darkens_blue_skies_only() {
    let mut r = EditRecipe::default();
    r.hsl_lightness[5] = -100.0; // blue
    let out = render(&[[50, 90, 210], [230, 150, 60]], &r);
    let luma = |p: [u8; 3]| 0.2126 * f32::from(p[0]) + 0.7152 * f32::from(p[1]) + 0.0722 * f32::from(p[2]);
    assert!(luma(out[0]) < luma([50, 90, 210]) - 10.0);
    assert_eq!(out[1], [230, 150, 60]);
}

// ---------- Colour balance ----------

#[test]
fn colour_balance_tints_shadows_and_highlights_separately() {
    let r = EditRecipe {
        cb_shadow_hue: 200.0, // teal shadows
        cb_shadow_amount: 60.0,
        cb_highlight_hue: 35.0, // warm highlights
        cb_highlight_amount: 60.0,
        ..EditRecipe::default()
    };
    let out = render(&[[40, 40, 40], [220, 220, 220]], &r);
    assert!(out[0][2] > out[0][0], "shadows turn blue-green: {:?}", out[0]);
    assert!(out[1][0] > out[1][2], "highlights turn warm: {:?}", out[1]);
}

#[test]
fn colour_balance_keeps_brightness() {
    let r = EditRecipe { cb_mid_hue: 120.0, cb_mid_amount: 80.0, ..EditRecipe::default() };
    let out = one([128, 128, 128], &r);
    let luma = 0.2126 * f32::from(out[0]) + 0.7152 * f32::from(out[1]) + 0.0722 * f32::from(out[2]);
    assert!((luma - 128.0).abs() < 4.0, "luma {luma} from {out:?}");
}

// ---------- Black and white ----------

#[test]
fn black_and_white_makes_every_pixel_grey() {
    let r = EditRecipe { bw_enabled: true, ..EditRecipe::default() };
    for px in render(&COLOURS, &r) {
        assert!(px[0] == px[1] && px[1] == px[2], "{px:?}");
    }
    // Greys keep their value.
    let r_greys = render(&GREYS, &r);
    assert_eq!(r_greys, GREYS.to_vec());
}

#[test]
fn black_and_white_colour_sliders_lighten_their_colour() {
    let base = EditRecipe { bw_enabled: true, ..EditRecipe::default() };
    let red_up = EditRecipe { bw_red: 80.0, ..base.clone() };
    let red = [210, 40, 40];
    let blue = [50, 90, 210];
    assert!(one(red, &red_up)[0] > one(red, &base)[0] + 20);
    assert_eq!(one(blue, &red_up), one(blue, &base));
}

#[test]
fn black_and_white_sliders_do_nothing_while_off() {
    let r = EditRecipe { bw_red: 80.0, bw_blue: -80.0, ..EditRecipe::default() };
    default_is_identity(&r);
}

// ---------- Range and order ----------

#[test]
fn sanitizing_clamps_every_new_field() {
    let mut r = EditRecipe {
        levels_gamma: 50.0,
        levels_out_black: -5.0,
        cb_shadow_hue: 725.0,
        cb_mid_amount: 400.0,
        bw_green: -300.0,
        ..EditRecipe::default()
    };
    r.hsl_hue[0] = f32::NAN;
    r.hsl_saturation[7] = 1000.0;
    let s = r.sanitized();
    assert_eq!(s.levels_gamma, 9.99);
    assert_eq!(s.levels_out_black, 0.0);
    assert_eq!(s.cb_shadow_hue, 5.0);
    assert_eq!(s.cb_mid_amount, 100.0);
    assert_eq!(s.bw_green, -100.0);
    assert_eq!(s.hsl_hue[0], 0.0);
    assert_eq!(s.hsl_saturation[7], 100.0);
}

#[test]
fn srgb_helpers_still_round_trip() {
    for v in [0u8, 1, 64, 128, 254, 255] {
        let x = f32::from(v) / 255.0;
        assert_eq!((linear_to_srgb(srgb_to_linear(x)) * 255.0).round() as u8, v);
    }
}
