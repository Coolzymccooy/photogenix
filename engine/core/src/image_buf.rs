use crate::color::{
    apply_recipe_linear_rgb, linear_f32_to_srgb_u8, linear_f32_to_u16, srgb_to_linear,
    u8_srgb_to_linear_u16,
};
use crate::recipe::{EditRecipe, HistogramData, ImageInfo};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, GenericImageView, ImageFormat};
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

/// Decodes JPEG, PNG, or TIFF (8-bit or 16-bit) bytes into a 16-bit linear RGB working image.
/// On native builds with `--features libraw`, falls back to LibRaw for camera RAW formats.
pub fn decode_image_bytes(bytes: &[u8]) -> Result<LinearImage16, EngineError> {
    if bytes.is_empty() {
        return Err(EngineError::DecodeError("empty input buffer".to_string()));
    }

    // Attempt standard raster decode first when magic bytes identify JPEG/PNG/TIFF.
    let guessed = image::guess_format(bytes).ok();
    if matches!(
        guessed,
        Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::Tiff)
    ) {
        if let Ok(decoded) = image::load_from_memory(bytes) {
            return dynamic_to_linear16(decoded);
        }
    }

    // Try LibRaw for camera RAW (CR2/CR3/NEF/ARW/DNG/RAF/ORF/RW2/PEF etc.) when enabled.
    #[cfg(feature = "libraw")]
    {
        if let Ok(raw_img) = decode_raw_with_libraw(bytes) {
            return Ok(raw_img);
        }
    }

    // Fallback attempt via `image` in case format guess missed.
    if let Ok(decoded) = image::load_from_memory(bytes) {
        return dynamic_to_linear16(decoded);
    }

    #[cfg(not(feature = "libraw"))]
    {
        Err(EngineError::RawUnavailable(
            "could not decode as JPEG/PNG/TIFF and libraw feature is disabled on this target"
                .to_string(),
        ))
    }

    #[cfg(feature = "libraw")]
    {
        Err(EngineError::DecodeError(
            "could not decode buffer as JPEG, PNG, TIFF, or LibRaw camera RAW".to_string(),
        ))
    }
}

fn dynamic_to_linear16(img: DynamicImage) -> Result<LinearImage16, EngineError> {
    let (width, height) = img.dimensions();
    let count = (width as usize) * (height as usize);
    let mut pixels = Vec::with_capacity(count * 3);

    match img {
        DynamicImage::ImageRgb16(buf) => {
            for p in buf.pixels() {
                // Assume 16-bit TIFF/PNG inputs may be sRGB-encoded unless linear;
                // convert via exact sRGB -> linear into working space.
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
fn decode_raw_with_libraw(bytes: &[u8]) -> Result<LinearImage16, EngineError> {
    let mut raw = rsraw::RawImage::open(bytes)
        .map_err(|e| EngineError::DecodeError(format!("libraw open failed: {e:?}")))?;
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

    // rsraw outputs 16-bit gamma-encoded sRGB by default; linearize into 16-bit linear working space.
    let mut pixels = Vec::with_capacity(data.len());
    for &ch in data {
        let lin = srgb_to_linear(f32::from(ch) / 65535.0);
        pixels.push(linear_f32_to_u16(lin));
    }

    LinearImage16::from_rgb16(width, height, pixels, true)
}

/// Renders a 16-bit linear image through `EditRecipe` into a new 16-bit linear image.
pub fn render_linear16(src: &LinearImage16, recipe: &EditRecipe) -> LinearImage16 {
    let rcp = recipe.sanitized();
    let mut out = Vec::with_capacity(src.pixels.len());
    for chunk in src.pixels.as_chunks::<3>().0 {
        let rgb = [
            f32::from(chunk[0]) / 65535.0,
            f32::from(chunk[1]) / 65535.0,
            f32::from(chunk[2]) / 65535.0,
        ];
        let adjusted = apply_recipe_linear_rgb(rgb, &rcp);
        out.push(linear_f32_to_u16(adjusted[0]));
        out.push(linear_f32_to_u16(adjusted[1]));
        out.push(linear_f32_to_u16(adjusted[2]));
    }
    LinearImage16 {
        width: src.width,
        height: src.height,
        is_raw: src.is_raw,
        pixels: out,
    }
}

/// Renders a 16-bit linear image through `EditRecipe` into binary sRGB RGBA8 bytes (`width * height * 4`).
pub fn render_rgba8(src: &LinearImage16, recipe: &EditRecipe) -> Vec<u8> {
    let rcp = recipe.sanitized();
    let pixel_count = (src.width as usize) * (src.height as usize);
    let mut rgba = Vec::with_capacity(pixel_count * 4);
    for chunk in src.pixels.as_chunks::<3>().0 {
        let rgb = [
            f32::from(chunk[0]) / 65535.0,
            f32::from(chunk[1]) / 65535.0,
            f32::from(chunk[2]) / 65535.0,
        ];
        let adjusted = apply_recipe_linear_rgb(rgb, &rcp);
        rgba.push(linear_f32_to_srgb_u8(adjusted[0]));
        rgba.push(linear_f32_to_srgb_u8(adjusted[1]));
        rgba.push(linear_f32_to_srgb_u8(adjusted[2]));
        rgba.push(255);
    }
    rgba
}

/// Computes a 256-bin RGB + Rec.709 luminance histogram directly from the crate's rendered output.
pub fn compute_histogram(src: &LinearImage16, recipe: &EditRecipe) -> HistogramData {
    let rgba = render_rgba8(src, recipe);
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
        pixel_count: src.width * src.height,
        clipped_shadows,
        clipped_highlights,
    }
}

/// Full-resolution sRGB JPEG export from the crate.
pub fn export_jpeg(
    src: &LinearImage16,
    recipe: &EditRecipe,
    quality: u8,
) -> Result<Vec<u8>, EngineError> {
    let rgba = render_rgba8(src, recipe);
    let mut rgb = Vec::with_capacity((src.width as usize) * (src.height as usize) * 3);
    for px in rgba.as_chunks::<4>().0 {
        rgb.push(px[0]);
        rgb.push(px[1]);
        rgb.push(px[2]);
    }
    let mut out = Vec::new();
    let q = quality.clamp(1, 100);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, q);
    encoder
        .encode(&rgb, src.width, src.height, image::ExtendedColorType::Rgb8)
        .map_err(|e| EngineError::EncodeError(e.to_string()))?;
    Ok(out)
}

/// Full-resolution 16-bit sRGB TIFF export from the crate.
pub fn export_tiff16(src: &LinearImage16, recipe: &EditRecipe) -> Result<Vec<u8>, EngineError> {
    let rcp = recipe.sanitized();
    let mut srgb16 = Vec::with_capacity(src.pixels.len());
    for chunk in src.pixels.as_chunks::<3>().0 {
        let rgb = [
            f32::from(chunk[0]) / 65535.0,
            f32::from(chunk[1]) / 65535.0,
            f32::from(chunk[2]) / 65535.0,
        ];
        let adjusted = apply_recipe_linear_rgb(rgb, &rcp);
        for c in adjusted {
            let encoded = crate::color::linear_to_srgb(c);
            srgb16.push((encoded * 65535.0).round().clamp(0.0, 65535.0) as u16);
        }
    }

    let mut cursor = Cursor::new(Vec::new());
    let mut encoder =
        TiffEncoder::new(&mut cursor).map_err(|e| EngineError::EncodeError(e.to_string()))?;
    encoder
        .write_image::<RGB16>(src.width, src.height, &srgb16)
        .map_err(|e| EngineError::EncodeError(e.to_string()))?;
    Ok(cursor.into_inner())
}
