use photogenix_engine::{image_buf::render_linear16, recipe::BaseCurve, EditRecipe, LinearImage16};

fn ramp(is_raw: bool) -> LinearImage16 {
    LinearImage16 {
        width: 5,
        height: 1,
        pixels: [0, 11796, 52428, 58982, 65535].into_iter().flat_map(|v| [v; 3]).collect(),
        is_raw,
    }
}

#[test]
fn auto_lifts_midtones_and_rolls_off_highlights() {
    let rendered = render_linear16(&ramp(true), &EditRecipe::default());
    let greys: Vec<_> = rendered.pixels.chunks_exact(3).map(|px| px[0]).collect();
    assert_eq!(greys[0], 0);
    assert!((12500..=14500).contains(&greys[1]));
    assert!(greys[2] < greys[3] && greys[3] < greys[4]);
    assert!(greys[4] - greys[3] < greys[3] - greys[2]);
    assert_eq!(greys[4], 65535);
}

#[test]
fn linear_preserves_raw_and_auto_leaves_non_raw_unchanged() {
    let linear = EditRecipe { base_curve: BaseCurve::Linear, ..EditRecipe::default() };
    assert_eq!(render_linear16(&ramp(true), &linear).pixels, ramp(true).pixels);
    assert_eq!(render_linear16(&ramp(false), &EditRecipe::default()).pixels, ramp(false).pixels);
}

#[test]
fn legacy_recipe_json_preserves_the_linear_render() {
    let legacy: EditRecipe = serde_json::from_str("{}").unwrap();
    assert_eq!(legacy.base_curve, BaseCurve::Linear);
    assert_eq!(render_linear16(&ramp(true), &legacy).pixels, ramp(true).pixels);
}
