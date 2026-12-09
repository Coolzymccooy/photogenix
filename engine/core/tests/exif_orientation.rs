//! Issue #15: JPEGs carry an EXIF orientation that the browser applies. The engine must decode them upright too,
//! or face regions and blemish spots found on the upright photo land on the wrong pixels at export.
//! Fixtures (scripts/make-orientation-fixtures.cjs): every file shows the same upright 64x32 picture,
//! red top-left, green top-right, blue bottom-left, white bottom-right.

use photogenix_engine::{
    decode_image_bytes, decode_image_bytes_for_preview, export_jpeg, linear_to_srgb, EditRecipe, LinearImage16,
};
use std::path::PathBuf;

const UPRIGHT_W: u32 = 64;
const UPRIGHT_H: u32 = 32;
const CORNERS: [((u32, u32), [u8; 3]); 4] = [
    ((8, 8), [255, 0, 0]),
    ((56, 8), [0, 255, 0]),
    ((8, 24), [0, 0, 255]),
    ((56, 24), [255, 255, 255]),
];

fn fixture(tag: u8) -> Vec<u8> {
    fixture_file(&format!("orientation-{tag}.jpg"))
}

fn fixture_file(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures").join(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
}

fn display(img: &LinearImage16, x: u32, y: u32) -> [u8; 3] {
    let i = ((y * img.width + x) * 3) as usize;
    [0, 1, 2].map(|c| (linear_to_srgb(f32::from(img.pixels[i + c]) / 65535.0) * 255.0).round() as u8)
}

fn assert_upright(img: &LinearImage16, tag: u8) {
    assert_eq!((img.width, img.height), (UPRIGHT_W, UPRIGHT_H), "orientation {tag}: size");
    for ((x, y), want) in CORNERS {
        let got = display(img, x, y);
        let close = got.iter().zip(want).all(|(&g, w)| (i32::from(g) - i32::from(w)).abs() <= 12);
        assert!(close, "orientation {tag}: pixel ({x},{y}) is {got:?}, want {want:?}");
    }
}

#[test]
fn every_exif_orientation_decodes_upright() {
    for tag in 1..=8 {
        assert_upright(&decode_image_bytes(&fixture(tag)).expect("decode"), tag);
    }
}

#[test]
fn webp_and_tiff_orientation_tags_are_honoured_too() {
    assert_upright(&decode_image_bytes(&fixture_file("orientation-6.webp")).expect("decode webp"), 6);
    assert_upright(&decode_image_bytes(&fixture_file("orientation-6.tif")).expect("decode tiff"), 6);
}

#[test]
fn the_preview_decode_is_upright_and_reports_upright_dimensions() {
    for tag in [3, 6, 8] {
        let (img, w, h) = decode_image_bytes_for_preview(&fixture(tag), 1024).expect("decode");
        assert_eq!((w, h), (UPRIGHT_W, UPRIGHT_H), "orientation {tag}: original size");
        assert_upright(&img, tag);
    }
}

#[test]
fn a_plain_export_of_a_portrait_phone_jpeg_is_not_sideways() {
    let decoded = decode_image_bytes(&fixture(6)).expect("decode");
    let jpeg = export_jpeg(&decoded, &EditRecipe::default(), 95).expect("export");
    // The export carries no orientation tag, so its stored shape must already be upright.
    let back = decode_image_bytes(&jpeg).expect("decode export");
    assert_upright(&back, 6);
}
