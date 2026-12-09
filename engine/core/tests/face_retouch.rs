//! Release 5 per-face retouch, through the public render path on synthetic faces.
//! Each test pins what a retoucher relies on: the effect lands inside its region, nothing outside moves,
//! skin keeps its finest texture, and a preview and a full-size export look the same.

use photogenix_engine::{render_linear16, EditRecipe, FaceRetouch, LinearImage16, MAX_FACES};

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// Square image whose pixels come from `f(x, y)` with x, y normalised 0-1; values are linear RGB.
fn image(size: u32, f: impl Fn(f32, f32) -> [f32; 3]) -> LinearImage16 {
    let mut px = Vec::with_capacity((size * size * 3) as usize);
    for y in 0..size {
        for x in 0..size {
            let c = f((x as f32 + 0.5) / size as f32, (y as f32 + 0.5) / size as f32);
            px.extend(c.map(|v| (v.clamp(0.0, 1.0) * 65535.0).round() as u16));
        }
    }
    LinearImage16::from_rgb16(size, size, px, false).unwrap()
}

fn rect(x0: f32, y0: f32, x1: f32, y1: f32) -> Vec<[f32; 2]> {
    vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

fn inside(p: (f32, f32), r: (f32, f32, f32, f32)) -> bool {
    p.0 >= r.0 && p.0 <= r.2 && p.1 >= r.1 && p.1 <= r.3
}

/// A face covering the middle of the frame, with eyes, brows, mouth and irises placed like a portrait.
fn face() -> FaceRetouch {
    FaceRetouch {
        outline: rect(0.2, 0.15, 0.8, 0.9),
        left_eye: rect(0.56, 0.38, 0.7, 0.44),
        right_eye: rect(0.3, 0.38, 0.44, 0.44),
        left_iris: [0.63, 0.41, 0.025],
        right_iris: [0.37, 0.41, 0.025],
        left_brow: rect(0.55, 0.3, 0.72, 0.33),
        right_brow: rect(0.28, 0.3, 0.45, 0.33),
        lips_outer: rect(0.38, 0.68, 0.62, 0.8),
        lips_inner: rect(0.42, 0.72, 0.58, 0.76),
        left_under_eye: rect(0.55, 0.45, 0.71, 0.52),
        right_under_eye: rect(0.29, 0.45, 0.45, 0.52),
        ..FaceRetouch::default()
    }
}

fn recipe(faces: Vec<FaceRetouch>) -> EditRecipe {
    EditRecipe { faces, ..EditRecipe::default() }
}

fn px(img: &LinearImage16, x: f32, y: f32) -> [f32; 3] {
    let (w, h) = (img.width as f32, img.height as f32);
    let i = (((y * h) as u32).min(img.height - 1) * img.width + ((x * w) as u32).min(img.width - 1)) as usize * 3;
    [0, 1, 2].map(|c| f32::from(img.pixels[i + c]) / 65535.0)
}

fn luma(c: [f32; 3]) -> f32 {
    LUMA[0] * c[0] + LUMA[1] * c[1] + LUMA[2] * c[2]
}

/// Skin: warm base, blotches (middle frequencies, period ~1/12 of the face) and pores (2 px checker).
fn skin(size: u32) -> impl Fn(f32, f32) -> [f32; 3] {
    move |x, y| {
        let blotch = 0.06 * (x * 75.0).sin() * (y * 75.0).sin();
        let (ix, iy) = ((x * size as f32) as u32, (y * size as f32) as u32);
        let pore = if (ix + iy) % 2 == 0 { 0.012 } else { -0.012 };
        let v = 0.32 + blotch + pore;
        [v * 1.25, v, v * 0.8]
    }
}

/// Texture in a region: finest (mean squared step between neighbours) and blotches (variance of 9 px box means).
fn texture(img: &LinearImage16, r: (f32, f32, f32, f32)) -> (f32, f32) {
    let w = img.width as i64;
    let l = |x: i64, y: i64| {
        let i = ((y * w + x) * 3) as usize;
        luma([0, 1, 2].map(|c| f32::from(img.pixels[i + c]) / 65535.0))
    };
    let (mut fine, mut means) = (0.0, Vec::new());
    for y in ((r.1 * w as f32) as i64 + 6)..((r.3 * w as f32) as i64 - 6) {
        for x in ((r.0 * w as f32) as i64 + 6)..((r.2 * w as f32) as i64 - 6) {
            fine += (l(x, y) - l(x + 1, y)).powi(2);
            let mut m = 0.0;
            for dy in -4..=4 {
                for dx in -4..=4 {
                    m += l(x + dx, y + dy);
                }
            }
            means.push(m / 81.0);
        }
    }
    let n = means.len() as f32;
    let avg = means.iter().sum::<f32>() / n;
    (fine / n, means.iter().map(|m| (m - avg).powi(2)).sum::<f32>() / n)
}

#[test]
fn faces_with_neutral_sliders_change_nothing() {
    let img = image(160, skin(160));
    let out = render_linear16(&img, &recipe(vec![face()]));
    assert_eq!(out.pixels, img.pixels);
}

#[test]
fn smoothing_flattens_blotches_but_keeps_pores_and_spares_everything_outside() {
    // Pores one pixel wide on a 360 px face (0.3 % of its width), as at a typical full-size export.
    let size = 600;
    let img = image(size, skin(size));
    let smooth = FaceRetouch { skin_smooth: 100.0, ..face() };
    let out = render_linear16(&img, &recipe(vec![smooth]));
    let cheek = (0.25, 0.55, 0.36, 0.66);
    let (fine0, mid0) = texture(&img, cheek);
    let (fine1, mid1) = texture(&out, cheek);
    assert!(mid1 < mid0 * 0.35, "blotches should mostly go: {mid0} -> {mid1}");
    assert!(fine1 > fine0 * 0.6, "pores should stay: {fine0} -> {fine1}");
    // Outside the face and inside the eyes nothing changes.
    for (x, y) in [(0.05, 0.05), (0.1, 0.5), (0.95, 0.95), (0.62, 0.41), (0.37, 0.41)] {
        assert_eq!(px(&out, x, y), px(&img, x, y), "pixel at {x},{y} moved");
    }
}

#[test]
fn under_eye_lifts_dark_circles_only() {
    let dark = (0.3, 0.46, 0.44, 0.5);
    let img = image(200, |x, y| if inside((x, y), dark) { [0.12, 0.1, 0.1] } else { [0.3, 0.24, 0.2] });
    let out = render_linear16(&img, &recipe(vec![FaceRetouch { under_eye: 100.0, ..face() }]));
    assert!(luma(px(&out, 0.37, 0.48)) > luma(px(&img, 0.37, 0.48)) * 1.3);
    assert_eq!(px(&out, 0.37, 0.6), px(&img, 0.37, 0.6), "cheek below untouched");
}

#[test]
fn whites_lighten_and_neutralise_the_sclera_not_the_iris() {
    let img = image(200, |x, y| {
        let d = ((x - 0.37).powi(2) + (y - 0.41).powi(2)).sqrt();
        if d < 0.025 { [0.08, 0.05, 0.03] } else { [0.55, 0.5, 0.36] }
    });
    let out = render_linear16(&img, &recipe(vec![FaceRetouch { eye_whites: 100.0, ..face() }]));
    let (before, after) = (px(&img, 0.32, 0.41), px(&out, 0.32, 0.41));
    assert!(luma(after) > luma(before));
    assert!((after[0] - after[2]) < (before[0] - before[2]) * 0.7, "less yellow: {before:?} -> {after:?}");
    assert_eq!(px(&out, 0.37, 0.41), px(&img, 0.37, 0.41), "iris centre untouched");
}

#[test]
fn iris_gains_local_contrast() {
    let img = image(400, |x, y| {
        let d = ((x - 0.37).powi(2) + (y - 0.41).powi(2)).sqrt();
        let ring = if ((d * 400.0) as u32 / 2).is_multiple_of(2) { 0.03 } else { -0.03 };
        if d < 0.025 { [0.15 + ring, 0.1 + ring, 0.06 + ring] } else { [0.5, 0.48, 0.45] }
    });
    let out = render_linear16(&img, &recipe(vec![FaceRetouch { iris: 100.0, ..face() }]));
    let spread = |im: &LinearImage16| {
        let v: Vec<f32> = (0..20).map(|i| luma(px(im, 0.37 + i as f32 * 0.001, 0.41))).collect();
        v.iter().cloned().fold(f32::MIN, f32::max) - v.iter().cloned().fold(f32::MAX, f32::min)
    };
    assert!(spread(&out) > spread(&img) * 1.2);
}

#[test]
fn iris_clarity_stays_inside_the_eye_opening_on_a_squint() {
    // A squint: the eye opening is a thin slit (y 0.405-0.415) but the iris circle reaches 0.025 above and below.
    let squint = FaceRetouch {
        iris: 100.0,
        right_eye: rect(0.3, 0.405, 0.44, 0.415),
        ..face()
    };
    let img = image(400, |x, _y| {
        let ring = if ((x * 400.0) as u32 / 2).is_multiple_of(2) { 0.04 } else { -0.04 };
        [0.3 + ring, 0.25 + ring, 0.22 + ring]
    });
    let out = render_linear16(&img, &recipe(vec![squint]));
    // Eyelid skin over the iris, outside the opening, is untouched.
    assert_eq!(px(&out, 0.37, 0.393), px(&img, 0.37, 0.393));
    assert_eq!(px(&out, 0.37, 0.428), px(&img, 0.37, 0.428));
    // Inside the opening the iris still gains contrast.
    assert_ne!(px(&out, 0.37, 0.41), px(&img, 0.37, 0.41));
}

#[test]
fn teeth_whiten_but_red_tongue_and_lips_stay() {
    let tongue = (0.42, 0.745, 0.58, 0.76);
    let img = image(200, |x, y| {
        if inside((x, y), tongue) {
            [0.45, 0.08, 0.1]
        } else if inside((x, y), (0.42, 0.72, 0.58, 0.76)) {
            [0.55, 0.45, 0.25]
        } else {
            [0.4, 0.15, 0.15]
        }
    });
    let out = render_linear16(&img, &recipe(vec![FaceRetouch { teeth_whiten: 100.0, ..face() }]));
    let (before, after) = (px(&img, 0.5, 0.73), px(&out, 0.5, 0.73));
    assert!(luma(after) > luma(before));
    assert!(after[0] - after[2] < (before[0] - before[2]) * 0.7, "less yellow: {before:?} -> {after:?}");
    let t = px(&out, 0.5, 0.753);
    let t0 = px(&img, 0.5, 0.753);
    assert!((t[1] - t0[1]).abs() < 0.02, "tongue keeps its colour: {t0:?} -> {t:?}");
    assert_eq!(px(&out, 0.4, 0.69), px(&img, 0.4, 0.69), "outer lip untouched");
}

#[test]
fn preview_and_full_size_export_look_the_same() {
    let r = recipe(vec![FaceRetouch { skin_smooth: 80.0, under_eye: 60.0, ..face() }]);
    // Only content that scales with the photo (blotches), so both sizes show the same skin.
    let blotchy = |x: f32, y: f32| {
        let v = 0.32 + 0.06 * (x * 75.0).sin() * (y * 75.0).sin();
        [v * 1.25, v, v * 0.8]
    };
    let small_src = image(150, blotchy);
    let big_src = image(600, blotchy);
    let small = render_linear16(&small_src, &r);
    let big = render_linear16(&big_src, &r);
    // Mean change across the cheek, as a share of the original: within a few percent of each other.
    let change = |a: &LinearImage16, b: &LinearImage16| {
        let mut s = 0.0;
        for i in 0..40 {
            for j in 0..40 {
                let (x, y) = (0.25 + i as f32 * 0.0025, 0.55 + j as f32 * 0.0025);
                s += (luma(px(a, x, y)) - luma(px(b, x, y))).abs();
            }
        }
        s / 1600.0
    };
    let (cs, cb) = (change(&small, &small_src), change(&big, &big_src));
    assert!(cs > 0.0 && cb > 0.0);
    assert!((cs / cb - 1.0).abs() < 0.25, "preview {cs} vs export {cb}");
}

#[test]
fn retouch_follows_the_face_through_a_crop() {
    let dark = (0.3, 0.46, 0.44, 0.5);
    let img = image(200, |x, y| if inside((x, y), dark) { [0.12, 0.1, 0.1] } else { [0.3, 0.24, 0.2] });
    let cropped = EditRecipe { crop_x: 0.2, crop_y: 0.3, crop_w: 0.5, crop_h: 0.5, ..recipe(vec![FaceRetouch { under_eye: 100.0, ..face() }]) };
    let plain = EditRecipe { crop_x: 0.2, crop_y: 0.3, crop_w: 0.5, crop_h: 0.5, ..EditRecipe::default() };
    let a = render_linear16(&img, &cropped);
    let b = render_linear16(&img, &plain);
    // Source (0.37, 0.48) lands at ((0.37-0.2)/0.5, (0.48-0.3)/0.5) in the crop.
    assert!(luma(px(&a, 0.34, 0.36)) > luma(px(&b, 0.34, 0.36)) * 1.3);
}

#[test]
fn sanitising_limits_faces_points_and_sliders() {
    let mut big = face();
    big.outline = (0..200).map(|i| [i as f32 / 200.0, 2.0]).collect();
    big.skin_smooth = 400.0;
    big.left_iris = [f32::NAN, 0.5, 3.0];
    let r = recipe(vec![big; MAX_FACES + 5]).sanitized();
    assert_eq!(r.faces.len(), MAX_FACES);
    let f = &r.faces[0];
    assert!(f.outline.len() <= 64);
    assert!(f.outline.iter().all(|p| (0.0..=1.0).contains(&p[1])));
    assert_eq!(f.skin_smooth, 100.0);
    assert_eq!(f.left_iris, [0.0, 0.5, 0.25]);
}

#[test]
fn blemish_spots_are_kept_for_healing_but_do_not_change_the_render() {
    let img = image(120, skin(120));
    let mut f = FaceRetouch { blemishes: 250.0, ..face() };
    f.blemish_spots = (0..100).map(|i| [i as f32 / 100.0, 0.5, 0.01]).collect();
    f.blemish_spots.push([f32::NAN, 0.1, 0.1]);
    let r = recipe(vec![f]);
    let s = r.sanitized();
    assert_eq!(s.faces[0].blemishes, 100.0);
    assert_eq!(s.faces[0].blemish_spots.len(), photogenix_engine::MAX_BLEMISH_SPOTS);
    assert_eq!(render_linear16(&img, &r).pixels, img.pixels, "healing happens before the engine");
}

#[test]
fn older_recipes_have_no_faces() {
    let v3: EditRecipe = serde_json::from_str(r#"{"schema_version":3}"#).unwrap();
    assert!(v3.faces.is_empty());
}

#[test]
fn even_skin_tone_reduces_redness_without_changing_luminance() {
    for tone in [0.08, 0.45] {
        let src = image(128, |x, y| {
            let texture = if (x * 128.0) as u32 % 2 == 0 { 0.95 } else { 1.05 };
            let skin = if inside((x, y), (0.45, 0.52, 0.58, 0.65)) {
                [1.65, 0.85, 0.70]
            } else {
                [1.20, 0.98, 0.70]
            };
            skin.map(|c| c * tone * texture)
        });
        let neutral = render_linear16(&src, &recipe(vec![face()]));
        assert_eq!(neutral.pixels, src.pixels);
        let even = FaceRetouch { skin_tone_even: 100.0, ..face() };
        let out = render_linear16(&src, &recipe(vec![even]));
        let normal = px(&src, 0.37, 0.59);
        for x in [0.5, 0.51] {
            let before = px(&src, x, 0.59);
            let after = px(&out, x, 0.59);
            let redness = |c: [f32; 3]| (c[0] - c[1]) / (c[0] + c[1] + c[2]);
            assert!((redness(after) - redness(normal)).abs() < (redness(before) - redness(normal)).abs() * 0.25);
            assert!((luma(before) - luma(after)).abs() < 2.0 / 65535.0);
        }
        assert_eq!(px(&out, 0.1, 0.59), px(&src, 0.1, 0.59));
        assert_eq!(px(&out, 0.63, 0.41), px(&src, 0.63, 0.41));
    }
}
