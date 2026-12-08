/**
 * Release 3 catalog types (docs/photogenix-capability-map.md §4.2–4.3). Shared by the library UI, importers
 * (EXIF, XMP sidecars, Lightroom catalogs, hot folder) and the cull view.
 */
import type { ColorTag } from '../library';

/** Capture data read from EXIF on import. Every field is optional: many files carry none. */
export interface ExifSummary {
  readonly cameraMake?: string;
  readonly cameraModel?: string;
  readonly lens?: string;
  readonly iso?: number;
  /** Exposure time in seconds (1/250 s = 0.004). */
  readonly exposureTime?: number;
  readonly fNumber?: number;
  readonly focalLength?: number;
  /** ISO 8601 capture time. */
  readonly capturedAt?: string;
  readonly width?: number;
  readonly height?: number;
}

/** Descriptive metadata the photographer edits (IPTC/XMP core). */
export interface DescriptiveMetadata {
  readonly keywords?: readonly string[];
  readonly caption?: string;
  readonly creator?: string;
  readonly copyright?: string;
}

/**
 * Metadata that can travel in and out of XMP sidecars and Lightroom catalogs. A missing field means "not set";
 * importers only apply fields they actually found.
 */
export interface PortableMetadata extends DescriptiveMetadata {
  readonly rating?: number;
  readonly colorTag?: ColorTag;
  readonly pick?: 'pick' | 'reject';
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
}

export interface Collection {
  readonly id: string;
  readonly name: string;
  readonly projectId: string;
  /** Album: a fixed list of photos. Smart: a saved filter evaluated live. */
  readonly kind: 'album' | 'smart';
  readonly itemIds?: readonly string[];
  readonly filter?: import('../library').BrowserFilter;
}
