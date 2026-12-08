/**
 * Generative and local one-click tools shown in the Generate tab. Results are saved as new variants.
 * Video tools stay out until the video engine exists (Video — coming soon).
 */
import type { ToolCategory, ToolConfig } from '../types';

export const TOOL_CATEGORIES: readonly { id: ToolCategory; label: string }[] = [
  { id: 'pro_pipeline', label: 'Master' },
  { id: 'essentials', label: 'Core' },
  { id: 'modify', label: 'Modify' },
  { id: 'presets', label: 'Styles' },
  { id: 'creative', label: 'Creative' },
  { id: 'combine', label: 'Studio' },
];

const ASPECT_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16'];
const STYLE_PRESETS = ['Portra 400', 'Fuji Pro', 'Mono Noir', 'Editorial Gloss', 'Vintage Fade'];

export const STUDIO_TOOLS: Record<ToolCategory, ToolConfig[]> = {
  pro_pipeline: [
    {
      id: 'super-engine',
      label: 'Super enhance',
      icon: 'cpu',
      promptPrefix:
        'Professional photo enhancement engine. Improve lighting balance, dynamic range, micro-contrast, and color depth. Reduce noise while preserving fine detail and texture. Apply subtle professional color grading. Maintain the exact appearance of all people, faces, and subjects in the image. OUTPUT the enhanced image only. IMAGE ONLY.',
      description: 'Identity-safe tonal enhancement',
    },
    {
      id: 'neural-beauty',
      label: 'Colour grade',
      icon: 'heart',
      promptPrefix:
        'Apply ultra-high-end professional color grading and tonal refinement. Balance highlights and shadows, enhance micro-contrast, apply a cinematic color finish. Preserve ALL skin textures, pores, and natural features exactly as they are — do NOT smooth skin, enlarge eyes, reshape faces, or alter any facial/body features. Only enhance color, light, and tonal quality. IMAGE ONLY.',
      description: 'Tonal grade, zero facial change',
    },
    {
      id: 'aspect-ratio',
      label: 'Format extend',
      icon: 'maximize',
      promptPrefix:
        'Re-crop and intelligently extend this image to the specified aspect ratio. Fill any gaps with context-aware textures that match the scene. Do not alter, crop into, or distort any people or faces in the image. IMAGE ONLY.',
      description: 'Aspect ratio extension',
      presets: ASPECT_RATIOS,
    },
  ],
  essentials: [
    {
      id: 'enhance',
      label: 'Auto enhance',
      icon: 'wand',
      promptPrefix:
        'Professional photo restoration and auto-enhancement. Correct exposure, white balance, contrast, and remove noise. Sharpen soft areas while preserving natural texture. Keep all faces and subjects completely unmodified — only fix lighting, color, and clarity. IMAGE ONLY.',
      description: 'Local',
    },
    {
      id: 'clean',
      label: 'Noise clean',
      icon: 'spray',
      promptPrefix:
        'Remove compression artifacts, digital noise, and sensor dust from this image. Restore clean textures and surfaces. Do not alter any faces, skin, or subject features — only clean up technical imperfections. IMAGE ONLY.',
      description: 'Local',
    },
    {
      id: 'relight',
      label: 'Studio relight',
      icon: 'sun',
      promptPrefix:
        'Apply professional studio-quality lighting to this image. Add volumetric light with natural falloff and soft shadows. Improve the overall lighting atmosphere while keeping every person\'s face, expression, and features exactly as they appear. Do not reshape or smooth any facial features. IMAGE ONLY.',
      description: 'Cloud AI',
    },
    {
      id: 'sharpness',
      label: 'Refocus sharpen',
      icon: 'focus',
      promptPrefix:
        'Reconstruct sharpness and fix blur caused by camera shake or lens softness. Enhance edge detail and micro-contrast. Preserve the natural appearance of all faces and textures — sharpen without creating artificial or exaggerated features. IMAGE ONLY.',
      description: 'Local',
    },
    {
      id: 'spot-heal-pro',
      label: 'Spot heal',
      icon: 'crosshair',
      promptPrefix: 'Point & Heal — targeted reconstruction.',
      description: 'Click canvas',
      isCoordinateBased: true,
      hasRange: true,
      rangeLabel: 'Heal radius',
      rangeDefault: 15,
    },
    {
      id: 'watermark',
      label: 'Watermark',
      icon: 'type',
      promptPrefix:
        'Apply a professional semi-transparent text watermark. Place it subtly in the bottom-right area, blending with the image lighting. Do not modify any part of the actual image content — only overlay the watermark text:',
      description: 'Local',
      requiresInput: true,
      inputPlaceholder: 'Watermark text',
    },
  ],
  modify: [
    {
      id: 'remove',
      label: 'Object eraser',
      icon: 'eraser',
      promptPrefix:
        'Remove the following object from the image and seamlessly reconstruct the background using context-aware fill. Do not alter any people, faces, or other subjects that should remain. Remove only:',
      description: 'Cloud AI',
      requiresInput: true,
      inputPlaceholder: 'Object to remove',
    },
    {
      id: 'background',
      label: 'Background swap',
      icon: 'image',
      promptPrefix:
        'Replace ONLY the background of this image. Keep every person, subject, and foreground element perfectly intact with their exact appearance, pose, clothing, and facial features. Do not alter, relight, or modify the subjects in any way. Replace the background with:',
      description: 'Cloud AI',
      requiresInput: true,
      inputPlaceholder: 'New background scene',
    },
    {
      id: 'smart-crop',
      label: 'Smart crop',
      icon: 'scissors',
      promptPrefix:
        'Apply an optimal rule-of-thirds composition crop to this image. Ensure all important subjects and faces remain fully visible and well-positioned. Do not cut off or distort any person. IMAGE ONLY.',
      description: 'Local',
    },
  ],
  presets: [
    {
      id: 'style-transfer',
      label: 'Film stock',
      icon: 'camera',
      promptPrefix:
        'Apply the following professional film stock color grading to this image. Adjust only color tones, grain, contrast curves, and color response to match the film stock. Preserve the exact appearance of all people, faces, and subjects — only change the color/tonal treatment. Apply film style:',
      description: 'Cloud AI',
      presets: STYLE_PRESETS,
    },
  ],
  creative: [
    {
      id: '3d-pop',
      label: 'Depth pop',
      icon: 'zap',
      promptPrefix:
        'Apply a volumetric depth-pop effect to make this image appear more three-dimensional. Enhance depth separation between foreground and background with subtle depth-of-field and contrast layering. Keep all faces and subjects looking natural and unmodified. IMAGE ONLY.',
      description: 'Cloud AI',
    },
    {
      id: 'cyberpunk',
      label: 'Neon grade',
      icon: 'zap',
      promptPrefix:
        'Restyle this image with a cyberpunk neon aesthetic — add neon color grading, glowing light effects, and futuristic atmosphere. Apply the style to the environment, lighting, and color palette ONLY. Keep all faces and body features exactly as they are — do not alter facial structure, proportions, or identity. IMAGE ONLY.',
      description: 'Cloud AI',
    },
    {
      id: 'anime',
      label: 'Illustration style',
      icon: 'palette',
      promptPrefix:
        'Convert this image to a high-quality anime/illustration style. Adapt the art style while maintaining recognizable likeness of all people — preserve their face shape, expression, hairstyle, and proportions. Do not exaggerate or distort facial features beyond what the anime style requires. IMAGE ONLY.',
      description: 'Cloud AI',
    },
    {
      id: 'sketch',
      label: 'Pencil sketch',
      icon: 'palette',
      promptPrefix:
        'Convert this image to a fine art pencil sketch style. Create detailed hand-drawn linework that captures the subject\'s likeness accurately. Preserve facial proportions and distinctive features. IMAGE ONLY.',
      description: 'Cloud AI',
    },
  ],
  combine: [
    {
      id: 'collage',
      label: 'Collage layout',
      icon: 'layout',
      promptPrefix:
        'Create a professional multi-image collage composition from these images. Arrange them in an aesthetically pleasing layout with clean borders. Preserve all faces and subjects exactly as they appear in each image. IMAGE ONLY.',
      description: 'Multi-image',
      isMultiImage: true,
    },
    {
      id: 'merge-scene',
      label: 'Scene merge',
      icon: 'merge',
      promptPrefix:
        'Intelligently blend these images into a single cohesive scene. Combine the subjects naturally while preserving every person\'s face, expression, and appearance exactly as they are. Match lighting and perspective between images. IMAGE ONLY.',
      description: 'Multi-image',
      isMultiImage: true,
    },
  ],
  video_core: [],
  video_fx: [],
};
