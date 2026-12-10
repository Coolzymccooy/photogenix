pub mod color;
pub mod colour_tools;
pub mod heal_patch;
pub mod image_buf;
pub mod layers;
pub mod local_ai;
pub mod recipe;
pub mod refine;
pub mod retouch;
pub mod watermark;

pub use color::{apply_recipe_linear_rgb, linear_to_srgb, srgb_to_linear, white_balance_gains};
pub use image_buf::{
    compute_histogram, decode_image_bytes, decode_image_bytes_for_preview, downscale_linear16,
    export_jpeg, export_jpeg_marked, export_tiff16, export_tiff16_marked, histogram_from_rgba, layer_mask_alpha,
    render_linear16, render_rgba8,
    render_rgba8_and_histogram, render_rgba8_with_dims, EngineError, LinearImage16,
};
pub use layers::{
    AdjustmentLayer, BrushStroke, LayerAdjustments, LayerMask, LinearGradient, RadialGradient, RangeMask, MAX_LAYERS,
    MAX_STROKES, MAX_STROKE_POINTS,
};
pub use local_ai::{LocalAiBackend, LocalAiCapability, LocalAiStatus, NoopLocalAiBackend};
pub use colour_tools::ColourTools;
pub use heal_patch::{apply_heal_patches, encode_heal_patches, parse_heal_patches, split_healed_body, HealPatch};
pub use watermark::{parse_watermark, split_export_body, Watermark};
pub use recipe::{
    EditRecipe, ExportFormat, FaceRetouch, HistogramData, ImageInfo, HSL_BANDS, MAX_CURVE_POINTS, MAX_BLEMISH_SPOTS, MAX_FACES,
    MAX_DUST_SPOTS,
    MAX_REGION_POINTS, RECIPE_SCHEMA_VERSION,
};

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn sample_linear_image() -> LinearImage16 {
        // 4x2 synthetic 16-bit linear patch covering shadows, 18% mid-grey, skin-like warm tone, and highlights.
        let linear_rgb: &[[f32; 3]] = &[
            [0.02, 0.02, 0.02],
            [0.18, 0.18, 0.18],
            [0.45, 0.25, 0.18],
            [0.85, 0.85, 0.85],
            [0.10, 0.30, 0.60],
            [0.60, 0.40, 0.20],
            [0.20, 0.50, 0.25],
            [0.00, 0.00, 0.00],
        ];
        let mut pixels = Vec::with_capacity(linear_rgb.len() * 3);
        for rgb in linear_rgb {
            for &c in rgb {
                pixels.push((c * 65535.0).round() as u16);
            }
        }
        LinearImage16::from_rgb16(4, 2, pixels, false).expect("valid image")
    }

    #[test]
    fn identity_recipe_preserves_linear_values_and_srgb_roundtrip() {
        let img = sample_linear_image();
        let recipe = EditRecipe::default();
        let rendered = render_linear16(&img, &recipe);
        assert_eq!(rendered.pixels, img.pixels);

        for v in 0..=255u8 {
            let lin = srgb_to_linear(f32::from(v) / 255.0);
            let back = (linear_to_srgb(lin) * 255.0).round() as u8;
            assert_eq!(back, v, "sRGB round-trip failed for {v}");
        }
    }

    #[test]
    fn exposure_plus_one_ev_doubles_linear_mid_grey() {
        let recipe = EditRecipe {
            exposure_ev: 1.0,
            ..EditRecipe::default()
        };
        let out = apply_recipe_linear_rgb([0.18, 0.18, 0.18], &recipe);
        for ch in out {
            assert!((ch - 0.36).abs() < 1e-4, "expected ~0.36, got {ch}");
        }
    }

    #[test]
    fn saturation_minus_100_produces_monochrome_luma() {
        let recipe = EditRecipe {
            saturation: -100.0,
            ..EditRecipe::default()
        };
        let out = apply_recipe_linear_rgb([0.5, 0.2, 0.1], &recipe);
        assert!((out[0] - out[1]).abs() < 1e-5);
        assert!((out[1] - out[2]).abs() < 1e-5);
        let expected_luma = 0.2126 * 0.5 + 0.7152 * 0.2 + 0.0722 * 0.1;
        assert!((out[0] - expected_luma).abs() < 1e-5);
    }

    #[test]
    fn white_balance_warmer_lifts_red_over_blue() {
        let warm = EditRecipe {
            temperature_k: 7000.0,
            ..EditRecipe::default()
        };
        let cool = EditRecipe {
            temperature_k: 3800.0,
            ..EditRecipe::default()
        };
        let w = apply_recipe_linear_rgb([0.2, 0.2, 0.2], &warm);
        let c = apply_recipe_linear_rgb([0.2, 0.2, 0.2], &cool);
        assert!(w[0] > w[2], "warm should boost R over B: {w:?}");
        assert!(c[2] > c[0], "cool should boost B over R: {c:?}");
    }

    #[test]
    fn contrast_preserves_mid_grey_pivot_and_expands_range() {
        let recipe = EditRecipe {
            contrast: 50.0,
            ..EditRecipe::default()
        };
        let mid = apply_recipe_linear_rgb([0.18, 0.18, 0.18], &recipe);
        assert!((mid[0] - 0.18).abs() < 1e-4);

        let dark = apply_recipe_linear_rgb([0.09, 0.09, 0.09], &recipe);
        let bright = apply_recipe_linear_rgb([0.36, 0.36, 0.36], &recipe);
        assert!(dark[0] < 0.09);
        assert!(bright[0] > 0.36);
    }

    #[test]
    fn histogram_counts_match_pixel_count() {
        let img = sample_linear_image();
        let hist = compute_histogram(&img, &EditRecipe::default());
        assert_eq!(hist.pixel_count, 8);
        assert_eq!(hist.r.iter().sum::<u32>(), 8);
        assert_eq!(hist.g.iter().sum::<u32>(), 8);
        assert_eq!(hist.b.iter().sum::<u32>(), 8);
        assert_eq!(hist.luma.iter().sum::<u32>(), 8);
        assert_eq!(hist.clipped_shadows, 1);
    }

    #[test]
    fn export_jpeg_and_tiff16_decode_cleanly() {
        let img = sample_linear_image();
        let recipe = EditRecipe {
            exposure_ev: 0.25,
            contrast: 10.0,
            temperature_k: 6000.0,
            tint: 4.0,
            saturation: 12.0,
            ..EditRecipe::default()
        };

        let jpg = export_jpeg(&img, &recipe, 92).expect("jpeg export");
        assert!(jpg.starts_with(&[0xff, 0xd8]), "valid JPEG SOI header");
        let decoded_jpg = decode_image_bytes(&jpg).expect("decode exported jpeg");
        assert_eq!((decoded_jpg.width, decoded_jpg.height), (4, 2));

        let tif = export_tiff16(&img, &recipe).expect("tiff16 export");
        let mut decoder =
            tiff::decoder::Decoder::new(Cursor::new(&tif)).expect("tiff decoder opens");
        assert_eq!(decoder.dimensions().expect("dims"), (4, 2));
        match decoder.read_image().expect("read tiff pixels") {
            tiff::decoder::DecodingResult::U16(samples) => {
                assert_eq!(samples.len(), 4 * 2 * 3);
            }
            other => panic!("expected 16-bit TIFF U16 pixels, got {other:?}"),
        }
    }

    #[test]
    fn luma16_decode_preserves_16bit_grayscale_precision() {
        // Two distinct 16-bit grayscale values that would collapse to the same 8-bit byte (128).
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut enc = tiff::encoder::TiffEncoder::new(&mut cursor).expect("tiff encoder");
            enc.write_image::<tiff::encoder::colortype::Gray16>(2, 1, &[32800u16, 32900u16])
                .expect("write gray16");
        }
        let decoded = decode_image_bytes(cursor.get_ref()).expect("decode gray16 tiff");
        assert_eq!((decoded.width, decoded.height), (2, 1));
        assert_eq!(decoded.pixels[0], decoded.pixels[1]);
        assert_eq!(decoded.pixels[1], decoded.pixels[2]);
        assert_ne!(
            decoded.pixels[0], decoded.pixels[3],
            "16-bit grayscale steps must remain distinct without 8-bit truncation"
        );
    }

    #[test]
    fn hdr_vibrance_dehaze_vignette_grain_and_geometry_behave_deterministically() {
        let img = sample_linear_image();

        // v1 JSON backwards compatibility (missing v2 fields default cleanly)
        let v1_json = r#"{"schema_version":1,"exposure_ev":0.5,"contrast":10,"temperature_k":6000,"tint":2,"saturation":5}"#;
        let parsed: EditRecipe = serde_json::from_str(v1_json).expect("v1 recipe deserializes");
        assert_eq!(parsed.exposure_ev, 0.5);
        assert_eq!(parsed.highlights, 0.0);
        assert_eq!(parsed.crop_w, 1.0);

        // Shadows lift dark patch while keeping highlights bounded
        let lift = EditRecipe { shadows: 80.0, ..EditRecipe::default() };
        let dark_lifted = apply_recipe_linear_rgb([0.04, 0.04, 0.04], &lift);
        assert!(dark_lifted[0] > 0.05);

        // Highlights pull bright patch down
        let pull = EditRecipe { highlights: -80.0, ..EditRecipe::default() };
        let bright_pulled = apply_recipe_linear_rgb([0.85, 0.85, 0.85], &pull);
        assert!(bright_pulled[0] < 0.75);

        // Rotate 90 degrees swaps 4x2 -> 2x4
        let rot = EditRecipe { rotate_90_steps: 1, ..EditRecipe::default() };
        let (rw, rh, rgba) = render_rgba8_with_dims(&img, &rot);
        assert_eq!((rw, rh), (2, 4));
        assert_eq!(rgba.len(), 2 * 4 * 4);

        // Crop 50% width reduces 4x2 -> 2x2
        let crop = EditRecipe { crop_x: 0.25, crop_w: 0.5, ..EditRecipe::default() };
        let (cw, ch, _) = render_rgba8_with_dims(&img, &crop);
        assert_eq!((cw, ch), (2, 2));

        // Vignette + grain + sharpen + denoise execute deterministically
        let full = EditRecipe {
            vibrance: 25.0,
            clarity: 20.0,
            dehaze: 15.0,
            vignette: -30.0,
            sharpen: 35.0,
            denoise: 15.0,
            grain: 20.0,
            ..EditRecipe::default()
        };
        let a = render_rgba8(&img, &full);
        let b = render_rgba8(&img, &full);
        assert_eq!(a, b);
    }

    #[test]
    fn tiny_images_with_extreme_crop_do_not_panic() {
        let extreme_crop = EditRecipe {
            crop_x: 0.95,
            crop_y: 0.95,
            crop_w: 0.05,
            crop_h: 0.05,
            ..EditRecipe::default()
        };
        let extreme_crop_warp = EditRecipe {
            rotation_deg: 12.5,
            keystone_v: -25.0,
            keystone_h: 25.0,
            flip_h: true,
            flip_v: true,
            ..extreme_crop.clone()
        };
        for &(w, h) in &[(1u32, 1u32), (4, 4), (10, 10)] {
            let img = LinearImage16 {
                width: w,
                height: h,
                is_raw: false,
                pixels: vec![32768u16; (w * h * 3) as usize],
            };
            let (ow, oh, rgba) = render_rgba8_with_dims(&img, &extreme_crop);
            assert!(ow >= 1 && ow <= w);
            assert!(oh >= 1 && oh <= h);
            assert_eq!(rgba.len(), (ow * oh * 4) as usize);

            let (ww, wh, wrgba) = render_rgba8_with_dims(&img, &extreme_crop_warp);
            assert!(ww >= 1 && ww <= w);
            assert!(wh >= 1 && wh <= h);
            assert_eq!(wrgba.len(), (ww * wh * 4) as usize);
        }
    }

    #[test]
    fn local_ai_noop_backend_exposes_extension_boundary() {
        let backend = NoopLocalAiBackend;
        let status = backend.status();
        assert_eq!(status.backend, "none");
        assert!(status.capabilities.is_empty());
    }

    #[test]
    fn downscale_linear16_bounds_large_frames_cleanly() {
        let big = LinearImage16 {
            width: 400,
            height: 600,
            is_raw: true,
            pixels: vec![24000u16; 400 * 600 * 3],
        };
        let scaled = downscale_linear16(&big, 150);
        assert_eq!((scaled.width, scaled.height), (100, 150));
        assert!(scaled.is_raw);
        assert_eq!(scaled.pixels.len(), 100 * 150 * 3);
        assert_eq!(scaled.pixels[0], 24000);
    }
}
