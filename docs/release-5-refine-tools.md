# Release 5: Refine tools

| Tool | Controls | What it does |
|---|---|---|
| Dust and spots | Find dust, Edit spots, Size | Finds soft dark discs on smooth areas; clicks on the photo add or remove spots. LaMa heals them |
| Purple fringing | Purple and Green, each with a hue range | Takes the colour out of thin lines along high-contrast edges |
| Moiré | Amount, Size | Averages out the colour of repeating bands, keeps the luminance |
| Focus loupe | (none) | One photo pixel to one screen pixel round the pointer, or the last click |

## How it works

- **Dust spots** live in the recipe (`dust_spots`: centre and radius as a share of image width, on the uncropped photo)
  and are healed with the blemish spots (`services/retouch/heal.ts`), so previews and exports, raw included, agree.
  Detection (`services/retouch/dust.ts`) measures the photo at 1600 px. A spot must be round, colourless, on an even and
  untextured area, and darker than the ring round it. It skips faces and the outermost few pixels of the frame.
- **Fringing** (`engine/core/src/refine/fringing.rs`): a pixel loses colour when its hue is in range, there is strong
  contrast beside it, and the coloured area is thin, so a purple dress keeps its colour up to its own edge.
- **Moiré** (`engine/core/src/refine/moire.rs`): a pattern is where the colour swings from side to side several times
  across a window; a real colour edge swings once. Only pattern pixels are averaged, so nothing bleeds in from beside it.
- Both engine tools run before crop and rotation, with sizes taken from the photo's long edge.
- **Focus loupe** shows the unedited source pixels. On desktop it decodes a raw file at full size while it is open.

## Known gaps

- Detection of real sensor dust has not been measured: no photo to hand has any. On 22 real photos it found no false spots.
- A small web preview of a large photo may average a fringe or moiré away before the engine sees it; the export is
  the one to judge.
- Real fabric with fine coloured stripes looks like moiré to the engine.
- Straighten combined with keystone is undone exactly for clicks, except where keystone is past the engine's own limit.
- Copy and apply does not carry these tools between photos yet.
