/** Cursor tools with single-key shortcuts (spec §6). A tool with `release` is not built yet. */
import type { TabId } from './toolCatalog';

export type CursorToolId =
  | 'pan'
  | 'zoom'
  | 'crop'
  | 'straighten'
  | 'keystone'
  | 'brush'
  | 'eraser'
  | 'linear'
  | 'radial'
  | 'heal'
  | 'clone'
  | 'wb'
  | 'colour'
  | 'annotate';

export interface CursorToolDef {
  readonly id: CursorToolId;
  readonly label: string;
  readonly key: string;
  /** Tab whose tools this cursor tool works with. */
  readonly tab?: TabId;
  readonly release?: number;
}

export const CURSOR_TOOLS: readonly CursorToolDef[] = Object.freeze([
  { id: 'pan', label: 'Pan', key: 'h' },
  { id: 'zoom', label: 'Zoom', key: 'z' },
  { id: 'crop', label: 'Crop', key: 'c', tab: 'shape' },
  { id: 'straighten', label: 'Straighten', key: 'r', tab: 'shape' },
  { id: 'keystone', label: 'Keystone guides', key: 'k', tab: 'shape', release: 4 },
  { id: 'brush', label: 'Brush mask', key: 'b', tab: 'adjust', release: 4 },
  { id: 'eraser', label: 'Erase mask', key: 'e', tab: 'adjust', release: 4 },
  { id: 'linear', label: 'Linear gradient', key: 'l', tab: 'adjust', release: 4 },
  { id: 'radial', label: 'Radial gradient', key: 'g', tab: 'adjust', release: 4 },
  { id: 'heal', label: 'Heal', key: 'q', tab: 'generate' },
  { id: 'clone', label: 'Clone', key: 's', tab: 'adjust', release: 4 },
  { id: 'wb', label: 'White balance picker', key: 'w', tab: 'adjust' },
  { id: 'colour', label: 'Colour picker', key: 'i', tab: 'adjust', release: 4 },
  { id: 'annotate', label: 'Annotate', key: 'n', release: 6 },
]);

export function cursorToolForKey(key: string): CursorToolDef | undefined {
  return CURSOR_TOOLS.find((t) => t.key === key.toLowerCase() && t.release === undefined);
}
