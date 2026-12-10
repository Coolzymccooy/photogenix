/**
 * Every tab and tool in the studio (docs/studio-shell-spec.md §6).
 * A tool the engine cannot run yet is listed with status 'planned' and the release that brings it.
 */

export type TabId =
  | 'library'
  | 'tether'
  | 'shape'
  | 'style'
  | 'adjust'
  | 'retouch'
  | 'refine'
  | 'generate'
  | 'export'
  | 'deliver';

/** Tools with a custom body; everything else renders its params as slider rows. */
export type ToolKind =
  | 'sliders'
  | 'histogram'
  | 'presets'
  | 'base-curve'
  | 'copy-apply'
  | 'crop'
  | 'rotation'
  | 'generate'
  | 'export'
  | 'library-folders'
  | 'library-filters'
  | 'metadata'
  | 'library-projects'
  | 'library-collections'
  | 'library-keywords'
  | 'hot-folder'
  | 'grid'
  | 'navigator'
  | 'export-metadata'
  | 'smart-search'
  | 'curve'
  | 'colour-editor'
  | 'black-white'
  | 'auto'
  | 'faces'
  | 'face-sliders'
  | 'deliver-galleries'
  | 'deliver-favourites'
  | 'deliver-orders'
  | 'match-look'
  | 'personal-style'
  | 'watermark'
  | 'focus-loupe'
  | 'dust'
  | 'layers'
  | 'style-brushes'
  | 'planned';

export interface ToolDef {
  readonly id: string;
  readonly tab: TabId;
  readonly label: string;
  readonly kind: ToolKind;
  readonly params?: readonly string[];
  /** Release that brings a planned tool. */
  readonly release?: number;
  readonly openByDefault?: boolean;
}

export interface TabDef {
  readonly id: TabId;
  readonly label: string;
  readonly shortcut: string;
}

export const TABS: readonly TabDef[] = Object.freeze([
  { id: 'library', label: 'Library', shortcut: '⌥1' },
  { id: 'tether', label: 'Tether', shortcut: '⌥2' },
  { id: 'shape', label: 'Shape', shortcut: '⌥3' },
  { id: 'style', label: 'Style', shortcut: '⌥4' },
  { id: 'adjust', label: 'Adjust', shortcut: '⌥5' },
  { id: 'retouch', label: 'Retouch', shortcut: '⌥6' },
  { id: 'refine', label: 'Refine', shortcut: '⌥7' },
  { id: 'generate', label: 'Generate', shortcut: '⌥8' },
  { id: 'export', label: 'Export', shortcut: '⌥9' },
  { id: 'deliver', label: 'Deliver', shortcut: '⌥0' },
]);

const planned = (tab: TabId, id: string, label: string, release: number): ToolDef => ({
  id: `${tab}.${id}`,
  tab,
  label,
  kind: 'planned',
  release,
});

const sliders = (tab: TabId, id: string, label: string, params: readonly string[], openByDefault = false): ToolDef => ({
  id: `${tab}.${id}`,
  tab,
  label,
  kind: 'sliders',
  params,
  openByDefault,
});

export const TOOLS: readonly ToolDef[] = Object.freeze([
  // Library
  { id: 'library.projects', tab: 'library', label: 'Projects', kind: 'library-projects' },
  { id: 'library.folders', tab: 'library', label: 'Import', kind: 'library-folders', openByDefault: true },
  { id: 'library.collections', tab: 'library', label: 'Collections and albums', kind: 'library-collections', openByDefault: true },
  { id: 'library.filters', tab: 'library', label: 'Filter and sort', kind: 'library-filters', openByDefault: true },
  { id: 'library.keywords', tab: 'library', label: 'Keywords', kind: 'library-keywords' },
  { id: 'library.metadata', tab: 'library', label: 'Metadata', kind: 'metadata' },
  { id: 'library.hot-folder', tab: 'library', label: 'Hot folder', kind: 'hot-folder' },
  { id: 'library.smart-search', tab: 'library', label: 'Smart search', kind: 'smart-search' },
  planned('library', 'faces', 'People', 4),

  // Tether
  planned('tether', 'camera', 'Camera', 6),
  planned('tether', 'settings', 'Capture settings', 6),
  planned('tether', 'focus', 'Focus', 6),
  planned('tether', 'live-view', 'Live view', 6),
  planned('tether', 'next-capture', 'Next capture naming', 6),
  planned('tether', 'location', 'Next capture location', 6),
  planned('tether', 'on-capture', 'Adjustments on capture', 6),
  planned('tether', 'overlay', 'Overlay', 6),
  planned('tether', 'evaluation', 'Exposure evaluation', 6),

  // Shape
  { id: 'shape.crop', tab: 'shape', label: 'Crop', kind: 'crop', openByDefault: true },
  { id: 'shape.rotation', tab: 'shape', label: 'Rotation and flip', kind: 'rotation', params: ['shape.rotation.angle'], openByDefault: true },
  sliders('shape', 'keystone', 'Keystone', ['shape.keystone.vertical', 'shape.keystone.horizontal'], true),
  planned('shape', 'lens', 'Lens correction', 5),
  { id: 'shape.grid', tab: 'shape', label: 'Grid and guides', kind: 'grid' },

  // Style
  { id: 'style.presets', tab: 'style', label: 'Styles and presets', kind: 'presets', openByDefault: true },
  { id: 'style.copy-apply', tab: 'style', label: 'Copy and apply', kind: 'copy-apply', openByDefault: true },
  { id: 'style.base', tab: 'style', label: 'Base characteristics', kind: 'base-curve' },
  { id: 'style.match-look', tab: 'style', label: 'Match look', kind: 'match-look' },
  { id: 'style.personal-style', tab: 'style', label: 'Personal style', kind: 'personal-style' },

  // Adjust
  { id: 'adjust.histogram', tab: 'adjust', label: 'Histogram', kind: 'histogram', openByDefault: true },
  { id: 'adjust.layers', tab: 'adjust', label: 'Layers and masks', kind: 'layers' },
  { id: 'adjust.style-brushes', tab: 'adjust', label: 'Style brushes', kind: 'style-brushes' },
  sliders('adjust', 'white-balance', 'White balance', ['adjust.white_balance.kelvin', 'adjust.white_balance.tint'], true),
  sliders('adjust', 'exposure', 'Exposure', [
    'adjust.exposure.exposure',
    'adjust.exposure.contrast',
    'adjust.exposure.saturation',
    'adjust.exposure.vibrance',
  ], true),
  sliders('adjust', 'hdr', 'High dynamic range', [
    'adjust.hdr.highlight',
    'adjust.hdr.shadow',
    'adjust.hdr.white',
    'adjust.hdr.black',
  ]),
  sliders('adjust', 'levels', 'Levels', [
    'adjust.levels.in_black',
    'adjust.levels.gamma',
    'adjust.levels.in_white',
    'adjust.levels.out_black',
    'adjust.levels.out_white',
  ]),
  { id: 'adjust.curve', tab: 'adjust', label: 'Curve', kind: 'curve' },
  { id: 'adjust.colour-editor', tab: 'adjust', label: 'Colour editor', kind: 'colour-editor' },
  sliders('adjust', 'colour-balance', 'Colour balance', [
    'adjust.colour_balance.shadow_hue',
    'adjust.colour_balance.shadow_amount',
    'adjust.colour_balance.mid_hue',
    'adjust.colour_balance.mid_amount',
    'adjust.colour_balance.highlight_hue',
    'adjust.colour_balance.highlight_amount',
  ]),
  {
    id: 'adjust.black-white',
    tab: 'adjust',
    label: 'Black and white',
    kind: 'black-white',
    params: [
      'adjust.black_white.red',
      'adjust.black_white.yellow',
      'adjust.black_white.green',
      'adjust.black_white.cyan',
      'adjust.black_white.blue',
      'adjust.black_white.magenta',
    ],
  },
  sliders('adjust', 'clarity', 'Clarity', ['adjust.clarity.clarity']),
  sliders('adjust', 'dehaze', 'Dehaze', ['adjust.dehaze.amount']),
  sliders('adjust', 'vignetting', 'Vignetting', ['adjust.vignetting.amount']),
  { id: 'adjust.auto', tab: 'adjust', label: 'Auto adjust', kind: 'auto' },

  // Retouch
  { id: 'retouch.faces', tab: 'retouch', label: 'Faces', kind: 'faces', openByDefault: true },
  planned('retouch', 'people', 'People', 5),
  { id: 'retouch.face-skin', tab: 'retouch', label: 'Face skin', kind: 'face-sliders', openByDefault: true },
  planned('retouch', 'stray-hair', 'Stray hair', 5),
  { id: 'retouch.eyes', tab: 'retouch', label: 'Eyes', kind: 'face-sliders' },
  { id: 'retouch.teeth', tab: 'retouch', label: 'Teeth', kind: 'face-sliders' },
  planned('retouch', 'body-skin', 'Body skin', 5),
  { id: 'retouch.skin-tone', tab: 'retouch', label: 'Skin tone', kind: 'face-sliders' },
  planned('retouch', 'liquify', 'Liquify and shape', 7),

  // Refine
  { id: 'refine.navigator', tab: 'refine', label: 'Navigator', kind: 'navigator', openByDefault: true },
  { id: 'refine.focus-loupe', tab: 'refine', label: 'Focus loupe', kind: 'focus-loupe' },
  sliders('refine', 'sharpening', 'Sharpening', ['refine.sharpening.amount'], true),
  sliders('refine', 'noise', 'Noise reduction', ['refine.noise.luminance'], true),
  sliders('refine', 'grain', 'Film grain', ['refine.grain.impact'], true),
  { id: 'refine.dust', tab: 'refine', label: 'Dust and spots', kind: 'dust' },
  sliders('refine', 'fringing', 'Purple fringing', [
    'refine.fringing.purple',
    'refine.fringing.purple_from',
    'refine.fringing.purple_to',
    'refine.fringing.green',
    'refine.fringing.green_from',
    'refine.fringing.green_to',
  ]),
  sliders('refine', 'moire', 'Moiré', ['refine.moire.amount', 'refine.moire.size']),

  // Generate
  { id: 'generate.tools', tab: 'generate', label: 'Generative edits', kind: 'generate', openByDefault: true },
  planned('generate', 'likeness', 'Likeness check', 4),
  planned('generate', 'composite', 'Composite layers', 4),

  // Export
  { id: 'export.recipes', tab: 'export', label: 'Recipes', kind: 'export', openByDefault: true },
  { id: 'export.metadata', tab: 'export', label: 'Metadata', kind: 'export-metadata', openByDefault: true },
  { id: 'export.watermark', tab: 'export', label: 'Watermark', kind: 'watermark' },
  planned('export', 'credentials', 'Content credentials', 6),
  planned('export', 'proofing', 'Proofing', 5),

  // Deliver
  { id: 'deliver.galleries', tab: 'deliver', label: 'Client galleries', kind: 'deliver-galleries', openByDefault: true },
  planned('deliver', 'find-me', 'Find me', 8),
  { id: 'deliver.favourites', tab: 'deliver', label: 'Favourites', kind: 'deliver-favourites', openByDefault: true },
  { id: 'deliver.orders', tab: 'deliver', label: 'Orders and prints', kind: 'deliver-orders', openByDefault: true },
]);

export function toolsForTab(tab: TabId): readonly ToolDef[] {
  return TOOLS.filter((t) => t.tab === tab);
}
