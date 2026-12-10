//! WebAssembly bindings for `photogenix-engine`.
//!
//! Exposes two surfaces over the exact same `photogenix-engine` core:
//! 1. `#[wasm_bindgen]` typed-array APIs (`&[u8]` -> `Vec<u8>`) for browser builds.
//! 2. `extern "C"` linear-memory ABI (`pg_alloc`, `pg_free`, `pg_render_rgba8`,
//!    `pg_histogram_json`, `pg_export_jpeg`, `pg_export_tiff16`) for direct
//!    `WebAssembly.instantiate` execution and native-vs-WASM byte parity tests.

use photogenix_engine::{
    apply_heal_patches, compute_histogram, decode_image_bytes, export_jpeg, export_jpeg_marked, export_tiff16,
    export_tiff16_marked, layer_mask_alpha, parse_heal_patches, parse_watermark, render_rgba8, render_rgba8_with_dims,
    split_export_body, split_healed_body, EditRecipe,
};
use std::alloc::{alloc, dealloc, Layout};
use std::cell::RefCell;
use std::slice;
use wasm_bindgen::prelude::*;

thread_local! {
    static LAST_OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn store_output(bytes: Vec<u8>) -> u32 {
    let len = bytes.len() as u32;
    LAST_OUTPUT.with(|cell| {
        *cell.borrow_mut() = bytes;
    });
    len
}

fn parse_recipe(recipe_json: &str) -> Result<EditRecipe, String> {
    if recipe_json.trim().is_empty() {
        return Ok(EditRecipe::default());
    }
    serde_json::from_str::<EditRecipe>(recipe_json).map_err(|e| format!("invalid recipe JSON: {e}"))
}

// ---------- wasm-bindgen typed-array API (Web UI) ----------

#[wasm_bindgen]
pub fn wasm_render_preview_rgba(image_bytes: &[u8], recipe_json: &str) -> Result<Vec<u8>, JsValue> {
    let recipe = parse_recipe(recipe_json).map_err(|e| JsValue::from_str(&e))?;
    let img = decode_image_bytes(image_bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(render_rgba8(&img, &recipe))
}

#[wasm_bindgen]
pub fn wasm_compute_histogram_json(
    image_bytes: &[u8],
    recipe_json: &str,
) -> Result<String, JsValue> {
    let recipe = parse_recipe(recipe_json).map_err(|e| JsValue::from_str(&e))?;
    let img = decode_image_bytes(image_bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let hist = compute_histogram(&img, &recipe);
    serde_json::to_string(&hist).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_export_jpeg(
    image_bytes: &[u8],
    recipe_json: &str,
    quality: u8,
) -> Result<Vec<u8>, JsValue> {
    let recipe = parse_recipe(recipe_json).map_err(|e| JsValue::from_str(&e))?;
    let img = decode_image_bytes(image_bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    export_jpeg(&img, &recipe, quality).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_export_tiff16(image_bytes: &[u8], recipe_json: &str) -> Result<Vec<u8>, JsValue> {
    let recipe = parse_recipe(recipe_json).map_err(|e| JsValue::from_str(&e))?;
    let img = decode_image_bytes(image_bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    export_tiff16(&img, &recipe).map_err(|e| JsValue::from_str(&e.to_string()))
}

// ---------- Direct C-ABI exports (native WebAssembly.instantiate parity) ----------

#[no_mangle]
pub extern "C" fn pg_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = match Layout::from_size_align(len, 8) {
        Ok(l) => l,
        Err(_) => return std::ptr::null_mut(),
    };
    unsafe { alloc(layout) }
}

/// # Safety
/// `ptr` must have been allocated by `pg_alloc(len)` and not freed previously.
#[no_mangle]
pub unsafe extern "C" fn pg_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(len, 8) {
        dealloc(ptr, layout);
    }
}

#[no_mangle]
pub extern "C" fn pg_output_ptr() -> *const u8 {
    LAST_OUTPUT.with(|cell| cell.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn pg_output_len() -> u32 {
    LAST_OUTPUT.with(|cell| cell.borrow().len() as u32)
}

unsafe fn read_inputs<'a>(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
) -> Result<(&'a [u8], EditRecipe), ()> {
    if img_ptr.is_null() || img_len == 0 {
        return Err(());
    }
    let img_bytes = slice::from_raw_parts(img_ptr, img_len);
    let rcp_str = if rcp_ptr.is_null() || rcp_len == 0 {
        ""
    } else {
        std::str::from_utf8(slice::from_raw_parts(rcp_ptr, rcp_len)).map_err(|_| ())?
    };
    let recipe = parse_recipe(rcp_str).map_err(|_| ())?;
    Ok((img_bytes, recipe))
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
#[no_mangle]
pub unsafe extern "C" fn pg_render_rgba8(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    store_output(render_rgba8(&img, &recipe)) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
/// Returns `[width: u32 LE, height: u32 LE, ...rgba8]` so crops/rotations carry exact output dims.
#[no_mangle]
pub unsafe extern "C" fn pg_render_rgba8_framed(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let (w, h, rgba) = render_rgba8_with_dims(&img, &recipe);
    let mut framed = Vec::with_capacity(8 + rgba.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&rgba);
    store_output(framed) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
/// Mask of adjustment layer `layer`: `[width: u32 LE, height: u32 LE, ...one byte per pixel]`.
#[no_mangle]
pub unsafe extern "C" fn pg_layer_mask(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
    layer: usize,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let Some((w, h, alpha)) = layer_mask_alpha(&img, &recipe, layer) else {
        return -3;
    };
    let mut framed = Vec::with_capacity(8 + alpha.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&alpha);
    store_output(framed) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
#[no_mangle]
pub unsafe extern "C" fn pg_histogram_json(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let hist = compute_histogram(&img, &recipe);
    let Ok(json) = serde_json::to_vec(&hist) else {
        return -3;
    };
    store_output(json) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
#[no_mangle]
pub unsafe extern "C" fn pg_export_jpeg(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
    quality: u8,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let Ok(bytes) = export_jpeg(&img, &recipe, quality) else {
        return -3;
    };
    store_output(bytes) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
#[no_mangle]
pub unsafe extern "C" fn pg_export_tiff16(
    img_ptr: *const u8,
    img_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
) -> i32 {
    let Ok((img_bytes, recipe)) = read_inputs(img_ptr, img_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let Ok(bytes) = export_tiff16(&img, &recipe) else {
        return -3;
    };
    store_output(bytes) as i32
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
/// Export with healed blemish patches. `body` is `[image length u32 LE][image][patches]`
/// (see `photogenix_engine::heal_patch`); `quality` 1-100 exports JPEG, 0 exports 16-bit TIFF.
#[no_mangle]
pub unsafe extern "C" fn pg_export_healed(
    body_ptr: *const u8,
    body_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
    quality: u32,
) -> i32 {
    let Ok((body, recipe)) = read_inputs(body_ptr, body_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok((img_bytes, blob)) = split_healed_body(body) else {
        return -4;
    };
    let Ok(patches) = parse_heal_patches(blob) else {
        return -5;
    };
    let Ok(img) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let healed = apply_heal_patches(&img, &patches);
    let out = if quality == 0 {
        export_tiff16(&healed, &recipe)
    } else {
        export_jpeg(&healed, &recipe, quality.min(100) as u8)
    };
    match out {
        Ok(bytes) => store_output(bytes) as i32,
        Err(_) => -3,
    }
}

/// # Safety
/// Pointers must reference valid buffers in WASM linear memory.
/// Export with a watermark (and any healed patches). `body` is
/// `[image length u32 LE][image][patches length u32 LE][patches][watermark]` (see `photogenix_engine::watermark`);
/// `quality` 1-100 exports JPEG, 0 exports 16-bit TIFF.
#[no_mangle]
pub unsafe extern "C" fn pg_export_marked(
    body_ptr: *const u8,
    body_len: usize,
    rcp_ptr: *const u8,
    rcp_len: usize,
    quality: u32,
) -> i32 {
    let Ok((body, recipe)) = read_inputs(body_ptr, body_len, rcp_ptr, rcp_len) else {
        return -1;
    };
    let Ok((img_bytes, patch_blob, mark_blob)) = split_export_body(body) else {
        return -4;
    };
    let Ok(patches) = parse_heal_patches(patch_blob) else {
        return -5;
    };
    let Ok(mark) = parse_watermark(mark_blob) else {
        return -6;
    };
    let Ok(decoded) = decode_image_bytes(img_bytes) else {
        return -2;
    };
    let img = if patches.is_empty() { decoded } else { apply_heal_patches(&decoded, &patches) };
    let out = if quality == 0 {
        export_tiff16_marked(&img, &recipe, mark.as_ref())
    } else {
        export_jpeg_marked(&img, &recipe, quality.min(100) as u8, mark.as_ref())
    };
    match out {
        Ok(bytes) => store_output(bytes) as i32,
        Err(_) => -3,
    }
}
