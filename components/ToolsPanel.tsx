import React, { useState } from 'react';
import { ToolType, ToolConfig, ToolCategory, MediaType } from '../types';
import { Button } from './ui/Button';
import {
  Wand2, Sparkles, Palette, Zap,
  Eraser, Image as ImageIcon, Layers,
  Grid, Video, Cpu, Focus, Type,
  SprayCan, Crosshair, SunMedium, Maximize,
  Camera, Scissors, Layout, Heart, Aperture,
} from 'lucide-react';

interface ToolsPanelProps {
  onProcess: (instruction: string, toolLabel: string, isBatch: boolean, extra?: Record<string, unknown>) => void;
  isProcessing: boolean;
  activeTool: ToolType;
  setActiveTool: (tool: ToolType) => void;
  projectCount: number;
  onGoHome: () => void;
  activeMediaType: MediaType;
  onSwitchMediaType: (type: MediaType) => void;
  rangeValue: number;
  onRangeChange: (val: number) => void;
  selectedCount: number;
}

export const TOOL_CATEGORIES: { id: ToolCategory; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'pro_pipeline', label: 'Master', icon: Cpu },
  { id: 'essentials', label: 'Core', icon: Layers },
  { id: 'modify', label: 'Modify', icon: Eraser },
  { id: 'presets', label: 'Styles', icon: Camera },
  { id: 'creative', label: 'Creative', icon: Palette },
  { id: 'combine', label: 'Studio', icon: Grid },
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

export const ToolsPanel: React.FC<ToolsPanelProps> = ({
  onProcess,
  isProcessing,
  activeTool,
  setActiveTool,
  onGoHome,
  activeMediaType,
  onSwitchMediaType,
  rangeValue,
  onRangeChange,
  selectedCount,
}) => {
  const [activeCategory, setActiveCategory] = useState<ToolCategory>('pro_pipeline');
  const [toolInput, setToolInput] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('');

  const currentToolConfig = Object.values(STUDIO_TOOLS).flat().find((t) => t.id === activeTool);

  const getIcon = (iconName: string) => {
    switch (iconName) {
      case 'cpu': return <Cpu size={15} />;
      case 'heart': return <Heart size={15} />;
      case 'wand': return <Wand2 size={15} />;
      case 'type': return <Type size={15} />;
      case 'spray': return <SprayCan size={15} />;
      case 'eraser': return <Eraser size={15} />;
      case 'image': return <ImageIcon size={15} />;
      case 'maximize': return <Maximize size={15} />;
      case 'crosshair': return <Crosshair size={15} />;
      case 'sun': return <SunMedium size={15} />;
      case 'focus': return <Focus size={15} />;
      case 'camera': return <Camera size={15} />;
      case 'scissors': return <Scissors size={15} />;
      case 'layout': return <Layout size={15} />;
      case 'merge': return <Grid size={15} />;
      case 'palette': return <Palette size={15} />;
      default: return <Zap size={15} />;
    }
  };

  return (
    <aside className="flex flex-col h-full bg-pane border-r border-line w-full md:w-[280px] shrink-0 z-30 font-sans">
      <button
        type="button"
        onClick={onGoHome}
        className="px-3 py-3 text-left hover:bg-elevated border-b border-line transition-colors"
      >
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-pg-text flex items-center gap-2">
            <Aperture size={16} className="text-accent-line" />
            <span>PhotoGenix</span>
          </span>
          <span className="text-[11px] font-mono text-pg-text-3">v2.6</span>
        </div>
      </button>

      <div className="grid grid-cols-2 border-b border-line shrink-0">
        <button
          type="button"
          onClick={() => onSwitchMediaType('image')}
          aria-pressed={activeMediaType === 'image'}
          className={`h-9 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
            activeMediaType === 'image'
              ? 'bg-sunken text-pg-text border-b-2 border-accent-line'
              : 'bg-pane text-pg-text-2 hover:text-pg-text'
          }`}
        >
          <ImageIcon size={13} />
          <span>Photo</span>
        </button>
        <button
          type="button"
          disabled
          title="Video tools are planned for a future release"
          aria-label="Video — coming soon"
          className="h-9 text-xs font-medium flex items-center justify-center gap-1.5 bg-pane text-pg-text-3 opacity-60 cursor-not-allowed"
        >
          <Video size={13} />
          <span>Video</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-sm bg-sunken border border-line text-pg-text-3">
            Soon
          </span>
        </button>
      </div>

      <div className="grid grid-cols-3 border-b border-line bg-pane shrink-0 p-1 gap-1">
        {TOOL_CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const isActive = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              aria-pressed={isActive}
              className={`h-8 px-2 rounded-sm text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                isActive
                  ? 'bg-accent-tint text-pg-text border border-accent-line'
                  : 'text-pg-text-2 hover:bg-elevated hover:text-pg-text border border-transparent'
              }`}
            >
              <Icon size={13} />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1 bg-pane">
        {STUDIO_TOOLS[activeCategory]?.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                setActiveTool(tool.id);
                setToolInput('');
                setSelectedPreset('');
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm text-left transition-colors border ${
                isActive
                  ? 'bg-accent-tint border-accent-line text-pg-text'
                  : 'bg-transparent border-transparent text-pg-text-2 hover:bg-elevated hover:text-pg-text'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={isActive ? 'text-accent-line' : 'text-pg-text-3'}>
                  {getIcon(String(tool.icon))}
                </span>
                <span className="text-xs font-medium truncate">{tool.label}</span>
              </span>
              <span className="text-[11px] text-pg-text-3 shrink-0">{tool.description}</span>
            </button>
          );
        })}
      </div>

      <div className="p-3 bg-pane border-t border-line space-y-3 shrink-0">
        {currentToolConfig?.hasRange && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="tool-range" className="text-pg-text-2">
                {currentToolConfig.rangeLabel || 'Radius'}
              </label>
              <span className="font-mono text-[11px] text-pg-text tabular-nums">{rangeValue} px</span>
            </div>
            <input
              id="tool-range"
              type="range"
              min={5}
              max={60}
              value={rangeValue}
              onChange={(e) => onRangeChange(Number(e.target.value))}
              className="w-full accent-accent"
            />
          </div>
        )}

        {currentToolConfig?.presets && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-pg-text-2 block">
              {activeCategory === 'presets' ? 'Film preset' : 'Aspect ratio'}
            </span>
            <div className="grid grid-cols-3 gap-1">
              {currentToolConfig.presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedPreset(preset)}
                  aria-pressed={selectedPreset === preset}
                  className={`h-7 px-1.5 text-[11px] border rounded-sm transition-colors truncate ${
                    selectedPreset === preset
                      ? 'bg-accent-tint text-pg-text border-accent-line'
                      : 'bg-sunken text-pg-text-2 border-line hover:bg-elevated'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {currentToolConfig?.requiresInput && (
          <div className="space-y-1">
            <label htmlFor="tool-input" className="text-[11px] font-medium text-pg-text-2 block">
              Instruction
            </label>
            <input
              id="tool-input"
              type="text"
              value={toolInput}
              onChange={(e) => setToolInput(e.target.value)}
              placeholder={currentToolConfig.inputPlaceholder}
              className="w-full h-8 bg-sunken border border-line-strong rounded-sm px-2.5 text-xs text-pg-text placeholder:text-pg-text-3"
            />
          </div>
        )}

        <Button
          onClick={() =>
            onProcess(
              (currentToolConfig?.promptPrefix || '') +
                (selectedPreset ? ` : ${selectedPreset}` : '') +
                (toolInput ? ` : ${toolInput}` : ''),
              currentToolConfig?.label || '',
              selectedCount > 1,
              { aspectRatio: selectedPreset, preset: selectedPreset, watermarkText: toolInput }
            )
          }
          isLoading={isProcessing}
          className="w-full"
          icon={<Sparkles size={14} />}
          disabled={
            (Boolean(currentToolConfig?.requiresInput) && !toolInput.trim()) ||
            (Boolean(currentToolConfig?.presets) && !selectedPreset)
          }
        >
          {selectedCount > 1 ? `Apply to ${selectedCount} photos` : 'Apply'}
        </Button>
      </div>
    </aside>
  );
};
