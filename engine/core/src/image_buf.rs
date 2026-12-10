use crate::color::{
    apply_recipe_linear_rgb, linear_f32_to_srgb_u8, linear_f32_to_u16, srgb_to_linear,
    u8_srgb_to_linear_u16,
};
use crate::recipe::{EditRecipe, HistogramData, ImageInfo};
use crate::watermark::{apply_watermark, Watermark};
use image::codecs::jpeg::JpegEncoder;
use image::metadata::Orientation;
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;
use thiserror::Error;
use tiff::encoder::colortype::RGB16;
use tiff::encoder::TiffEncoder;

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("unsupported or corrupt image format: {0}")]
    DecodeError(String),
    #[error("RAW decoding requires the native LibRaw feature: {0}")]
    RawUnavailable(String),
    #[error("failed to encode output image: {0}")]
    EncodeError(String),
    #[error("invalid dimensions or buffer size: {0}")]
    InvalidBuffer(String),
}

/// 16-bit linear RGB working image (3 interleaved u16 channels per pixel).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinearImage16 {
    pub width: u32,
    pub height: u32,
    pub is_raw: bool,
    pub pixels: Vec<u16>,
}

impl LinearImage16 {
    pub fn from_rgb16(
        width: u32,
        height: u32,
        pixels: Vec<u16>,
        is_raw: bool,
    ) -> Result<Self, EngineError> {
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(3))
            .ok_or_else(|| EngineError::InvalidBuffer("dimension overflow".to_string()))?;
        if width == 0 || height == 0 || pixels.len() != expected {
            return Err(EngineError::InvalidBuffer(format!(
                "expected {expected} u16 samples for {width}x{height}, got {}",
                pixels.len()
            )));
        }
        Ok(Self {
            width,
            height,
            is_raw,
            pixels,
        })
    }

    pub fn info(&self) -> ImageInfo {
        ImageInfo {
            width: self.width,
            height: self.height,
            is_raw: self.is_raw,
            working_bit_depth: 16,
        }
    }
}

/// Decodes JPEG, PNG, WebP, BMP, GIF, TIFF (8/16-bit, RGB/grayscale), or camera RAW
/// (Canon CR3/CR2, Sony ARW, Nikon NEF, Fuji RAF, DNG, ORF, RW2, PEF, etc.) into 16-bit linear RGB.
pub fn decode_image_bytes(bytes: &[u8]) -> Result<LinearImage16, EngineError> {
    decode_image_bytes_internal(bytes, false)
}

/// Fast preview decode: uses LibRaw half-size demosaic for camera RAWs and downscales
/// oversized images (e.g. 30–100 MP) to `max_edge` in linear 16-bit light.
/// Full-resolution exports always use `decode_image_bytes` instead.
pub fn decode_image_bytes_for_preview(
    bytes: &[u8],
    max_edge: u32,
) -> Result<(LinearImage16, u32, u32), EngineError> {
    let decoded = decode_image_bytes_internal(bytes, true)?;
    let (orig_w, orig_h) = (decoded.width, decoded.height);
    let scaled = if max_edge > 0 && (orig_w > max_edge || orig_h > max_edge) {
        downscale_linear16(&decoded, max_edge)
    } else {
        decoded
    };
    Ok((scaled, orig_w, orig_h))
}

fn decode_image_bytes_internal(
    bytes: &[u8],
    half_size_raw: bool,
) -> Result<LinearImage16, EngineError> {
    if bytes.is_empty() {
        return Err(EngineError::DecodeError("empty input buffer".to_string()));
    }

    let guessed = image::guess_format(bytes).ok();

    // Standard non-RAW raster formats decode directly without touching LibRaw.
    // Note: TIFF is intentionally excluded here because CR2, NEF, ARW, DNG, ORF,
    // PEF, RW2, and 3FR share TIFF headers and MUST go through LibRaw first so we
    // don't accidentally decode a tiny embedded TIFF thumbnail.
    if matches!(
        guessed,
        Some(
            ImageFormat::Jpeg
                | ImageFormat::Png
                | ImageFormat::WebP
                | ImageFormat::Bmp
                | ImageFormat::Gif
        )
    ) {
        if let Ok(decoded) = decode_upright(bytes) {
            return dynamic_to_linear16(decoded);
        }
    }

    #[cfg(feature = "libraw")]
    {
        if let Ok(raw_img) = decode_raw_with_libraw(bytes, half_size_raw) {
            return Ok(raw_img);
        }
    }
    #[cfg(not(feature = "libraw"))]
    let _ = half_size_raw;

    if let Ok(decoded) = decode_upright(bytes) {
        return dynamic_to_linear16(decoded);
    }

    #[cfg(not(feature = "libraw"))]
    {
        Err(EngineError::RawUnavailable(
            "could not decode as JPEG/PNG/TIFF/WebP and libraw feature is disabled on this target"
                .to_string(),
        ))
    }

    #[cfg(feature = "libraw")]
    {
        Err(EngineError::DecodeError(
            "could not decode buffer as JPEG, PNG, TIFF, WebP, or LibRaw camera RAW".to_string(),
        ))
    }
}

/// Decodes a raster file and applies its EXIF orientation (JPEG, TIFF, WebP, PNG), so the engine sees the
/// photo the same way up as the browser does. A tag that is missing or unreadable means upright.
fn decode_upright(bytes: &[u8]) -> image::ImageResult<DynamicImage> {
    let mut decoder = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?.into_decoder()?;
    let orientation = read_orientation(&mut decoder);
    let mut img = DynamicImage::from_decoder(decoder)?;
    img.apply_orientation(orientation);
    Ok(img)
}

/// The EXIF block's own orientation first, accepting the `Exif\0\0` prefix some writers (libvips, ImageMagick)
/// leave on WebP EXIF chunks, which the decoders do not parse; then the decoder's answer (TIFF keeps it as a tag).
fn read_orientation(decoder: &mut impl ImageDecoder) -> Orientation {
    if let Ok(Some(exif)) = decoder.exif_metadata() {
        let tiff = exif.strip_prefix(b"Exif\0\0".as_slice()).unwrap_or(&exif);
        if let Some(orientation) = Orientation::from_exif_chunk(tiff) {
            return orientation;
        }
    }
    decoder.orientation().unwrap_or(Orientation::NoTransforms)
}

/// Bilinear downscaler in 16-bit linear light so large 30–100 MP captures stay fast for preview.
pub fn downscale_linear16(src: &LinearImage16, max_edge: u32) -> LinearImage16 {
    if max_edge == 0 || (src.width <= max_edge && src.height <= max_edge) {
        return src.clone();
    }
    let scale = (max_edge as f32 / src.width as f32).min(max_edge as f32 / src.height as f32);
    let dst_w = ((src.width as f32 * scale).round() as u32).max(1);
    let dst_h = ((src.height as f32 * scale).round() as u32).max(1);
    let mut pixels = Vec::with_capacity((dst_w as usize) * (dst_h as usize) * 3);

    let x_ratio = src.width as f32 / dst_w as f32;
    let y_ratio = src.height as f32 / dst_h as f32;

    for y in 0..dst_h {
        let fy = (y as f32 + 0.5) * y_ratio - 0.5;
        for x in 0..dst_w {
            let fx = (x as f32 + 0.5) * x_ratio - 0.5;
            let px = sample_bilinear(src, fx, fy);
            pixels.extend_from_slice(&px);
        }
    }

    LinearImage16 {
        width: dst_w,
        height: dst_h,
        is_raw: src.is_raw,
        pixels,
    }
}

fn dynamic_to_linear16(img: DynamicImage) -> Result<LinearImage16, EngineError> {
    let (width, height) = img.dimensions();
    let count = (width as usize) * (height as usize);
    let mut pixels = Vec::with_capacity(count * 3);

    match img {
        DynamicImage::ImageRgb16(buf) => {
            for p in buf.pixels() {
                for &ch in &p.0 {
                    let lin = srgb_to_linear(f32::from(ch) / 65535.0);
                    pixels.push(linear_f32_to_u16(lin));
                }
            }
        }
        DynamicImage::ImageRgba16(buf) => {
            for p in buf.pixels() {
                for &ch in &p.0[0..3] {
                    let lin = srgb_to_linear(f32::from(ch) / 65535.0);
                    pixels.push(linear_f32_to_u16(lin));
                }
            }
        }
        DynamicImage::ImageLuma16(buf) => {
            for p in buf.pixels() {
                let lin = linear_f32_to_u16(srgb_to_linear(f32::from(p.0[0]) / 65535.0));
                pixels.push(lin);
                pixels.push(lin);
                pixels.push(lin);
            }
        }
        DynamicImage::ImageLumaA16(buf) => {
            for p in buf.pixels() {
                let lin = linear_f32_to_u16(srgb_to_linear(f32::from(p.0[0]) / 65535.0));
                pixels.push(lin);
                pixels.push(lin);
                pixels.push(lin);
            }
        }
        other => {
            let rgb8 = other.to_rgb8();
            for p in rgb8.pixels() {
                pixels.push(u8_srgb_to_linear_u16(p.0[0]));
                pixels.push(u8_srgb_to_linear_u16(p.0[1]));
                pixels.push(u8_srgb_to_linear_u16(p.0[2]));
            }
        }
    }

    LinearImage16::from_rgb16(width, height, pixels, false)
}

#[cfg(feature = "libraw")]
fn decode_raw_with_libraw(bytes: &[u8], half_size: bool) -> Result<LinearImage16, EngineError> {
    let mut raw = rsraw::RawImage::open(bytes)
        .map_err(|e| EngineError::DecodeError(format!("libraw open failed: {e:?}")))?;
    raw.set_use_camera_wb(true);
    raw.set_half_size(half_size);
    {
        let params = &mut raw.as_mut().params;
        // True 16-bit linear RGB in sRGB primaries with smooth highlight recovery
        // and automatic camera EXIF orientation (portrait/landscape).
        params.output_color = 1;
        params.gamm = [1.0, 1.0, 0.0, 0.0, 0.0, 0.0];
        params.highlight = 2;
        params.user_flip = -1;
    }
    raw.unpack()
        .map_err(|e| EngineError::DecodeError(format!("libraw unpack failed: {e:?}")))?;
    let processed = raw
        .process::<{ rsraw::BIT_DEPTH_16 }>()
        .map_err(|e| EngineError::DecodeError(format!("libraw process failed: {e:?}")))?;

    let width = processed.width();
    let height = processed.height();
    let colors = processed.colors();
    let data: &[u16] = &processed;

    if colors != 3 {
        return Err(EngineError::DecodeError(format!(
            "unsupported LibRaw channel count: {colors}"
        )));
    }

    LinearImage16::from_rgb16(width, height, data.to_vec(), true)
}

/// Bilinear sample from `LinearImage16` at fractional pixel coordinates.
#[inline]
fn sample_bilinear(img: &LinearImage16, fx: f32, fy: f32) -> [u16; 3] {
    let w = img.width as i32;
    let h = img.height as i32;
    let x0 = (libm::floorf(fx) as i32).clamp(0, w - 1);
    let y0 = (libm::floorf(fy) as i32).clamp(0, h - 1);
    let x1 = (x0 + 1).clamp(0, w - 1);
    let y1 = (y0 + 1).clamp(0, h - 1);
    let tx = (fx - x0 as f32).clamp(0.0, 1.0);
    let ty = (fy - y0 as f32).clamp(0.0, 1.0);

    let px = |x: i32, y: i32| -> [f32; 3] {
        let idx = ((y as usize) * (img.width as usize) + (x as usize)) * 3;
        [
            f32::from(img.pixels[idx]),
            f32::from(img.pixels[idx + 1]),
            f32::from(img.pixels[idx + 2]),
        ]
    };
    let c00 = px(x0, y0);
    let c10 = px(x1, y0);
    let c01 = px(x0, y1);
    let c11 = px(x1, y1);

    let mut out = [0u16; 3];
    for ch in 0..3 {
        let top = c00[ch] + (c10[ch] - c00[ch]) * tx;
        let bot = c01[ch] + (c11[ch] - c01[ch]) * tx;
        out[ch] = (top + (bot - top) * ty).round().clamp(0.0, 65535.0) as u16;
    }
    out
}

/// Applies Flip -> 90° rotation -> Straighten + Keystone -> Normalized Crop.
fn apply_geometry(src: &LinearImage16, rcp: &EditRecipe) -> LinearImage16 {
    if !rcp.has_geometry_ops() {
        return src.clone();
    }

    // Step A: discrete 90-degree rotation + flips (exact lossless pixel permutation)
    let steps = rcp.rotate_90_steps.rem_euclid(4);
    let (rw, rh) = if steps % 2 == 1 {
        (src.height, src.width)
    } else {
        (src.width, src.height)
    };
    let mut oriented = vec![0u16; (rw as usize) * (rh as usize) * 3];
    for y in 0..src.height {
        for x in 0..src.width {
            let sx = if rcp.flip_h { src.width - 1 - x } else { x };
            let sy = if rcp.flip_v { src.height - 1 - y } else { y };
            let (dx, dy) = match steps {
                1 => (src.height - 1 - sy, sx),
                2 => (src.width - 1 - sx, src.height - 1 - sy),
                3 => (sy, src.width - 1 - sx),
                _ => (sx, sy),
            };
            let s_idx = ((y as usize) * (src.width as usize) + (x as usize)) * 3;
            let d_idx = ((dy as usize) * (rw as usize) + (dx as usize)) * 3;
            oriented[d_idx..d_idx + 3].copy_from_slice(&src.pixels[s_idx..s_idx + 3]);
        }
    }
    let oriented_img = LinearImage16 {
        width: rw,
        height: rh,
        is_raw: src.is_raw,
        pixels: oriented,
    };

    // Step B: crop box + optional fine straighten / keystone warp
    if rw == 0 || rh == 0 {
        return oriented_img;
    }
    let crop_x0 = ((rcp.crop_x * rw as f32).round() as u32).min(rw - 1);
    let crop_y0 = ((rcp.crop_y * rh as f32).round() as u32).min(rh - 1);
    let out_w = ((rcp.crop_w * rw as f32).round() as u32).clamp(1, rw - crop_x0);
    let out_h = ((rcp.crop_h * rh as f32).round() as u32).clamp(1, rh - crop_y0);

    let has_warp = rcp.rotation_deg.abs() > 1e-4
        || rcp.keystone_v.abs() > 1e-4
        || rcp.keystone_h.abs() > 1e-4;

    if !has_warp {
        let mut cropped = Vec::with_capacity((out_w as usize) * (out_h as usize) * 3);
        for y in 0..out_h {
            let sy = (crop_y0 + y).min(rh - 1);
            let row_start = ((sy as usize) * (rw as usize) + (crop_x0 as usize)) * 3;
            cropped.extend_from_slice(&oriented_img.pixels[row_start..row_start + (out_w as usize) * 3]);
        }
        return LinearImage16 {
            width: out_w,
            height: out_h,
            is_raw: src.is_raw,
            pixels: cropped,
        };
    }

    let rad = -rcp.rotation_deg * core::f32::consts::PI / 180.0;
    let cos_a = libm::cosf(rad);
    let sin_a = libm::sinf(rad);
    let kv = rcp.keystone_v / 100.0 * 0.45;
    let kh = rcp.keystone_h / 100.0 * 0.45;
    let cx = (rw as f32 - 1.0) * 0.5;
    let cy = (rh as f32 - 1.0) * 0.5;
    let half_w = (rw as f32 * 0.5).max(1.0);
    let half_h = (rh as f32 * 0.5).max(1.0);

    let mut out = Vec::with_capacity((out_w as usize) * (out_h as usize) * 3);
    for y in 0..out_h {
        let ny = ((crop_y0 + y) as f32 - cy) / half_h;
        for x in 0..out_w {
            let nx = ((crop_x0 + x) as f32 - cx) / half_w;
            // Inverse perspective keystone + rotation
            let denom = (1.0 + kv * ny + kh * nx).max(0.25);
            let px_n = nx / denom;
            let py_n = ny / denom;
            let rx = px_n * half_w;
            let ry = py_n * half_h;
            let sx = rx * cos_a - ry * sin_a + cx;
            let sy = rx * sin_a + ry * cos_a + cy;
            let s = sample_bilinear(&oriented_img, sx, sy);
            out.extend_from_slice(&s);
        }
    }

    LinearImage16 {
        width: out_w,
        height: out_h,
        is_raw: src.is_raw,
        pixels: out,
    }
}

/// Deterministic spatial hash in [-1.0, 1.0] for bit-exact film grain across native and WASM.
#[inline]
fn deterministic_grain(x: u32, y: u32) -> f32 {
    let mut h = x.wrapping_mul(374_761_393).wrapping_add(y.wrapping_mul(668_265_263));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    h ^= h >> 16;
    ((h & 0xffff) as f32 / 32767.5) - 1.0
}

/// Applies spatial detail passes (Denoise, Clarity, Sharpening) on linear f32 RGB buffer.
fn apply_spatial_detail(buf: &mut [[f32; 3]], width: usize, height: usize, rcp: &EditRecipe) {
    let needs_spatial = rcp.denoise > 1e-4 || rcp.clarity.abs() > 1e-4 || rcp.sharpen > 1e-4;
    if !needs_spatial || width < 3 || height < 3 {
        return;
    }

    let snapshot = buf.to_vec();
    let denoise_w = (rcp.denoise / 100.0) * 0.55;
    let clarity_w = (rcp.clarity / 100.0) * 0.45;
    let sharp_w = (rcp.sharpen / 100.0) * 0.75;

    for y in 0..height {
        let y0 = y.saturating_sub(1);
        let y2 = (y + 1).min(height - 1);
        for x in 0..width {
            let x0 = x.saturating_sub(1);
            let x2 = (x + 1).min(width - 1);
            let c = snapshot[y * width + x];

            let mut avg = [0.0f32; 3];
            for ny in [y0, y, y2] {
                for nx in [x0, x, x2] {
                    let p = snapshot[ny * width + nx];
                    avg[0] += p[0];
                    avg[1] += p[1];
                    avg[2] += p[2];
                }
            }
            avg[0] /= 9.0;
            avg[1] /= 9.0;
            avg[2] /= 9.0;

            let mut cur = c;
            if denoise_w > 1e-4 {
                for ch in 0..3 {
                    cur[ch] = cur[ch] + (avg[ch] - cur[ch]) * denoise_w;
                }
            }
            let detail_gain = clarity_w + sharp_w;
            if detail_gain.abs() > 1e-4 {
                for ch in 0..3 {
                    cur[ch] = (cur[ch] + (cur[ch] - avg[ch]) * detail_gain).clamp(0.0, 1.0);
                }
            }
            buf[y * width + x] = cur;
        }
    }
}

/// The photo a recipe's colour stages start from: base curve, face retouch, then crop and rotation.
fn prepare_picture(src: &LinearImage16, rcp: &EditRecipe) -> LinearImage16 {
    let base = (src.is_raw && rcp.base_curve == crate::recipe::BaseCurve::Auto)
        .then(|| crate::color::apply_raw_base_curve(src));
    let src = base.as_ref().unwrap_or(src);
    // Lens fringes and moiré go first, while their sizes still relate to the whole frame.
    let refined = crate::refine::apply(src, rcp);
    let src = refined.as_ref().unwrap_or(src);
    // Faces are retouched on the source, before crop and rotation, because their regions are in source coordinates.
    let retouched = crate::retouch::apply_faces(src, &rcp.faces);
    apply_geometry(retouched.as_ref().unwrap_or(src), rcp)
}

/// Mask of one adjustment layer over the rendered picture: width, height and one byte per pixel (0-255).
/// `None` when the recipe has no such layer. Opacity and visibility are left out: this is what the mask covers.
pub fn layer_mask_alpha(src: &LinearImage16, recipe: &EditRecipe, layer: usize) -> Option<(u32, u32, Vec<u8>)> {
    let rcp = recipe.sanitized();
    let mask = &rcp.layers.get(layer)?.mask;
    let picture = prepare_picture(src, &rcp);
    let canvas = crate::layers::Canvas { src_w: src.width, src_h: src.height, picture: &picture, recipe: &rcp };
    let alpha = match canvas.weights(mask) {
        Some(weights) => weights.iter().map(|m| (m * 255.0).round() as u8).collect(),
        None => vec![0; picture.pixels.len() / 3],
    };
    Some((picture.width, picture.height, alpha))
}

/// Core float linear renderer shared by `render_linear16`, `render_rgba8`, and exports.
fn render_linear_f32(src: &LinearImage16, recipe: &EditRecipe) -> (u32, u32, Vec<[f32; 3]>) {
    let rcp = recipe.sanitized();
    let geom = prepare_picture(src, &rcp);
    let w = geom.width as usize;
    let h = geom.height as usize;

    let tools = crate::colour_tools::ColourTools::prepare(&rcp);
    let mut linear = Vec::with_capacity(w * h);
    for chunk in geom.pixels.as_chunks::<3>().0 {
        let rgb = [
            f32::from(chunk[0]) / 65535.0,
            f32::from(chunk[1]) / 65535.0,
            f32::from(chunk[2]) / 65535.0,
        ];
        let base = apply_recipe_linear_rgb(rgb, &rcp);
        linear.push(match &tools {
            Some(t) => t.apply(base),
            None => base,
        });
    }

    crate::layers::Canvas { src_w: src.width, src_h: src.height, picture: &geom, recipe: &rcp }.apply(&mut linear);

    apply_spatial_detail(&mut linear, w, h, &rcp);

    // Post-crop elliptical vignette + deterministic film grain
    let has_vig = rcp.vignette.abs() > 1e-4;
    let has_grain = rcp.grain > 1e-4;
    if has_vig || has_grain {
        let vig_strength = rcp.vignette / 100.0;
        let grain_amp = (rcp.grain / 100.0) * 0.055;
        let inv_w = 1.0 / (w as f32).max(1.0);
        let inv_h = 1.0 / (h as f32).max(1.0);

        for y in 0..h {
            let ny = (y as f32 + 0.5) * inv_h * 2.0 - 1.0;
            for x in 0..w {
                let nx = (x as f32 + 0.5) * inv_w * 2.0 - 1.0;
                let idx = y * w + x;
                let mut p = linear[idx];

                if has_vig {
                    let r2 = (nx * nx + ny * ny).min(2.0);
                    let falloff = (r2 * 0.5).clamp(0.0, 1.0);
                    let factor = (1.0 + vig_strength * falloff * falloff).clamp(0.15, 1.85);
                    p[0] *= factor;
                    p[1] *= factor;
                    p[2] *= factor;
                }

                if has_grain {
                    let n = deterministic_grain(x as u32, y as u32) * grain_amp;
                    p[0] += n;
                    p[1] += n;
                    p[2] += n;
                }

                linear[idx] = [p[0].clamp(0.0, 1.0), p[1].clamp(0.0, 1.0), p[2].clamp(0.0, 1.0)];
            }
        }
    }

    (geom.width, geom.height, linear)
}

/// Renders a 16-bit linear image through `EditRecipe` into a new 16-bit linear image.
pub fn render_linear16(src: &LinearImage16, recipe: &EditRecipe) -> LinearImage16 {
    let (width, height, linear) = render_linear_f32(src, recipe);
    let mut out = Vec::with_capacity(linear.len() * 3);
    for px in linear {
        out.push(linear_f32_to_u16(px[0]));
        out.push(linear_f32_to_u16(px[1]));
        out.push(linear_f32_to_u16(px[2]));
    }
    LinearImage16 {
        width,
        height,
        is_raw: src.is_raw,
        pixels: out,
    }
}

/// Renders a 16-bit linear image through `EditRecipe` into binary sRGB RGBA8 bytes (`w * h * 4`).
pub fn render_rgba8(src: &LinearImage16, recipe: &EditRecipe) -> Vec<u8> {
    let (_w, _h, linear) = render_linear_f32(src, recipe);
    let mut rgba = Vec::with_capacity(linear.len() * 4);
    for px in linear {
        rgba.push(linear_f32_to_srgb_u8(px[0]));
        rgba.push(linear_f32_to_srgb_u8(px[1]));
        rgba.push(linear_f32_to_srgb_u8(px[2]));
        rgba.push(255);
    }
    rgba
}

/// Renders RGBA8 alongside output dimensions (needed when crop/rotate changes dimensions).
pub fn render_rgba8_with_dims(src: &LinearImage16, recipe: &EditRecipe) -> (u32, u32, Vec<u8>) {
    let (w, h, linear) = render_linear_f32(src, recipe);
    let mut rgba = Vec::with_capacity(linear.len() * 4);
    for px in linear {
        rgba.push(linear_f32_to_srgb_u8(px[0]));
        rgba.push(linear_f32_to_srgb_u8(px[1]));
        rgba.push(linear_f32_to_srgb_u8(px[2]));
        rgba.push(255);
    }
    (w, h, rgba)
}

/// Computes a 256-bin RGB + Rec.709 luminance histogram from already-rendered sRGB RGBA8 pixels.
pub fn histogram_from_rgba(w: u32, h: u32, rgba: &[u8]) -> HistogramData {
    let mut r = vec![0u32; 256];
    let mut g = vec![0u32; 256];
    let mut b = vec![0u32; 256];
    let mut luma = vec![0u32; 256];
    let mut clipped_shadows = 0u32;
    let mut clipped_highlights = 0u32;

    for px in rgba.as_chunks::<4>().0 {
        let rv = px[0] as usize;
        let gv = px[1] as usize;
        let bv = px[2] as usize;
        let lv = (0.2126 * f32::from(px[0]) + 0.7152 * f32::from(px[1]) + 0.0722 * f32::from(px[2]))
            .round()
            .clamp(0.0, 255.0) as usize;
        r[rv] += 1;
        g[gv] += 1;
        b[bv] += 1;
        luma[lv] += 1;
        if rv == 0 && gv == 0 && bv == 0 {
            clipped_shadows += 1;
        }
        if rv == 255 || gv == 255 || bv == 255 {
            clipped_highlights += 1;
        }
    }

    HistogramData {
        r,
        g,
        b,
        luma,
        pixel_count: w * h,
        clipped_shadows,
        clipped_highlights,
    }
}

/// Single-pass render returning output dims, sRGB RGBA8 pixels, and the matching 256-bin histogram.
pub fn render_rgba8_and_histogram(
    src: &LinearImage16,
    recipe: &EditRecipe,
) -> (u32, u32, Vec<u8>, HistogramData) {
    let (w, h, rgba) = render_rgba8_with_dims(src, recipe);
    let hist = histogram_from_rgba(w, h, &rgba);
    (w, h, rgba, hist)
}

/// Computes a 256-bin RGB + Rec.709 luminance histogram directly from the crate's rendered output.
pub fn compute_histogram(src: &LinearImage16, recipe: &EditRecipe) -> HistogramData {
    render_rgba8_and_histogram(src, recipe).3
}

/// Full-resolution sRGB JPEG export from the crate.
pub fn export_jpeg(
    src: &LinearImage16,
    recipe: &EditRecipe,
    quality: u8,
) -> Result<Vec<u8>, EngineError> {
    export_jpeg_marked(src, recipe, quality, None)
}

/// The finished photo in linear light, with the watermark blended in when there is one.
fn render_for_export(src: &LinearImage16, recipe: &EditRecipe, mark: Option<&Watermark>) -> (u32, u32, Vec<[f32; 3]>) {
    let (w, h, mut linear) = render_linear_f32(src, recipe);
    if let Some(m) = mark {
        apply_watermark(&mut linear, w, h, m);
    }
    (w, h, linear)
}

/// `export_jpeg` with an optional watermark.
pub fn export_jpeg_marked(
    src: &LinearImage16,
    recipe: &EditRecipe,
    quality: u8,
    mark: Option<&Watermark>,
) -> Result<Vec<u8>, EngineError> {
    let (w, h, linear) = render_for_export(src, recipe, mark);
    let rgb: Vec<u8> = linear.into_iter().flatten().map(linear_f32_to_srgb_u8).collect();
    let mut out = Vec::new();
    let q = quality.clamp(1, 100);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, q);
    encoder
        .encode(&rgb, w, h, image::ExtendedColorType::Rgb8)
        .map_err(|e| EngineError::EncodeError(e.to_string()))?;
    Ok(out)
}

/// Full-resolution 16-bit sRGB TIFF export from the crate.
pub fn export_tiff16(src: &LinearImage16, recipe: &EditRecipe) -> Result<Vec<u8>, EngineError> {
    export_tiff16_marked(src, recipe, None)
}

/// `export_tiff16` with an optional watermark.
pub fn export_tiff16_marked(
    src: &LinearImage16,
    recipe: &EditRecipe,
    mark: Option<&Watermark>,
) -> Result<Vec<u8>, EngineError> {
    let (w, h, linear) = render_for_export(src, recipe, mark);
    let mut srgb16 = Vec::with_capacity(linear.len() * 3);
    for px in linear {
        for c in px {
            let encoded = crate::color::linear_to_srgb(c);
            srgb16.push((encoded * 65535.0).round().clamp(0.0, 65535.0) as u16);
        }
    }

    let mut cursor = Cursor::new(Vec::new());
    let mut encoder =
        TiffEncoder::new(&mut cursor).map_err(|e| EngineError::EncodeError(e.to_string()))?;
    encoder
        .write_image::<RGB16>(w, h, &srgb16)
        .map_err(|e| EngineError::EncodeError(e.to_string()))?;
    Ok(cursor.into_inner())
}
