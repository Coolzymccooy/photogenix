//! Healed patches: small RGBA windows the page fills with LaMa, blended into the engine's own decode of the photo
//! (any format, raw included) before rendering. Display-value pixels; alpha is the blend.

use photogenix_engine::{
    apply_heal_patches, encode_heal_patches, export_tiff16, linear_to_srgb, parse_heal_patches, render_rgba8,
    split_healed_body, srgb_to_linear, EditRecipe, HealPatch, LinearImage16,
};

fn flat(w: u32, h: u32, srgb: [u8; 3]) -> LinearImage16 {
    let px = (0..w * h)
        .flat_map(|_| srgb.map(|v| (srgb_to_linear(f32::from(v) / 255.0) * 65535.0).round() as u16))
        .collect();
    LinearImage16::from_rgb16(w, h, px, false).unwrap()
}

fn patch(x: u32, y: u32, w: u32, h: u32, rgb: [u8; 3], alpha: u8) -> HealPatch {
    HealPatch { x, y, w, h, rgba: (0..w * h).flat_map(|_| [rgb[0], rgb[1], rgb[2], alpha]).collect() }
}

fn display(img: &LinearImage16, x: u32, y: u32) -> [u8; 3] {
    let i = ((y * img.width + x) * 3) as usize;
    [0, 1, 2].map(|c| (linear_to_srgb(f32::from(img.pixels[i + c]) / 65535.0) * 255.0).round() as u8)
}

#[test]
fn an_opaque_patch_replaces_its_pixels_and_nothing_else() {
    let img = flat(20, 10, [120, 100, 90]);
    let out = apply_heal_patches(&img, &[patch(5, 2, 4, 3, [200, 150, 130], 255)]);
    assert_eq!(display(&out, 6, 3), [200, 150, 130]);
    assert_eq!(display(&out, 4, 3), [120, 100, 90]);
    assert_eq!(display(&out, 9, 3), [120, 100, 90]);
    assert_eq!(display(&out, 6, 5), [120, 100, 90]);
}

#[test]
fn alpha_blends_in_display_values_like_the_preview() {
    let img = flat(4, 4, [100, 100, 100]);
    let out = apply_heal_patches(&img, &[patch(0, 0, 4, 4, [200, 200, 200], 128)]);
    let v = display(&out, 1, 1)[0];
    assert!((149..=151).contains(&v), "got {v}");
    // Alpha 0 leaves the 16-bit source bit-identical.
    let same = apply_heal_patches(&img, &[patch(0, 0, 4, 4, [0, 0, 0], 0)]);
    assert_eq!(same.pixels, img.pixels);
}

#[test]
fn patches_hanging_off_the_edge_are_clipped() {
    let img = flat(10, 10, [50, 60, 70]);
    let out = apply_heal_patches(&img, &[patch(8, 8, 6, 6, [255, 0, 0], 255)]);
    assert_eq!(display(&out, 9, 9), [255, 0, 0]);
    assert_eq!(out.pixels.len(), img.pixels.len());
}

#[test]
fn patches_round_trip_through_their_binary_form() {
    let patches = vec![patch(3, 4, 2, 2, [1, 2, 3], 255), patch(10, 0, 1, 3, [9, 8, 7], 40)];
    let blob = encode_heal_patches(&patches);
    assert_eq!(parse_heal_patches(&blob).unwrap(), patches);
    assert!(parse_heal_patches(&[]).unwrap().is_empty());
}

#[test]
fn malformed_patch_blobs_are_refused() {
    let mut blob = encode_heal_patches(&[patch(0, 0, 2, 2, [1, 1, 1], 255)]);
    blob.truncate(blob.len() - 1);
    assert!(parse_heal_patches(&blob).is_err(), "truncated pixels");
    assert!(parse_heal_patches(b"NOPE\x01\x00\x00\x00\x00\x00\x00\x00").is_err(), "bad magic");
    let huge = encode_heal_patches(&[HealPatch { x: 0, y: 0, w: 5000, h: 1, rgba: vec![0; 5000 * 4] }]);
    assert!(parse_heal_patches(&huge).is_err(), "patch too large");
}

#[test]
fn a_healed_body_is_the_image_then_the_patches() {
    let image = b"IMAGEBYTES".to_vec();
    let patches = encode_heal_patches(&[patch(0, 0, 1, 1, [5, 5, 5], 255)]);
    let mut body = (image.len() as u32).to_le_bytes().to_vec();
    body.extend_from_slice(&image);
    body.extend_from_slice(&patches);
    let (img, p) = split_healed_body(&body).unwrap();
    assert_eq!(img, image.as_slice());
    assert_eq!(p, patches.as_slice());
    assert!(split_healed_body(&[1, 0]).is_err());
    assert!(split_healed_body(&[200, 0, 0, 0, 1, 2]).is_err());
}

#[test]
fn healing_keeps_sixteen_bit_detail_outside_the_patches() {
    // A smooth 16-bit ramp: an 8-bit round trip would band it; patches must not touch it.
    let w = 256u32;
    let px: Vec<u16> = (0..w).flat_map(|x| [x as u16 * 200 + 17; 3]).collect();
    let img = LinearImage16::from_rgb16(w, 1, px, false).unwrap();
    let out = apply_heal_patches(&img, &[patch(100, 0, 3, 1, [128, 128, 128], 255)]);
    for x in (0..w).filter(|x| !(100..103).contains(x)) {
        let i = (x * 3) as usize;
        assert_eq!(out.pixels[i], img.pixels[i]);
    }
    // And the export path renders it.
    let tiff = export_tiff16(&out, &EditRecipe::default()).unwrap();
    assert!(tiff.len() > 100);
    assert_eq!(render_rgba8(&out, &EditRecipe::default()).len(), (w * 4) as usize);
}
