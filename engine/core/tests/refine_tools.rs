//! Refine tools: colour fringing and colour moiré. Both run on the source image, with sizes taken from its long edge,
//! so a small preview and a full-size export get the same result.

use photogenix_engine::{
    linear_to_srgb, render_linear16, render_rgba8, srgb_to_linear, EditRecipe, LinearImage16, MAX_DUST_SPOTS,
};

type Rgb = [f32; 3];

/// An image from display values (0-1); `paint` gets pixel centres as shares of the width and height.
fn image(w: u32, h: u32, paint: impl Fn(f32, f32) -> Rgb) -> LinearImage16 {
    let mut px = Vec::with_capacity((w * h * 3) as usize);
    for y in 0..h {
        for x in 0..w {
            let rgb = paint((x as f32 + 0.5) / w as f32, (y as f32 + 0.5) / h as f32);
            px.extend(rgb.map(|v| (srgb_to_linear(v) * 65535.0).round() as u16));
        }
    }
    LinearImage16::from_rgb16(w, h, px, false).unwrap()
}

fn at(img: &LinearImage16, fx: f32, fy: f32) -> Rgb {
    let x = (fx * img.width as f32) as usize;
    let y = (fy * img.height as f32) as usize;
    let i = (y * img.width as usize + x) * 3;
    [0, 1, 2].map(|c| linear_to_srgb(f32::from(img.pixels[i + c]) / 65535.0))
}

fn chroma(rgb: Rgb) -> f32 {
    rgb.iter().fold(0.0f32, |m, v| m.max(*v)) - rgb.iter().fold(1.0f32, |m, v| m.min(*v))
}

fn display_luma(rgb: Rgb) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

fn linear_luma(rgb: Rgb) -> f32 {
    display_luma(rgb.map(srgb_to_linear))
}

const DARK: Rgb = [0.12, 0.12, 0.12];
const BRIGHT: Rgb = [0.85, 0.85, 0.85];
const PURPLE: Rgb = [0.5, 0.3, 0.75];
const GREEN: Rgb = [0.35, 0.7, 0.4];

/// Dark grey on the left, bright grey on the right, a thin coloured fringe where they meet.
fn fringed(w: u32, colour: Rgb) -> LinearImage16 {
    image(w, w * 2 / 3, |x, _| {
        if x < 0.5 {
            DARK
        } else if x < 0.502 {
            colour
        } else {
            BRIGHT
        }
    })
}

fn purple(amount: f32) -> EditRecipe {
    EditRecipe { fringe_purple: amount, ..EditRecipe::default() }
}

fn green(amount: f32) -> EditRecipe {
    EditRecipe { fringe_green: amount, ..EditRecipe::default() }
}

// ---------- recipe ----------

#[test]
fn defaults_change_nothing_and_older_recipes_still_load() {
    let img = fringed(1000, PURPLE);
    assert_eq!(render_linear16(&img, &EditRecipe::default()).pixels, img.pixels);
    let old: EditRecipe = serde_json::from_str(r#"{"schema_version":4,"exposure_ev":0.5}"#).unwrap();
    let d = EditRecipe::default();
    assert_eq!(old.dust_spots, d.dust_spots);
    assert_eq!([old.fringe_purple_from, old.fringe_purple_to], [d.fringe_purple_from, d.fringe_purple_to]);
    assert_eq!([old.fringe_green_from, old.fringe_green_to], [d.fringe_green_from, d.fringe_green_to]);
    assert_eq!([old.moire, old.moire_size], [0.0, d.moire_size]);
}

#[test]
fn settings_are_clamped() {
    let r = EditRecipe {
        dust_spots: std::iter::once([f32::NAN, 0.5, 0.01]).chain((0..MAX_DUST_SPOTS + 5).map(|_| [1.5, -0.5, 0.9])).collect(),
        fringe_purple: 400.0,
        fringe_green: f32::NAN,
        fringe_purple_from: -10.0,
        moire: -3.0,
        moire_size: f32::INFINITY,
        ..EditRecipe::default()
    }
    .sanitized();
    assert_eq!(r.dust_spots.len(), MAX_DUST_SPOTS);
    assert_eq!(r.dust_spots[0], [1.0, 0.0, 0.03]);
    assert_eq!([r.fringe_purple, r.fringe_green, r.fringe_purple_from], [100.0, 0.0, 350.0]);
    assert_eq!([r.moire, r.moire_size], [0.0, 50.0]);
}

#[test]
fn dust_spots_are_healed_by_the_page_and_leave_the_engine_render_alone() {
    let img = fringed(300, PURPLE);
    let r = EditRecipe { dust_spots: vec![[0.5, 0.5, 0.01]], ..EditRecipe::default() };
    assert_eq!(render_linear16(&img, &r).pixels, img.pixels);
}

// ---------- fringing ----------

#[test]
fn a_purple_edge_on_grey_loses_its_colour_and_keeps_its_brightness() {
    let img = fringed(1000, PURPLE);
    let out = render_linear16(&img, &purple(100.0));
    let (before, after) = (at(&img, 0.501, 0.5), at(&out, 0.501, 0.5));
    assert!(chroma(before) > 0.4);
    assert!(chroma(after) < 0.02, "still coloured: {after:?}");
    assert!((linear_luma(before) - linear_luma(after)).abs() < 0.002);
    // The greys on both sides are untouched.
    for x in [0.3, 0.499, 0.51, 0.8] {
        assert_eq!(at(&img, x, 0.5), at(&out, x, 0.5));
    }
}

#[test]
fn amount_is_gradual_and_each_colour_has_its_own() {
    let img = fringed(1000, PURPLE);
    let half = chroma(at(&render_linear16(&img, &purple(50.0)), 0.501, 0.5));
    assert!(half > 0.1 && half < 0.4, "half {half}");
    assert_eq!(render_linear16(&img, &green(100.0)).pixels, img.pixels);

    let img = fringed(1000, GREEN);
    assert!(chroma(at(&render_linear16(&img, &green(100.0)), 0.501, 0.5)) < 0.02);
    assert_eq!(render_linear16(&img, &purple(100.0)).pixels, img.pixels);
}

#[test]
fn real_purple_areas_keep_their_colour_even_at_their_own_edge() {
    // A large purple dress against bright grey: not a fringe, neither inside nor along its edge.
    let img = image(1000, 660, |x, _| if x < 0.5 { PURPLE } else { BRIGHT });
    let out = render_linear16(&img, &purple(100.0));
    for x in [0.1, 0.3, 0.49, 0.4995] {
        assert!((chroma(at(&out, x, 0.5)) - chroma(at(&img, x, 0.5))).abs() < 0.02, "at {x}: {:?}", at(&out, x, 0.5));
    }
}

#[test]
fn a_thin_purple_line_away_from_any_contrast_is_kept() {
    let grey = [0.4, 0.4, 0.4];
    let soft = [0.42, 0.38, 0.5];
    let img = image(1000, 660, |x, _| if (0.5..0.502).contains(&x) { soft } else { grey });
    assert_eq!(render_linear16(&img, &purple(100.0)).pixels, img.pixels);
}

#[test]
fn the_hue_range_decides_what_counts_and_may_wrap_past_red() {
    let img = fringed(1000, [0.75, 0.3, 0.35]); // a red fringe, hue about 353
    assert_eq!(render_linear16(&img, &purple(100.0)).pixels, img.pixels);
    let wide = EditRecipe { fringe_purple_from: 330.0, fringe_purple_to: 20.0, ..purple(100.0) };
    assert!(chroma(at(&render_linear16(&img, &wide), 0.501, 0.5)) < 0.02);
}

#[test]
fn fringing_matches_between_preview_and_export_sizes() {
    for w in [800, 1000, 4000] {
        let out = render_linear16(&fringed(w, PURPLE), &purple(80.0));
        let c = chroma(at(&out, 0.501, 0.5));
        assert!(c > 0.05 && c < 0.2, "{w}: {c}");
        let dress = image(w, w * 2 / 3, |x, _| if x < 0.5 { PURPLE } else { BRIGHT });
        let kept = chroma(at(&render_linear16(&dress, &purple(80.0)), 0.49, 0.5));
        assert!(kept > 0.43, "{w}: dress {kept}");
    }
}

// ---------- moiré ----------

/// Grey cloth (with a fine luminance weave) carrying diagonal colour bands on the left half; plain skin on the right.
fn cloth(w: u32) -> LinearImage16 {
    image(w, w * 2 / 3, |x, y| {
        if x > 0.6 {
            return [0.78, 0.6, 0.5];
        }
        let weave = 0.06 * (x * 900.0).sin() * (y * 600.0).sin();
        let band = 0.08 * ((x + y * 0.5) * 2.0 * std::f32::consts::PI * 90.0).sin();
        let l = 0.5 + weave;
        // Red against blue at constant display luma.
        let (r, b) = (l + band, l - band);
        let g = (l - 0.2126 * r - 0.0722 * b) / 0.7152;
        [r, g, b]
    })
}

fn moire(amount: f32) -> EditRecipe {
    EditRecipe { moire: amount, ..EditRecipe::default() }
}

/// Mean colour left in the middle of the banded cloth.
fn band_colour(img: &LinearImage16) -> f32 {
    let n = 60;
    (0..n * n)
        .map(|i| chroma(at(img, 0.15 + 0.3 * (i % n) as f32 / n as f32, 0.2 + 0.6 * (i / n) as f32 / n as f32)))
        .sum::<f32>()
        / (n * n) as f32
}

#[test]
fn a_colour_interference_pattern_loses_its_colour_and_keeps_its_detail() {
    let img = cloth(1200);
    let out = render_linear16(&img, &moire(100.0));
    let (before, after) = (band_colour(&img), band_colour(&out));
    assert!(after < before * 0.25, "{before} -> {after}");
    // Every pixel keeps its display luminance, so the weave stays.
    for i in 0..400 {
        let (x, y) = (0.05 + 0.5 * (i % 20) as f32 / 20.0, 0.05 + 0.9 * (i / 20) as f32 / 20.0);
        assert!((display_luma(at(&img, x, y)) - display_luma(at(&out, x, y))).abs() < 0.004);
    }
}

#[test]
fn smooth_colour_and_single_colour_edges_are_left_alone() {
    let img = cloth(1200);
    let out = render_linear16(&img, &moire(100.0));
    for x in [0.7, 0.8, 0.95] {
        assert_eq!(at(&img, x, 0.5), at(&out, x, 0.5));
    }
    // A gradient, and a hard edge between two colours of like brightness.
    let smooth = image(900, 600, |x, y| [0.5 + 0.3 * x, 0.5, 0.4 + 0.3 * y]);
    assert_eq!(render_linear16(&smooth, &moire(100.0)).pixels, smooth.pixels);
    let edge = image(900, 600, |x, _| if x < 0.5 { [0.8, 0.4, 0.3] } else { [0.3, 0.5, 0.8] });
    assert_eq!(render_linear16(&edge, &moire(100.0)).pixels, edge.pixels);
}

#[test]
fn moire_amount_is_gradual_and_size_reaches_wider_bands() {
    let img = cloth(1200);
    let (none, half, full) = (band_colour(&img), band_colour(&render_linear16(&img, &moire(50.0))), band_colour(&render_linear16(&img, &moire(100.0))));
    assert!(full < half && half < none * 0.9);
    let small = EditRecipe { moire_size: 5.0, ..moire(100.0) };
    let large = EditRecipe { moire_size: 80.0, ..moire(100.0) };
    let wide = image(1200, 800, |x, _| {
        let band = 0.08 * (x * 2.0 * std::f32::consts::PI * 70.0).sin();
        [0.5 + band, 0.5 - band * 0.2, 0.5 - band]
    });
    assert!(band_colour(&render_linear16(&wide, &large)) < 0.35 * band_colour(&render_linear16(&wide, &small)));
}

#[test]
fn moire_matches_between_preview_and_export_sizes() {
    let left = [1200, 2000, 3000].map(|w| {
        let img = cloth(w);
        band_colour(&render_linear16(&img, &moire(80.0))) / band_colour(&img)
    });
    for l in left {
        assert!((l - left[2]).abs() < 0.08, "{left:?}");
    }
}

#[test]
fn tiny_images_and_everything_at_once_do_not_panic() {
    let r = EditRecipe { fringe_purple: 100.0, fringe_green: 100.0, moire: 100.0, moire_size: 100.0, ..EditRecipe::default() };
    for (w, h) in [(1, 1), (2, 5), (7, 3)] {
        let img = image(w, h, |x, y| [x, y, 1.0 - x]);
        assert_eq!(render_rgba8(&img, &r).len(), (w * h * 4) as usize);
    }
}
