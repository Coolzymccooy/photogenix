//! Sliding windows over one-channel buffers, in integers, so they are exact on every platform and cost the same at
//! any radius. Windows are (2r + 1) squares cut off at the image edge.

/// Calls `line(start, stride, length)` for every row, then for every column, of a `w` x `h` buffer.
fn rows_then_columns(w: usize, h: usize, mut pass: impl FnMut(usize, usize, usize)) {
    (0..h).for_each(|y| pass(y * w, 1, w));
    (0..w).for_each(|x| pass(x, w, h));
}

/// Sum of the window round each pixel.
pub fn box_sum(src: &[u8], w: usize, h: usize, r: usize) -> Vec<u32> {
    let mut buf: Vec<u32> = src.iter().map(|v| u32::from(*v)).collect();
    let mut prefix = vec![0u32; w.max(h) + 1];
    rows_then_columns(w, h, |start, stride, n| {
        for i in 0..n {
            prefix[i + 1] = prefix[i] + buf[start + i * stride];
        }
        for i in 0..n {
            buf[start + i * stride] = prefix[(i + r + 1).min(n)] - prefix[i.saturating_sub(r)];
        }
    });
    buf
}

/// Number of pixels in the window round pixel `i` of a line of `n`.
pub fn span(i: usize, n: usize, r: usize) -> usize {
    (i + r + 1).min(n) - i.saturating_sub(r)
}

/// Largest value minus smallest value in the window round each pixel.
pub fn range(src: &[u16], w: usize, h: usize, r: usize) -> Vec<u16> {
    let high = extreme(src, w, h, r, u16::max);
    let low = extreme(src, w, h, r, u16::min);
    high.iter().zip(&low).map(|(a, b)| a - b).collect()
}

/// Van Herk's running maximum (or minimum): block prefixes and suffixes, two comparisons a pixel.
fn extreme(src: &[u16], w: usize, h: usize, r: usize, pick: fn(u16, u16) -> u16) -> Vec<u16> {
    let mut buf = src.to_vec();
    let block = 2 * r + 1;
    let (mut left, mut right) = (vec![0u16; w.max(h)], vec![0u16; w.max(h)]);
    rows_then_columns(w, h, |start, stride, n| {
        let at = |buf: &[u16], i: usize| buf[start + i * stride];
        for i in 0..n {
            left[i] = if i % block == 0 { at(&buf, i) } else { pick(left[i - 1], at(&buf, i)) };
        }
        for i in (0..n).rev() {
            right[i] = if i + 1 == n || (i + 1) % block == 0 { at(&buf, i) } else { pick(right[i + 1], at(&buf, i)) };
        }
        for i in 0..n {
            let (a, b) = (i.saturating_sub(r), (i + r).min(n - 1));
            // Cut-off windows may sit inside one block, where only one of the two halves applies.
            buf[start + i * stride] = if a / block != b / block {
                pick(right[a], left[b])
            } else if a % block == 0 {
                left[b]
            } else {
                right[a]
            };
        }
    });
    buf
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(w: usize, h: usize) -> Vec<u8> {
        (0..w * h).map(|i| ((i * 7919 + i * i * 31) % 251) as u8).collect()
    }

    /// Every window worked out the slow way.
    fn brute<T>(w: usize, h: usize, r: usize, f: impl Fn(&[usize]) -> T) -> Vec<T> {
        (0..w * h)
            .map(|i| {
                let (x, y) = (i % w, i / w);
                let ids: Vec<usize> = (y.saturating_sub(r)..=(y + r).min(h - 1))
                    .flat_map(|yy| (x.saturating_sub(r)..=(x + r).min(w - 1)).map(move |xx| yy * w + xx))
                    .collect();
                f(&ids)
            })
            .collect()
    }

    #[test]
    fn sums_and_ranges_match_brute_force_at_every_radius_and_edge() {
        for (w, h) in [(13, 9), (1, 1), (2, 7), (17, 4)] {
            let src = noise(w, h);
            let wide: Vec<u16> = src.iter().map(|v| u16::from(*v) * 200).collect();
            for r in [0, 1, 2, 3, 5, 20] {
                assert_eq!(box_sum(&src, w, h, r), brute(w, h, r, |ids| ids.iter().map(|i| u32::from(src[*i])).sum::<u32>()));
                let want = brute(w, h, r, |ids| {
                    let v = ids.iter().map(|i| wide[*i]);
                    v.clone().max().unwrap() - v.min().unwrap()
                });
                assert_eq!(range(&wide, w, h, r), want, "{w}x{h} r{r}");
            }
        }
    }

    #[test]
    fn span_counts_the_window() {
        assert_eq!([span(0, 10, 2), span(5, 10, 2), span(9, 10, 2), span(0, 1, 4)], [3, 5, 3, 1]);
    }
}
