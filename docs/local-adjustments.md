# Local adjustments

Layers, masks, style brushes, the colour picker and keystone guides.

## Recipe and engine

- `EditRecipe.layers`: up to 16 `AdjustmentLayer`s (`engine/core/src/layers/model.rs`), applied in list order after the
  photo's own colour stages and before its sharpening, vignette and grain. Each blends by mask weight and opacity.
- A layer's `adjust` has the recipe's own colour and tone fields, same names and ranges, plus `smooth`. The engine turns
  it into a neutral recipe and runs the ordinary colour stages, so a filled layer equals the same photo adjustment.
- Mask = fill, linear and radial gradient (union), then brush strokes in order (add or erase), then invert, then range.
  Coordinates are source 0-1, radii are shares of the source width. Masks are drawn on a grid with a fixed long side of
  1024 cells, so preview and export sample the same mask.
- Range (brightness, colour) reads the photo after crop and rotation and before any colour change.
- Layers see values already limited to 0-1 by the photo's own adjustments, so a layer cannot bring back highlights
  that the photo's exposure has blown.

## Studio

- While a layer is selected, the Adjust tools and hardware controls edit that layer (`viewThroughLayer`,
  `foldIntoLayer`); its name shows in the panel title. Select Photo to edit the photo.
- A mask tool with nothing selected starts a new layer. Alt swaps brush and eraser for one stroke. `[` and `]` size the
  brush, `M` shows the mask.
- On desktop, a recipe too long for a request header, or with non-ASCII layer names, travels ahead of the image in the
  body (`engineRequest`, `split_engine_request`).
