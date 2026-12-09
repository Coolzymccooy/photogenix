//! Native parity CLI helper: reads an image file + recipe JSON and writes binary RGBA8,
//! histogram JSON, JPEG, or 16-bit TIFF to stdout for byte-for-byte native vs WASM verification.

use photogenix_engine::{
    apply_heal_patches, compute_histogram, decode_image_bytes, export_jpeg, export_tiff16, parse_heal_patches,
    render_rgba8, EditRecipe,
};
use std::env;
use std::fs;
use std::io::{self, Write};

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 4 {
        eprintln!("Usage: engine_parity_cli <rgba8|histogram|jpeg|tiff16> <image_path> <recipe_json> [heal_patches_file]");
        std::process::exit(2);
    }

    let mode = args[1].as_str();
    let img_bytes = fs::read(&args[2]).expect("read image file");
    let recipe: EditRecipe = serde_json::from_str(&args[3]).expect("parse recipe JSON");
    let decoded = decode_image_bytes(&img_bytes).expect("decode image");
    // Optional healed blemish patches (the page's output), blended in as the desktop export does.
    let img = match args.get(4) {
        Some(path) => apply_heal_patches(&decoded, &parse_heal_patches(&fs::read(path).expect("read patches")).expect("parse patches")),
        None => decoded,
    };

    let out: Vec<u8> = match mode {
        "rgba8" => render_rgba8(&img, &recipe),
        "histogram" => {
            let h = compute_histogram(&img, &recipe);
            serde_json::to_vec(&h).expect("serialize histogram")
        }
        "jpeg" => export_jpeg(&img, &recipe, 90).expect("export jpeg"),
        "tiff16" => export_tiff16(&img, &recipe).expect("export tiff16"),
        other => {
            eprintln!("Unknown mode: {other}");
            std::process::exit(2);
        }
    };

    io::stdout().write_all(&out).expect("write stdout");
}
