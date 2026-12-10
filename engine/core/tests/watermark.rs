//! Export watermark: placement and blending at different export sizes (JPEG and 16-bit TIFF).
use photogenix_engine::watermark::{join_export_body, parse_watermark, place, split_export_body, Watermark};
use photogenix_engine::{
    decode_image_bytes, export_jpeg, export_jpeg_marked, export_tiff16, export_tiff16_marked, EditRecipe, LinearImage16,
};
use std::io::Cursor;

fn solid(w: u32, h: u32, v: u16) -> LinearImage16 {
    LinearImage16 { width: w, height: h, is_raw: false, pixels: vec![v; (w * h * 3) as usize] }
}

fn mark(w: u32, h: u32, rgba: [u8; 4]) -> Watermark {
    Watermark { w, h, rgba: rgba.repeat((w * h) as usize), anchor: 8, size: 0.2, margin: 0.05, opacity: 1.0 }
}

fn tiff_pixels(bytes: &[u8]) -> Vec<u16> {
    let mut d = tiff::decoder::Decoder::new(Cursor::new(bytes)).unwrap();
    match d.read_image().unwrap() {
        tiff::decoder::DecodingResult::U16(v) => v,
        other => panic!("expected u16, got {other:?}"),
    }
}

fn px(v: &[u16], w: u32, x: u32, y: u32) -> [u16; 3] {
    let i = ((y * w + x) * 3) as usize;
    [v[i], v[i + 1], v[i + 2]]
}

#[test]
fn size_is_a_share_of_the_long_edge_at_every_export_size() {
    for (w, h) in [(1000, 600), (600, 1000), (4000, 2400)] {
        let long = w.max(h);
        let r = place(w, h, &mark(400, 100, [255; 4]));
        assert_eq!(r.w, long / 5, "{w}x{h}");
        assert_eq!(r.h, long / 20, "{w}x{h}");
        assert_eq!(r.x + r.w + long / 20, w);
        assert_eq!(r.y + r.h + long / 20, h);
    }
}

#[test]
fn a_tall_mark_is_measured_on_its_own_long_edge() {
    let r = place(1000, 600, &mark(100, 400, [255; 4]));
    assert_eq!((r.w, r.h), (50, 200));
}

#[test]
fn the_nine_anchors_land_on_the_grid() {
    let xs = [50, 400, 750];
    let ys = [50, 275, 500];
    for anchor in 0..9u32 {
        let r = place(1000, 600, &Watermark { anchor, ..mark(400, 100, [255; 4]) });
        assert_eq!((r.x, r.y), (xs[(anchor % 3) as usize], ys[(anchor / 3) as usize]), "anchor {anchor}");
    }
}

#[test]
fn a_mark_never_leaves_the_photo_whatever_the_settings() {
    for (w, h) in [(1, 1), (3, 2), (50, 1000), (1000, 50), (1000, 600)] {
        for (mw, mh) in [(1, 1), (2000, 10), (10, 2000), (500, 500)] {
            for (size, margin) in [(1.0, 0.5), (0.01, 0.0), (1.0, 0.0)] {
                for anchor in 0..9 {
                    let m = Watermark { anchor, size, margin, ..mark(mw, mh, [255; 4]) };
                    let r = place(w, h, &m);
                    assert!(r.w >= 1 && r.h >= 1 && r.x + r.w <= w && r.y + r.h <= h, "{w}x{h} {r:?}");
                }
            }
        }
    }
}

#[test]
fn an_opaque_mark_replaces_its_pixels_and_leaves_the_rest_untouched() {
    for (w, h) in [(200, 120), (1000, 600)] {
        let img = solid(w, h, 12_345);
        let recipe = EditRecipe::default();
        let m = mark(40, 40, [255, 0, 0, 255]);
        let r = place(w, h, &m);
        let plain = tiff_pixels(&export_tiff16(&img, &recipe).unwrap());
        let out = tiff_pixels(&export_tiff16_marked(&img, &recipe, Some(&m)).unwrap());
        assert_eq!(px(&out, w, r.x, r.y), [65535, 0, 0]);
        assert_eq!(px(&out, w, r.x + r.w - 1, r.y + r.h - 1), [65535, 0, 0]);
        for (x, y) in [(0, 0), (r.x - 1, r.y), (r.x, r.y - 1), (r.x + r.w, r.y), (r.x, r.y + r.h)] {
            assert_eq!(px(&out, w, x, y), px(&plain, w, x, y), "{x},{y}");
        }
    }
}

#[test]
fn opacity_and_alpha_blend_in_display_values() {
    let img = solid(200, 120, 0);
    let recipe = EditRecipe::default();
    for (alpha, opacity, want) in [(255u8, 0.5f32, 0.5f32), (128, 1.0, 128.0 / 255.0), (128, 0.5, 64.0 / 255.0)] {
        let m = Watermark { opacity, ..mark(40, 40, [255, 255, 255, alpha]) };
        let r = place(200, 120, &m);
        let out = tiff_pixels(&export_tiff16_marked(&img, &recipe, Some(&m)).unwrap());
        let got = f32::from(px(&out, 200, r.x + 5, r.y + 5)[0]) / 65535.0;
        assert!((got - want).abs() < 2e-3, "alpha {alpha} opacity {opacity}: {got} vs {want}");
    }
}

#[test]
fn transparent_pixels_do_not_bleed_their_colour_into_the_edges() {
    // Left half opaque white, right half transparent black: shrinking must not darken the white edge.
    let mut m = mark(40, 40, [255; 4]);
    for y in 0..40usize {
        for x in 20..40usize {
            m.rgba[(y * 40 + x) * 4..(y * 40 + x) * 4 + 4].copy_from_slice(&[0, 0, 0, 0]);
        }
    }
    let m = Watermark { size: 0.07, ..m };
    let img = solid(100, 100, 65_535);
    let out = tiff_pixels(&export_tiff16_marked(&img, &EditRecipe::default(), Some(&m)).unwrap());
    assert!(out.iter().all(|v| *v >= 65_500), "white on white stays white");
}

#[test]
fn zero_opacity_and_no_mark_leave_the_export_byte_identical() {
    let img = solid(200, 120, 20_000);
    let recipe = EditRecipe { exposure_ev: 0.4, ..EditRecipe::default() };
    let clear = Watermark { opacity: 0.0, ..mark(40, 40, [255; 4]) };
    for m in [None, Some(&clear)] {
        assert_eq!(export_jpeg_marked(&img, &recipe, 90, m).unwrap(), export_jpeg(&img, &recipe, 90).unwrap());
        assert_eq!(export_tiff16_marked(&img, &recipe, m).unwrap(), export_tiff16(&img, &recipe).unwrap());
    }
}

#[test]
fn jpeg_carries_the_mark_after_crop_and_rotation() {
    let img = solid(400, 200, 0);
    let recipe = EditRecipe { rotate_90_steps: 1, crop_h: 0.5, ..EditRecipe::default() };
    let m = mark(40, 40, [255; 4]);
    let jpg = decode_image_bytes(&export_jpeg_marked(&img, &recipe, 95, Some(&m)).unwrap()).unwrap();
    assert_eq!((jpg.width, jpg.height), (200, 200));
    let r = place(200, 200, &m);
    let inside = px(&jpg.pixels, 200, r.x + r.w / 2, r.y + r.h / 2);
    assert!(inside[0] > 60_000, "{inside:?}");
    assert!(px(&jpg.pixels, 200, 10, 10)[0] < 500);
}

#[test]
fn an_enlarged_mark_stays_smooth_and_inside_its_box() {
    let img = solid(1000, 1000, 0);
    let mut m = mark(2, 1, [255; 4]);
    m.rgba[..4].copy_from_slice(&[0, 0, 0, 255]);
    let m = Watermark { size: 0.5, anchor: 4, ..m };
    let r = place(1000, 1000, &m);
    let out = tiff_pixels(&export_tiff16_marked(&img, &EditRecipe::default(), Some(&m)).unwrap());
    let y = r.y + r.h / 2;
    let row: Vec<u16> = (r.x..r.x + r.w).map(|x| px(&out, 1000, x, y)[0]).collect();
    assert!(row.windows(2).all(|p| p[1] >= p[0]), "left to right only brightens");
    assert!(row.windows(2).all(|p| p[1] - p[0] < 1500), "no hard step");
}

#[test]
fn blob_round_trips_and_bad_blobs_are_refused() {
    let m = Watermark { anchor: 2, size: 0.3, margin: 0.04, opacity: 0.6, ..mark(3, 2, [1, 2, 3, 4]) };
    let blob = m.encode();
    assert_eq!(parse_watermark(&blob).unwrap(), Some(m));
    assert_eq!(parse_watermark(&[]).unwrap(), None);
    assert!(parse_watermark(b"nope").is_err());
    assert!(parse_watermark(&blob[..blob.len() - 1]).is_err(), "truncated");
    assert!(parse_watermark(&[blob.clone(), vec![0]].concat()).is_err(), "trailing");
    let edit = |at: usize, v: [u8; 4]| {
        let mut b = blob.clone();
        b[at..at + 4].copy_from_slice(&v);
        b
    };
    assert!(parse_watermark(&edit(8, 9u32.to_le_bytes())).is_err(), "anchor past the grid");
    assert!(parse_watermark(&edit(12, f32::NAN.to_le_bytes())).is_err(), "not a number");
    assert!(parse_watermark(&edit(24, u32::MAX.to_le_bytes())).is_err(), "huge");
    assert!(parse_watermark(&edit(24, 0u32.to_le_bytes())).is_err(), "empty");
}

#[test]
fn export_body_splits_into_its_three_parts() {
    let body = join_export_body(b"image", b"patches", b"mark");
    assert_eq!(split_export_body(&body).unwrap(), (&b"image"[..], &b"patches"[..], &b"mark"[..]));
    let body = join_export_body(b"image", b"", b"");
    assert_eq!(split_export_body(&body).unwrap(), (&b"image"[..], &b""[..], &b""[..]));
    assert!(split_export_body(&[1, 0]).is_err());
    assert!(split_export_body(&u32::MAX.to_le_bytes()).is_err());
}
