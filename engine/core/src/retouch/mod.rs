//! Release 5 per-face retouch (docs/release-5-face-retouch.md). Runs on the source image before crop and rotation.
//! Each face is processed inside its own box, in display values (sRGB-encoded), with blur sizes taken from the
//! face's width in pixels, so a small preview and a full-size export get the same look.

pub(crate) mod blur;
mod mask;

use crate::color::{linear_to_srgb, srgb_to_linear};
use crate::image_buf::LinearImage16;
use crate::recipe::FaceRetouch;
use mask::{Edge, Mask, Pt, Shape};

/// Blur sizes and feathers, as shares of the face width.
const FINE_DETAIL: f32 = 0.004;
const BLOTCH: f32 = 0.03;
const SURROUND: f32 = 0.05;
const SKIN_FEATHER: f32 = 0.05;
const PROTECT_MARGIN: f32 = 0.02;
const SMALL_FEATHER: f32 = 0.01;
/// How much of the blotch band Smooth 100 removes.
const SMOOTH_STRENGTH: f32 = 0.9;
const UNDER_EYE_LIFT: f32 = 1.6;

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Retouched copy of `src`, or `None` when no face has anything to do.
pub fn apply_faces(src: &LinearImage16, faces: &[FaceRetouch]) -> Option<LinearImage16> {
    let active: Vec<&FaceRetouch> = faces.iter().filter(|f| f.is_active()).collect();
    if active.is_empty() {
        return None;
    }
    let mut out = src.clone();
    for face in active {
        retouch_face(&mut out, face);
    }
    Some(out)
}

/// The face's box in pixels: its outline plus room for the widest blur, clamped to the image.
struct Region {
    x0: usize,
    y0: usize,
    w: usize,
    h: usize,
    face_w: f32,
}

fn region(img: &LinearImage16, outline: &[Pt]) -> Option<Region> {
    let (iw, ih) = (img.width as f32, img.height as f32);
    let xs = outline.iter().map(|p| p[0] * iw);
    let ys = outline.iter().map(|p| p[1] * ih);
    let (min_x, max_x) = xs.clone().fold((f32::MAX, f32::MIN), |(a, b), v| (a.min(v), b.max(v)));
    let (min_y, max_y) = ys.fold((f32::MAX, f32::MIN), |(a, b), v| (a.min(v), b.max(v)));
    let face_w = max_x - min_x;
    if face_w < 8.0 {
        return None;
    }
    let pad = face_w * SURROUND * 3.0;
    let x0 = (min_x - pad).max(0.0) as usize;
    let y0 = (min_y - pad).max(0.0) as usize;
    let x1 = ((max_x + pad).ceil() as usize).min(img.width as usize);
    let y1 = ((max_y + pad).ceil() as usize).min(img.height as usize);
    (x1 > x0 && y1 > y0).then_some(Region { x0, y0, w: x1 - x0, h: y1 - y0, face_w })
}

/// Display-value planes of the region, one per channel.
fn read_planes(img: &LinearImage16, r: &Region) -> [Vec<f32>; 3] {
    let mut planes = [vec![0.0; r.w * r.h], vec![0.0; r.w * r.h], vec![0.0; r.w * r.h]];
    for y in 0..r.h {
        for x in 0..r.w {
            let i = ((r.y0 + y) * img.width as usize + r.x0 + x) * 3;
            for (c, plane) in planes.iter_mut().enumerate() {
                plane[y * r.w + x] = linear_to_srgb(f32::from(img.pixels[i + c]) / 65535.0);
            }
        }
    }
    planes
}

fn retouch_face(img: &mut LinearImage16, face: &FaceRetouch) {
    let Some(r) = region(img, &face.outline) else { return };
    let (iw, ih) = (img.width as f32, img.height as f32);
    let to_px = |pts: &[[f32; 2]]| -> Vec<Pt> { pts.iter().map(|p| [p[0] * iw - r.x0 as f32, p[1] * ih - r.y0 as f32]).collect() };
    let iris = |c: [f32; 3]| (c[2] > 0.0).then(|| Shape::Circle { centre: [c[0] * iw - r.x0 as f32, c[1] * ih - r.y0 as f32], radius: c[2] * iw });
    let fw = r.face_w;

    let outline = to_px(&face.outline);
    let eyes = [to_px(&face.left_eye), to_px(&face.right_eye)];
    let brows = [to_px(&face.left_brow), to_px(&face.right_brow)];
    let lips_outer = to_px(&face.lips_outer);
    let lips_inner = to_px(&face.lips_inner);
    let under = [to_px(&face.left_under_eye), to_px(&face.right_under_eye)];
    let irises: Vec<Shape> = [iris(face.left_iris), iris(face.right_iris)].into_iter().flatten().collect();
    let eye_shapes: Vec<Shape> = eyes.iter().map(|e| Shape::Polygon(e)).collect();

    let mut planes = read_planes(img, &r);
    let n = r.w * r.h;
    let lum = |planes: &[Vec<f32>; 3], i: usize| LUMA[0] * planes[0][i] + LUMA[1] * planes[1][i] + LUMA[2] * planes[2][i];
    let mut touched = vec![false; n];

    // --- Face skin: smooth the blotch band, keep fine detail; skip eyes, brows and lips ---
    if face.skin_smooth > 0.0 || face.under_eye > 0.0 || face.skin_tone_even > 0.0 {
        let mut protect: Vec<Shape> = eyes.iter().map(|e| Shape::Polygon(e)).collect();
        protect.extend(brows.iter().map(|b| Shape::Polygon(b)));
        protect.push(Shape::Polygon(&lips_outer));
        let keep_out = Mask::new(r.w, r.h, &protect, Edge::Outer(fw * PROTECT_MARGIN));

        let skin = Mask::new(r.w, r.h, &[Shape::Polygon(&outline)], Edge::Inner(fw * SKIN_FEATHER));
        let skin_weight = |x, y| skin.at(x, y) * (1.0 - keep_out.at(x, y));
        if face.skin_tone_even > 0.0 {
            even_skin_tone(&mut planes, &mut touched, &r, skin_weight, face.skin_tone_even / 100.0);
        }

        if face.skin_smooth > 0.0 {
            let s = face.skin_smooth / 100.0 * SMOOTH_STRENGTH;
            let weight: Vec<f32> = (0..n).map(|i| skin_weight(i % r.w, i / r.w) * s).collect();
            for plane in planes.iter_mut() {
                let fine = blur::blur(plane, r.w, r.h, fw * FINE_DETAIL);
                let base = blur::blur(plane, r.w, r.h, fw * BLOTCH);
                for (i, m) in weight.iter().enumerate() {
                    if *m > 0.0 {
                        plane[i] -= m * (fine[i] - base[i]);
                        touched[i] = true;
                    }
                }
            }
        }

        if face.under_eye > 0.0 {
            let shapes: Vec<Shape> = under.iter().map(|u| Shape::Polygon(u)).collect();
            let area = Mask::new(r.w, r.h, &shapes, Edge::Inner(fw * SMALL_FEATHER * 2.0));
            let l: Vec<f32> = (0..n).map(|i| lum(&planes, i)).collect();
            let near = blur::blur(&l, r.w, r.h, fw * FINE_DETAIL);
            let around = blur::blur(&l, r.w, r.h, fw * SURROUND);
            let a = face.under_eye / 100.0 * UNDER_EYE_LIFT;
            for y in 0..r.h {
                for x in 0..r.w {
                    let i = y * r.w + x;
                    let m = area.at(x, y) * (1.0 - keep_out.at(x, y));
                    let lift = (around[i] - near[i]).max(0.0) * a * m;
                    if lift > 0.0 {
                        for plane in planes.iter_mut() {
                            plane[i] += lift;
                        }
                        touched[i] = true;
                    }
                }
            }
        }
    }

    // --- Eyes: whites (sclera, not iris) and iris clarity ---
    if face.eye_whites > 0.0 {
        let eye_area = Mask::new(r.w, r.h, &eye_shapes, Edge::Inner(fw * SMALL_FEATHER));
        let iris_guard = Mask::new(r.w, r.h, &irises, Edge::Outer(fw * SMALL_FEATHER * 0.5));
        let a = face.eye_whites / 100.0;
        for y in 0..r.h {
            for x in 0..r.w {
                let i = y * r.w + x;
                let l = lum(&planes, i);
                // Lashes and shadowed corners are dark: leave them.
                let m = eye_area.at(x, y) * (1.0 - iris_guard.at(x, y)) * smoothstep(0.3, 0.5, l) * a;
                if m > 0.0 {
                    for plane in planes.iter_mut() {
                        let v = l + (plane[i] - l) * (1.0 - 0.75 * m);
                        plane[i] = v + (1.0 - v) * 0.25 * m;
                    }
                    touched[i] = true;
                }
            }
        }
    }
    if face.iris > 0.0 && !irises.is_empty() {
        let iris_area = Mask::new(r.w, r.h, &irises, Edge::Inner(fw * SMALL_FEATHER * 0.5));
        // Only the visible part of the iris: on a squint the circle runs under the eyelids.
        let opening = Mask::new(r.w, r.h, &eye_shapes, Edge::Inner(fw * SMALL_FEATHER * 0.5));
        let radius = face.left_iris[2].max(face.right_iris[2]) * iw;
        let a = face.iris / 100.0;
        for plane in planes.iter_mut() {
            let soft = blur::blur(plane, r.w, r.h, (radius * 0.25).max(0.5));
            for y in 0..r.h {
                for x in 0..r.w {
                    let i = y * r.w + x;
                    let m = iris_area.at(x, y) * opening.at(x, y) * a;
                    if m > 0.0 {
                        plane[i] += m * (1.5 * (plane[i] - soft[i]) + 0.03);
                        touched[i] = true;
                    }
                }
            }
        }
    }

    // --- Teeth: lighten and take out yellow inside the mouth; red tongue, gums and lips are left ---
    if face.teeth_whiten > 0.0 && lips_inner.len() >= 3 {
        let mouth = Mask::new(r.w, r.h, &[Shape::Polygon(&lips_inner)], Edge::Inner(fw * SMALL_FEATHER));
        let a = face.teeth_whiten / 100.0;
        for y in 0..r.h {
            for x in 0..r.w {
                let i = y * r.w + x;
                let (red, g, b) = (planes[0][i], planes[1][i], planes[2][i]);
                let l = lum(&planes, i);
                let redness = red - g.max(b);
                let m = mouth.at(x, y) * smoothstep(0.4, 0.6, l) * (1.0 - smoothstep(0.12, 0.25, redness)) * a;
                if m > 0.0 {
                    for plane in planes.iter_mut() {
                        let v = l + (plane[i] - l) * (1.0 - 0.8 * m);
                        plane[i] = v + (1.0 - v) * 0.15 * m;
                    }
                    touched[i] = true;
                }
            }
        }
    }

    for y in 0..r.h {
        for x in 0..r.w {
            let i = y * r.w + x;
            if !touched[i] {
                continue;
            }
            let o = ((r.y0 + y) * img.width as usize + r.x0 + x) * 3;
            for (c, plane) in planes.iter().enumerate() {
                img.pixels[o + c] = (srgb_to_linear(plane[i].clamp(0.0, 1.0)) * 65535.0).round() as u16;
            }
        }
    }
}

/// Estimate the face's median chromaticity from well-inside skin pixels. Normalising
/// by total linear RGB separates colour from brightness, including on deep skin.
fn even_skin_tone(
    planes: &mut [Vec<f32>; 3],
    touched: &mut [bool],
    r: &Region,
    skin_weight: impl Fn(usize, usize) -> f32,
    strength: f32,
) {
    let stride = (r.face_w / 64.0).max(1.0) as usize;
    let mut red = Vec::new();
    let mut blue = Vec::new();
    for y in (0..r.h).step_by(stride) {
        for x in (0..r.w).step_by(stride) {
            if skin_weight(x, y) < 0.8 {
                continue;
            }
            let i = y * r.w + x;
            let rgb = [0, 1, 2].map(|channel| srgb_to_linear(planes[channel][i]));
            let total = rgb.iter().sum::<f32>();
            if total > 0.0 {
                red.push(rgb[0] / total);
                blue.push(rgb[2] / total);
            }
        }
    }
    if red.is_empty() {
        return;
    }
    let mid = red.len() / 2;
    let red = *red.select_nth_unstable_by(mid, f32::total_cmp).1;
    let blue = *blue.select_nth_unstable_by(mid, f32::total_cmp).1;
    let reference = [red, (1.0 - red - blue).max(0.0), blue];
    let luminance = |rgb: [f32; 3]| LUMA[0] * rgb[0] + LUMA[1] * rgb[1] + LUMA[2] * rgb[2];
    let reference = reference.map(|channel| channel / luminance(reference));

    for (i, changed) in touched.iter_mut().enumerate() {
        let mut weight = strength * skin_weight(i % r.w, i / r.w);
        if weight <= 0.0 {
            continue;
        }
        let rgb = [0, 1, 2].map(|channel| srgb_to_linear(planes[channel][i]));
        let light = luminance(rgb);
        let delta = [0, 1, 2].map(|channel| light * reference[channel] - rgb[channel]);
        // Reduce the whole chroma move if a channel would clip, preserving luminance.
        for channel in 0..3 {
            if delta[channel] > 0.0 {
                weight = weight.min((1.0 - rgb[channel]) / delta[channel]);
            }
        }
        if weight > 0.0 {
            for channel in 0..3 {
                planes[channel][i] = linear_to_srgb(rgb[channel] + weight * delta[channel]);
            }
            *changed = true;
        }
    }
}
