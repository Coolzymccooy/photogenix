

import type { ImageVariant } from './services/variantManager';
import type { EditRecipe } from './services/generated/EditRecipe';

export interface ProcessedImage {
  id: string;
  originalUrl: string;
  processedUrl: string;
  prompt: string;
  timestamp: number;
}

export type MediaType = 'image' | 'video';
export type CreationType = 'album' | 'storybook' | 'catalogue';
export type PipelineStage = 
  | 'ingest' 
  | 'analysis' 
  | 'masking' 
  | 'hdr_merge' 
  | 'color_science' 
  | 'local_contrast' 
  | 'denoise' 
  | 'tone_mapping'
  | 'completed';

export interface ProjectMetadata {
  bitDepth: 8 | 10 | 16 | 32;
  colorSpace: 'sRGB' | 'AdobeRGB' | 'ProPhoto' | 'Linear';
  sceneTags: string[];
  dynamicRange: string;
  iso: number;
  lastUsedPrompt?: string;
  recoveredHighlights?: boolean;
  noiseReduced?: boolean;
  aspectRatio?: string;
}

export interface ProjectItem {
  id: string;
  mediaType: MediaType;
  originalUrl: string; 
  processedUrl: string | null;
  status: 'idle' | 'processing' | 'done' | 'error' | 'developing';
  pipelineStage?: PipelineStage;
  metadata?: ProjectMetadata;
  history: HistoryItem[];
  checkpoints: HistoryItem[];
  variants?: readonly ImageVariant[];
  activeVariantId?: string;
  recipe?: EditRecipe;
  lastTool?: string; 
  isRaw?: boolean;
  fileExtension?: string;
  /** Original file name, shown in the browser and metadata. */
  fileName?: string;
  /** Import time, keeps browser order stable across reloads. */
  importedAt?: number;
  /** 0–5 stars. */
  rating?: number;
  colorTag?: 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
  pick?: 'pick' | 'reject';
  /** Release 3 catalog fields (services/catalog/types.ts). */
  projectId?: string;
  exif?: import('./services/catalog/types').ExifSummary;
  keywords?: readonly string[];
  caption?: string;
  creator?: string;
  copyright?: string;
  /** 64-bit difference hash of the thumbnail as 16 hex characters, for similarity grouping. */
  dhash?: string;
  /** Relative sharpness (variance of the Laplacian on a 256 px thumbnail). */
  sharpness?: number;
  /** Release 4 assisted review: exposure, faces and face focus (services/review/review.ts). */
  review?: import('./services/review/review').ReviewData;
  /** Release 4 plain-language search: Gemini's one-sentence description and search tags. */
  aiDescription?: { readonly text: string; readonly tags: readonly string[] };
  /** Set when moved to the trash; restore clears it. */
  trashedAt?: number;
  // Added saved property to fix type error in components/SavedGallery.tsx
  saved?: boolean;
}

export interface HistoryItem {
  id: string;
  url: string;
  prompt: string;
  timestamp: number;
  toolLabel: string;
}

export type ToolCategory = 'essentials' | 'modify' | 'creative' | 'combine' | 'video_core' | 'video_fx' | 'pro_pipeline' | 'presets';

export type ToolType = 
  | 'enhance' | 'clean' | 'relight' | 'spot-heal' | 'spot-heal-pro' | 'watermark' | 'sharpness'
  | 'remove' | 'background' | 'smart-crop' | 'logo-gen' | 'logo-tweak'
  | '3d-pop' | 'cyberpunk' | 'anime' | 'clay' | 'sketch' | 'glossy-print'
  | 'collage' | 'merge-scene' | 'group-photo'
  | 'video-enhance' | 'video-stabilize' | 'video-color-pop' | 'video-denoise'
  | 'video-cinematic' | 'video-slowmo' | 'video-upscale' | 'video-trim'
  | 'super-engine' | 'aspect-ratio' | 'style-transfer' | 'neural-beauty';

export interface ToolConfig {
  id: ToolType;
  label: string;
  // Updated icon to any to fix type errors in components/ToolsPanel.tsx where Lucide components are passed directly
  icon: any;
  promptPrefix: string;
  description: string;
  requiresInput?: boolean; 
  inputPlaceholder?: string;
  presets?: string[];
  isMultiImage?: boolean; 
  isVideoTool?: boolean;
  isCoordinateBased?: boolean;
  hasRange?: boolean;
  rangeLabel?: string;
  rangeDefault?: number;
}
