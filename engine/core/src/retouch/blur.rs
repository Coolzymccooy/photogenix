//! Separable blur for one channel: three box passes approximate a Gaussian, at a cost that does not grow with
//! the radius, so full-size exports stay fast.

/// Box radius for three passes that together approximate a Gaussian of `sigma` pixels. Below about 0.7 px the
/// nearest box is no blur at all (radius 0), which keeps small previews from blurring more than full-size exports.
pub fn box_radius(sigma: f32) -> usize {
    // Three boxes of width w have variance 3 (w^2 - 1) / 12; solve for w, take the radius.
    let w = (4.0 * sigma * sigma + 1.0).sqrt();
    ((w - 1.0) / 2.0).round().max(0.0) as usize
}

fn box_line(src: &[f32], dst: &mut [f32], n: usize, stride: usize, offset: usize, r: usize) {
    let at = |i: isize| src[offset + (i.clamp(0, n as isize - 1) as usize) * stride];
    let width = (2 * r + 1) as f32;
    let mut sum: f32 = (-(r as isize)..=r as isize).map(at).sum();
    for i in 0..n {
        dst[offset + i * stride] = sum / width;
        sum += at(i as isize + r as isize + 1) - at(i as isize - r as isize);
    }
}

/// Gaussian-like blur of a `w` x `h` single-channel buffer; edges repeat their last pixel.
pub fn blur(buf: &[f32], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    let r = box_radius(sigma);
    let mut a = buf.to_vec();
    if r == 0 {
        return a;
    }
    let mut b = vec![0.0; buf.len()];
    for _ in 0..3 {
        for y in 0..h {
            box_line(&a, &mut b, w, 1, y * w, r);
        }
        for x in 0..w {
            box_line(&b, &mut a, h, w, x, r);
        }
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_stays_flat_and_mean_is_kept() {
        let flat = vec![0.4; 30 * 20];
        assert!(blur(&flat, 30, 20, 3.0).iter().all(|v| (v - 0.4).abs() < 1e-5));
        let mut spike = vec![0.0; 41 * 41];
        spike[20 * 41 + 20] = 1.0;
        let out = blur(&spike, 41, 41, 2.0);
        assert!((out.iter().sum::<f32>() - 1.0).abs() < 1e-3);
        assert!(out[20 * 41 + 20] < 0.1 && out[20 * 41 + 20] > out[20 * 41 + 24]);
    }

    #[test]
    fn radius_grows_with_sigma() {
        assert_eq!(box_radius(0.2), 0);
        assert_eq!(blur(&[0.1, 0.9, 0.3], 3, 1, 0.2), vec![0.1, 0.9, 0.3]);
        assert!(box_radius(10.0) > box_radius(3.0));
    }
}
