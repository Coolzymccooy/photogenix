//! Local adjustments: mask shapes, blending, and preview against export size.

use photogenix_engine::{
    downscale_linear16, layer_mask_alpha, render_linear16, AdjustmentLayer, BrushStroke, EditRecipe, LayerAdjustments,
    LayerMask, LinearGradient, LinearImage16, RadialGradient, RangeMask, MAX_LAYERS, MAX_STROKES, MAX_STROKE_POINTS,
};

fn flat(w: u32, h: u32, rgb: [f32; 3]) -> LinearImage16 {
    let px = rgb.map(|c| (c * 65535.0) as u16);
    LinearImage16::from_rgb16(w, h, px.repeat((w * h) as usize), false).unwrap()
}

fn grey() -> LinearImage16 {
    flat(300, 200, [0.18; 3])
}

fn dab(x: f32, y: f32, radius: f32, hardness: f32) -> BrushStroke {
    BrushStroke { points: vec![[x, y]], radius, hardness, flow: 100.0, erase: false }
}

fn brighter(mask: LayerMask) -> EditRecipe {
    with_layer(mask, LayerAdjustments { exposure_ev: 1.0, ..Default::default() })
}

fn with_layer(mask: LayerMask, adjust: LayerAdjustments) -> EditRecipe {
    EditRecipe { layers: vec![AdjustmentLayer { name: "Test".into(), mask, adjust, ..Default::default() }], ..Default::default() }
}

fn painted(strokes: Vec<BrushStroke>) -> LayerMask {
    LayerMask { strokes, ..Default::default() }
}

fn at(img: &LinearImage16, x: f32, y: f32) -> [f32; 3] {
    let px = ((x * img.width as f32) as usize, (y * img.height as f32) as usize);
    let i = (px.1 * img.width as usize + px.0) * 3;
    [0, 1, 2].map(|c| f32::from(img.pixels[i + c]) / 65535.0)
}

/// Mask weight 0-1 at a normalised output position.
fn weight(img: &LinearImage16, r: &EditRecipe, x: f32, y: f32) -> f32 {
    let (w, h, a) = layer_mask_alpha(img, r, 0).unwrap();
    f32::from(a[(y * h as f32) as usize * w as usize + (x * w as f32) as usize]) / 255.0
}

#[test]
fn a_dab_changes_only_what_it_covers() {
    let img = grey();
    let out = render_linear16(&img, &brighter(painted(vec![dab(0.5, 0.5, 0.1, 80.0)])));
    assert!((at(&out, 0.5, 0.5)[0] - 0.36).abs() < 0.002, "one stop up in the middle: {:?}", at(&out, 0.5, 0.5));
    assert_eq!(at(&out, 0.1, 0.1), at(&img, 0.1, 0.1));
    assert_eq!(at(&out, 0.62, 0.5), at(&img, 0.62, 0.5), "just past the radius");
}

#[test]
fn the_brush_is_round_on_a_wide_photo() {
    let img = grey();
    let r = brighter(painted(vec![dab(0.5, 0.5, 0.1, 100.0)]));
    // Radius 0.1 of 300 px is 30 px: 0.1 of the width, 0.15 of the height.
    assert!(weight(&img, &r, 0.58, 0.5) > 0.9 && weight(&img, &r, 0.5, 0.63) > 0.9);
    assert!(weight(&img, &r, 0.615, 0.5) < 0.1 && weight(&img, &r, 0.5, 0.67) < 0.1);
}

#[test]
fn hardness_sets_the_feather_and_flow_the_strength() {
    let img = grey();
    let hard = brighter(painted(vec![dab(0.5, 0.5, 0.2, 100.0)]));
    let soft = brighter(painted(vec![dab(0.5, 0.5, 0.2, 0.0)]));
    assert!(weight(&img, &hard, 0.65, 0.5) > 0.99);
    let s = weight(&img, &soft, 0.65, 0.5);
    assert!(s > 0.05 && s < 0.5, "{s}");
    let half = brighter(painted(vec![BrushStroke { flow: 50.0, ..dab(0.5, 0.5, 0.2, 100.0) }]));
    assert!((weight(&img, &half, 0.5, 0.5) - 0.5).abs() < 0.01);
}

#[test]
fn a_stroke_does_not_build_up_on_itself_but_two_strokes_do() {
    let img = grey();
    let back_and_forth = BrushStroke { points: vec![[0.3, 0.5], [0.7, 0.5], [0.3, 0.5]], flow: 50.0, ..dab(0.0, 0.0, 0.1, 100.0) };
    let once = brighter(painted(vec![back_and_forth.clone()]));
    assert!((weight(&img, &once, 0.5, 0.5) - 0.5).abs() < 0.01);
    let twice = brighter(painted(vec![back_and_forth.clone(), back_and_forth]));
    assert!((weight(&img, &twice, 0.5, 0.5) - 0.75).abs() < 0.01);
}

#[test]
fn erasing_takes_the_mask_away() {
    let img = grey();
    let erase = BrushStroke { erase: true, ..dab(0.4, 0.5, 0.05, 100.0) };
    let line = BrushStroke { points: vec![[0.2, 0.5], [0.8, 0.5]], ..dab(0.0, 0.0, 0.1, 100.0) };
    let out = render_linear16(&img, &brighter(painted(vec![line, erase.clone()])));
    assert_eq!(at(&out, 0.4, 0.5), at(&img, 0.4, 0.5));
    assert!(at(&out, 0.6, 0.5)[0] > 0.35);
    // Erasing on its own leaves nothing to show; erasing a gradient works too.
    assert_eq!(render_linear16(&img, &brighter(painted(vec![erase.clone()]))), img);
    let cut = brighter(LayerMask { fill: true, strokes: vec![erase], ..Default::default() });
    assert!(weight(&img, &cut, 0.4, 0.5) < 0.01 && weight(&img, &cut, 0.8, 0.5) > 0.99);
}

#[test]
fn a_linear_gradient_is_full_at_its_start_and_gone_at_its_end() {
    let img = grey();
    let r = brighter(LayerMask { linear: Some(LinearGradient { start: [0.5, 0.2], end: [0.5, 0.8] }), ..Default::default() });
    assert!(weight(&img, &r, 0.1, 0.1) > 0.99 && weight(&img, &r, 0.9, 0.19) > 0.99);
    assert!((weight(&img, &r, 0.5, 0.5) - 0.5).abs() < 0.02);
    assert!(weight(&img, &r, 0.5, 0.82) < 0.01);
    // A diagonal runs square to the line on the photo, not on the 0-1 axes.
    let d = brighter(LayerMask { linear: Some(LinearGradient { start: [0.0, 0.0], end: [1.0, 1.0] }), ..Default::default() });
    // (0.5 + 100/300, 0.5 - 150/200) would leave the frame; take a third of that step.
    assert!((weight(&img, &d, 0.5 + 0.111, 0.5 - 0.25) - 0.5).abs() < 0.02);
}

#[test]
fn a_radial_gradient_is_full_inside_and_turns() {
    let img = grey();
    let g = RadialGradient { centre: [0.5, 0.5], radius: [0.3, 0.1], angle: 0.0, feather: 20.0 };
    let r = brighter(LayerMask { radial: Some(g), ..Default::default() });
    assert!(weight(&img, &r, 0.7, 0.5) > 0.99);
    assert!(weight(&img, &r, 0.5, 0.7) < 0.01, "30 px tall");
    let turned = brighter(LayerMask { radial: Some(RadialGradient { angle: 90.0, ..g }), ..Default::default() });
    assert!(weight(&img, &turned, 0.7, 0.5) < 0.01 && weight(&img, &turned, 0.5, 0.8) > 0.99);
    let outside = brighter(LayerMask { radial: Some(g), invert: true, ..Default::default() });
    assert!(weight(&img, &outside, 0.5, 0.5) < 0.01 && weight(&img, &outside, 0.05, 0.05) > 0.99);
}

#[test]
fn range_keeps_a_brightness_or_a_colour() {
    // Left half dark blue, right half bright orange.
    let mut img = grey();
    for (i, px) in img.pixels.as_chunks_mut::<3>().0.iter_mut().enumerate() {
        let c: [f32; 3] = if i % 300 < 150 { [0.01, 0.02, 0.1] } else { [0.8, 0.4, 0.1] };
        px.copy_from_slice(&c.map(|v| (v * 65535.0) as u16));
    }
    let range = |range: RangeMask| brighter(LayerMask { fill: true, range, ..Default::default() });
    let lights = range(RangeMask { luma_min: 50.0, ..Default::default() });
    assert!(weight(&img, &lights, 0.2, 0.5) < 0.01 && weight(&img, &lights, 0.8, 0.5) > 0.99);
    let darks = range(RangeMask { luma_max: 30.0, ..Default::default() });
    assert!(weight(&img, &darks, 0.2, 0.5) > 0.99 && weight(&img, &darks, 0.8, 0.5) < 0.01);
    let orange = range(RangeMask { colour: Some([0.906, 0.665, 0.349]), ..Default::default() });
    assert!(weight(&img, &orange, 0.2, 0.5) < 0.01 && weight(&img, &orange, 0.8, 0.5) > 0.99);
}

#[test]
fn opacity_order_and_visibility() {
    let img = grey();
    let full = LayerMask { fill: true, ..Default::default() };
    let half = EditRecipe {
        layers: vec![AdjustmentLayer { opacity: 50.0, ..brighter(full.clone()).layers[0].clone() }],
        ..Default::default()
    };
    assert!((at(&render_linear16(&img, &half), 0.5, 0.5)[0] - 0.27).abs() < 0.002);
    let hidden = EditRecipe {
        layers: vec![AdjustmentLayer { enabled: false, ..brighter(full.clone()).layers[0].clone() }],
        ..Default::default()
    };
    assert_eq!(render_linear16(&img, &hidden), img);

    // Raise the blacks then crush them, against crush then raise.
    let lift = AdjustmentLayer { mask: full.clone(), adjust: LayerAdjustments { levels_out_black: 120.0, ..Default::default() }, ..Default::default() };
    let crush = AdjustmentLayer { mask: full, adjust: LayerAdjustments { levels_in_black: 130.0, ..Default::default() }, ..Default::default() };
    let a = render_linear16(&img, &EditRecipe { layers: vec![lift.clone(), crush.clone()], ..Default::default() });
    let b = render_linear16(&img, &EditRecipe { layers: vec![crush, lift], ..Default::default() });
    assert_ne!(a, b);
}

#[test]
fn a_filled_layer_matches_the_same_photo_adjustment() {
    let img = flat(40, 30, [0.3, 0.2, 0.1]);
    let adjust = LayerAdjustments { exposure_ev: 0.5, saturation: 30.0, temperature_k: 6500.0, curve_rgb: vec![[0.0, 0.0], [0.5, 0.6], [1.0, 1.0]], ..Default::default() };
    let whole = EditRecipe { exposure_ev: 0.5, saturation: 30.0, temperature_k: 6500.0, curve_rgb: adjust.curve_rgb.clone(), ..Default::default() };
    let layered = with_layer(LayerMask { fill: true, ..Default::default() }, adjust);
    let (a, b) = (render_linear16(&img, &layered), render_linear16(&img, &whole));
    assert!(a.pixels.iter().zip(&b.pixels).all(|(x, y)| x.abs_diff(*y) <= 1));
}

#[test]
fn the_mask_stays_on_the_subject_through_crop_turn_and_straighten() {
    // A bright spot on dark grey; the mask is painted on it. Wherever the spot goes, the mask must follow.
    let mut img = flat(300, 200, [0.02; 3]);
    let (sx, sy) = (0.35, 0.4);
    for y in 0..200i32 {
        for x in 0..300i32 {
            if (x - 105).pow(2) + (y - 80).pow(2) < 144 {
                let i = ((y * 300 + x) * 3) as usize;
                img.pixels[i..i + 3].fill(40000);
            }
        }
    }
    let masked = brighter(painted(vec![dab(sx, sy, 0.04, 100.0)]));
    for steps in 0..4 {
        for (flip_h, flip_v) in [(false, false), (true, false), (false, true)] {
            let r = EditRecipe {
                rotate_90_steps: steps, flip_h, flip_v, rotation_deg: 7.0, keystone_v: 20.0, keystone_h: -15.0,
                crop_x: 0.1, crop_y: 0.05, crop_w: 0.85, crop_h: 0.9, ..masked.clone()
            };
            let (w, _, alpha) = layer_mask_alpha(&img, &r, 0).unwrap();
            let picture = render_linear16(&img, &EditRecipe { layers: vec![], ..r });
            let centre = |on: &dyn Fn(usize) -> bool| {
                let hits: Vec<usize> = (0..alpha.len()).filter(|i| on(*i)).collect();
                let n = hits.len().max(1) as f32;
                (hits.iter().map(|i| (i % w as usize) as f32).sum::<f32>() / n, hits.iter().map(|i| (i / w as usize) as f32).sum::<f32>() / n)
            };
            let m = centre(&|i| alpha[i] > 128);
            let p = centre(&|i| picture.pixels[i * 3] > 20000);
            assert!((m.0 - p.0).abs() < 1.0 && (m.1 - p.1).abs() < 1.0, "steps {steps}: mask {m:?} spot {p:?}");
        }
    }
}

#[test]
fn a_preview_agrees_with_the_full_size_photo() {
    // A photo with texture, so clarity and smooth have something to work on.
    let (w, h) = (2400u32, 1600u32);
    let mut pixels = Vec::with_capacity((w * h * 3) as usize);
    for y in 0..h {
        for x in 0..w {
            let v = 0.25 + 0.08 * (x as f32 / 60.0).sin() * (y as f32 / 45.0).cos();
            pixels.extend([(v * 65535.0) as u16; 3]);
        }
    }
    let full = LinearImage16::from_rgb16(w, h, pixels, false).unwrap();
    let mask = LayerMask {
        linear: Some(LinearGradient { start: [0.0, 0.1], end: [0.2, 0.6] }),
        strokes: vec![BrushStroke { points: vec![[0.4, 0.3], [0.8, 0.7]], ..dab(0.0, 0.0, 0.06, 40.0) }],
        ..Default::default()
    };
    let r = with_layer(mask, LayerAdjustments { exposure_ev: 0.7, clarity: 60.0, smooth: 40.0, ..Default::default() });
    let small = render_linear16(&downscale_linear16(&full, 800), &r);
    let big = downscale_linear16(&render_linear16(&full, &r), 800);
    let worst = small.pixels.iter().zip(&big.pixels).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
    assert!(worst < 900, "largest difference {worst} of 65535");
}

#[test]
fn clarity_and_smooth_pull_texture_in_opposite_directions() {
    let mut img = grey();
    for (i, px) in img.pixels.as_chunks_mut::<3>().0.iter_mut().enumerate() {
        px.fill(if (i % 300 / 2) % 2 == 0 { 11000 } else { 13500 });
    }
    let spread = |adjust: LayerAdjustments| {
        let out = render_linear16(&img, &with_layer(LayerMask { fill: true, ..Default::default() }, adjust));
        let row: Vec<u16> = out.pixels[100 * 900 + 300..100 * 900 + 600].to_vec();
        row.iter().max().unwrap() - row.iter().min().unwrap()
    };
    let plain = spread(LayerAdjustments { tint: 0.01, ..Default::default() });
    assert!(spread(LayerAdjustments { clarity: 100.0, ..Default::default() }) > plain + 200);
    assert!(spread(LayerAdjustments { smooth: 100.0, ..Default::default() }) + 200 < plain);
}

#[test]
fn old_recipes_read_back_unchanged_and_layers_round_trip() {
    let old: EditRecipe = serde_json::from_str(r#"{"exposure_ev":0.5,"faces":[]}"#).unwrap();
    assert!(old.layers.is_empty());
    let sparse: EditRecipe = serde_json::from_str(r#"{"layers":[{"name":"Sky","adjust":{"exposure_ev":-0.5}}]}"#).unwrap();
    let l = &sparse.layers[0];
    assert!(l.enabled && l.opacity == 100.0 && l.adjust.temperature_k == 5500.0 && l.adjust.levels_in_white == 255.0);
    let r = with_layer(
        LayerMask { radial: Some(RadialGradient { centre: [0.5; 2], radius: [0.2; 2], angle: 0.0, feather: 50.0 }), ..painted(vec![dab(0.1, 0.2, 0.3, 4.0)]) },
        LayerAdjustments::default(),
    );
    let back: EditRecipe = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
    assert_eq!(r, back);
}

#[test]
fn sanitising_caps_and_cleans() {
    let wild = BrushStroke { points: vec![[f32::NAN, 0.0]; 3], ..dab(0.0, 0.0, 0.1, 50.0) };
    let long = BrushStroke { points: (0..2000).map(|i| [i as f32 / 2000.0, 0.5]).collect(), radius: 9.0, hardness: -4.0, flow: f32::NAN, erase: false };
    let layer = AdjustmentLayer {
        name: "é".repeat(200) + "\n",
        opacity: 400.0,
        mask: LayerMask { range: RangeMask { luma_min: 80.0, luma_max: 20.0, ..Default::default() }, ..painted([vec![wild], vec![long; 400]].concat()) },
        adjust: LayerAdjustments { exposure_ev: 99.0, smooth: -5.0, ..Default::default() },
        ..Default::default()
    };
    let clean = EditRecipe { layers: vec![layer; 40], ..Default::default() }.sanitized();
    assert_eq!(clean.layers.len(), MAX_LAYERS);
    let l = &clean.layers[0];
    assert_eq!((l.name.chars().count(), l.opacity), (40, 100.0));
    assert_eq!(l.mask.strokes.len(), MAX_STROKES);
    let s = &l.mask.strokes[0];
    assert_eq!((s.points.len(), s.radius, s.hardness, s.flow), (MAX_STROKE_POINTS, 0.5, 0.0, 100.0));
    assert_eq!(s.points[MAX_STROKE_POINTS - 1], [1999.0 / 2000.0, 0.5]);
    assert_eq!((l.mask.range.luma_min, l.mask.range.luma_max), (80.0, 80.0));
    assert_eq!((l.adjust.exposure_ev, l.adjust.smooth), (5.0, 0.0));
}

#[test]
fn a_layer_that_is_not_there_has_no_mask() {
    assert!(layer_mask_alpha(&grey(), &EditRecipe::default(), 0).is_none());
}
