//! Soft-edged region masks for face retouch. Polygons are in pixel coordinates of the region being retouched.
//! Masks are drawn on a grid of at most `GRID_MAX` cells per side and sampled bilinearly, so a 6000 px export costs
//! about the same as a preview; the edges are feathered anyway, so the lower resolution does not show.

pub type Pt = [f32; 2];

const GRID_MAX: usize = 384;

fn inside(poly: &[Pt], p: Pt) -> bool {
    let mut c = false;
    let n = poly.len();
    for i in 0..n {
        let (a, b) = (poly[i], poly[(i + n - 1) % n]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            c = !c;
        }
    }
    c
}

fn edge_distance(poly: &[Pt], p: Pt) -> f32 {
    let n = poly.len();
    (0..n)
        .map(|i| {
            let (a, b) = (poly[i], poly[(i + 1) % n]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let len2 = dx * dx + dy * dy;
            let t = if len2 > 0.0 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
            ((p[0] - a[0] - t * dx).powi(2) + (p[1] - a[1] - t * dy).powi(2)).sqrt()
        })
        .fold(f32::INFINITY, f32::min)
}

fn smoothstep(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// How a shape's edge is softened.
#[derive(Clone, Copy)]
pub enum Edge {
    /// 1 well inside, fading to 0 at the outline over `feather` pixels: the effect stays inside.
    Inner(f32),
    /// 1 inside, fading to 0 over `feather` pixels beyond the outline: a protected area with a margin.
    Outer(f32),
}

pub enum Shape<'a> {
    Polygon(&'a [Pt]),
    Circle { centre: Pt, radius: f32 },
}

fn coverage(shape: &Shape, edge: Edge, p: Pt) -> f32 {
    let (is_in, d) = match shape {
        Shape::Polygon(poly) if poly.len() >= 3 => (inside(poly, p), edge_distance(poly, p)),
        Shape::Polygon(_) => return 0.0,
        Shape::Circle { centre, radius } => {
            let r = ((p[0] - centre[0]).powi(2) + (p[1] - centre[1]).powi(2)).sqrt();
            (r <= *radius, (r - radius).abs())
        }
    };
    match (edge, is_in) {
        (Edge::Inner(f), true) => smoothstep(d / f.max(1e-3)),
        (Edge::Inner(_), false) => 0.0,
        (Edge::Outer(_), true) => 1.0,
        (Edge::Outer(f), false) => 1.0 - smoothstep(d / f.max(1e-3)),
    }
}

/// A mask over a `w` x `h` region, stored on a coarser grid.
pub struct Mask {
    gw: usize,
    gh: usize,
    scale: f32,
    cells: Vec<f32>,
}

impl Mask {
    /// The union of `shapes`, each softened by `edge`. Points are in region pixels.
    pub fn new(w: usize, h: usize, shapes: &[Shape], edge: Edge) -> Self {
        let scale = (GRID_MAX as f32 / w.max(h) as f32).min(1.0);
        let gw = ((w as f32 * scale).ceil() as usize).max(1);
        let gh = ((h as f32 * scale).ceil() as usize).max(1);
        let mut cells = vec![0.0; gw * gh];
        for gy in 0..gh {
            for gx in 0..gw {
                let p = [(gx as f32 + 0.5) / scale, (gy as f32 + 0.5) / scale];
                cells[gy * gw + gx] = shapes.iter().map(|s| coverage(s, edge, p)).fold(0.0, f32::max);
            }
        }
        Self { gw, gh, scale, cells }
    }

    /// Mask value at region pixel (x, y).
    pub fn at(&self, x: usize, y: usize) -> f32 {
        let fx = ((x as f32 + 0.5) * self.scale - 0.5).clamp(0.0, (self.gw - 1) as f32);
        let fy = ((y as f32 + 0.5) * self.scale - 0.5).clamp(0.0, (self.gh - 1) as f32);
        let (x0, y0) = (fx as usize, fy as usize);
        let (x1, y1) = ((x0 + 1).min(self.gw - 1), (y0 + 1).min(self.gh - 1));
        let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
        let c = |x: usize, y: usize| self.cells[y * self.gw + x];
        let top = c(x0, y0) + (c(x1, y0) - c(x0, y0)) * tx;
        let bottom = c(x0, y1) + (c(x1, y1) - c(x0, y1)) * tx;
        top + (bottom - top) * ty
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SQUARE: [Pt; 4] = [[10.0, 10.0], [30.0, 10.0], [30.0, 30.0], [10.0, 30.0]];

    #[test]
    fn inner_edge_is_full_inside_and_zero_outside() {
        let m = Mask::new(40, 40, &[Shape::Polygon(&SQUARE)], Edge::Inner(4.0));
        assert!(m.at(20, 20) > 0.99);
        assert_eq!(m.at(5, 5), 0.0);
        assert!(m.at(11, 20) > 0.0 && m.at(11, 20) < 0.5);
    }

    #[test]
    fn outer_edge_protects_a_margin_round_the_shape() {
        let m = Mask::new(40, 40, &[Shape::Polygon(&SQUARE)], Edge::Outer(4.0));
        assert!(m.at(20, 20) > 0.99 && m.at(31, 20) > 0.5);
        assert_eq!(m.at(37, 20), 0.0);
    }

    #[test]
    fn circles_and_unions() {
        let m = Mask::new(60, 40, &[Shape::Polygon(&SQUARE), Shape::Circle { centre: [50.0, 20.0], radius: 6.0 }], Edge::Inner(2.0));
        assert!(m.at(20, 20) > 0.99 && m.at(50, 20) > 0.99);
        assert_eq!(m.at(40, 5), 0.0);
    }
}
