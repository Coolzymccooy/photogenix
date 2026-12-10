/** Tool tabs + collapsible tools (spec §3, §6). Every tool in the catalog renders, built or planned. */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Aperture,
  Camera,
  Crop,
  Download,
  FolderOpen,
  Palette,
  ScanFace,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { HistogramData } from '../../services/generated/HistogramData';
import type { AdjustmentGroupId } from '../../services/developPresets';
import { getParam, withParam } from '../../services/controls/paramRegistry';
import type { ProjectItem } from '../../types';
import { TABS, toolsForTab, type TabId, type ToolDef } from './toolCatalog';
import { Tool } from './Tool';
import { SliderRow } from './controls';
import { BaseCurveBody, CopyApplyBody, CropBody, HistogramBody, PresetsBody, RotationButtons } from './toolBodies';
import { CollectionsBody, FiltersBody, KeywordsBody, MetadataBody, ProjectsBody } from './libraryTools';
import { AutoBody, BlackWhiteBody, ColourEditorBody, CurveBody } from './colourBodies';
import { FACE_SLIDERS, FaceSlidersBody, FacesBody, type FaceTarget } from './retouchBodies';
import { FavouritesBody, GalleriesBody, OrdersBody } from './deliverBodies';
import { DustBody, FocusLoupeBody, type DustState, type UpdateRecipeOf } from './refineBodies';
import { withFaceSetting } from '../../services/retouch/faceRegions';
import type { AutoPart } from '../../services/colour/autoAdjust';
import { MatchLookBody, PersonalStyleBody } from './styleBodies';
import { WatermarkBody } from './WatermarkBody';
import type { StyleToolsState } from '../../hooks/useStyleTools';
import type { ExportRecipesState } from '../../hooks/useExportRecipes';
import { neutralColourTools } from '../../services/variantManager';
import { LayersBody, StyleBrushesBody } from './layerBodies';
import type { CursorToolId } from './cursorTools';
import type { LayersState } from '../../hooks/useLayers';
import type { AdjustmentLayer } from '../../services/generated/AdjustmentLayer';
import type { StyleBrush } from '../../services/layers/styleBrushes';
import { ExportMetadataBody, GridBody, HotFolderBody, ImportBody, NavigatorBody, SmartSearchBody, type R3Props } from './r3Bodies';

const TAB_ICONS: Record<TabId, React.ComponentType<{ size?: number }>> = {
  library: FolderOpen,
  tether: Camera,
  shape: Crop,
  style: Palette,
  adjust: SlidersHorizontal,
  retouch: ScanFace,
  refine: Aperture,
  generate: Sparkles,
  export: Download,
  deliver: Send,
};

const OPEN_KEY = 'pg.studio.openTools.v1';

function initialOpen(): ReadonlySet<string> {
  try {
    const saved = localStorage.getItem(OPEN_KEY);
    if (saved) return new Set(JSON.parse(saved) as string[]);
  } catch {
    /* fall through to defaults */
  }
  return new Set(toolsForAll().filter((t) => t.openByDefault).map((t) => t.id));
}

function toolsForAll(): readonly ToolDef[] {
  return TABS.flatMap((t) => toolsForTab(t.id));
}

export interface ToolPanelProps {
  tab: TabId;
  onTabChange: (tab: TabId) => void;
  recipe: EditRecipe;
  histogram: HistogramData | null;
  captureInfo: readonly string[];
  sourceAspect: number | null;
  currentItem: ProjectItem | null;
  imageSize: { w: number; h: number } | null;
  itemCount: number;
  selectedCount: number;
  hasCopied: boolean;
  onChangeRecipe: (next: EditRecipe, commit: boolean) => void;
  onCopy: () => void;
  onApplyCopied: (groups: readonly AdjustmentGroupId[], toAll: boolean) => void;
  onOpenExport: () => void;
  onExportXmp: () => void;
  r3: R3Props;
  generateTools: React.ReactNode;
  styleTools: StyleToolsState;
  onDeleteStyle: (id: string) => void;
  exportRecipes: ExportRecipesState;
  onAutoAdjust: (parts: readonly AutoPart[]) => Promise<void>;
  /** The unedited photo the engine works from (face regions are found on it). */
  photoUrl: string | null;
  /** Applies an async result to a photo's latest faces (see App `updateFacesOf`). */
  onUpdateFaces: (itemId: string, update: (faces: EditRecipe['faces']) => EditRecipe['faces'] | null) => void;
  /** Refine tools: Dust and spots, Focus loupe. */
  refine: { dust: DustState; onUpdateRecipe: UpdateRecipeOf; loadFull?: () => Promise<Blob> };
  /** Local adjustments. While a layer is selected, `recipe` on the Adjust tab shows that layer's values. */
  layers: LayersState;
  layerList: readonly AdjustmentLayer[];
  cursorTool: CursorToolId;
  onNeutral: () => void;
  onArmBrush: (b: StyleBrush) => void;
}

/** Cursor tools whose settings live in Layers and masks. */
const LAYER_CURSORS: ReadonlySet<CursorToolId> = new Set(['brush', 'eraser', 'linear', 'radial', 'colour']);

/** Tools whose settings are not slider params: what their reset button puts back. */
const CUSTOM_RESETS: Partial<Record<string, () => Partial<EditRecipe>>> = {
  'adjust.curve': () => {
    const { curve_rgb, curve_red, curve_green, curve_blue } = neutralColourTools();
    return { curve_rgb, curve_red, curve_green, curve_blue };
  },
  'adjust.colour-editor': () => {
    const { hsl_hue, hsl_saturation, hsl_lightness } = neutralColourTools();
    return { hsl_hue, hsl_saturation, hsl_lightness };
  },
  'adjust.black-white': () => ({ bw_enabled: false }),
  'refine.dust': () => ({ dust_spots: [] }),
};

export const ToolPanel: React.FC<ToolPanelProps> = (props) => {
  const { tab, onTabChange, recipe, onChangeRecipe } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(initialOpen);
  const [faceTarget, setFaceTarget] = useState<FaceTarget>(0);
  const photoId = props.currentItem?.id;
  useEffect(() => setFaceTarget(0), [photoId]);
  const target: FaceTarget = faceTarget === 'all' || faceTarget < recipe.faces.length ? faceTarget : 0;

  useEffect(() => {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...open]));
  }, [open]);

  const toggle = useCallback((id: string, solo: boolean) => {
    setOpen((prev) => {
      if (solo) return new Set(prev.has(id) ? [] : [id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const { cursorTool } = props;
  useEffect(() => {
    if (LAYER_CURSORS.has(cursorTool)) setOpen((prev) => (prev.has('adjust.layers') ? prev : new Set([...prev, 'adjust.layers'])));
  }, [cursorTool]);

  const resetTool = (t: ToolDef) => {
    const next = (t.params ?? []).reduce((r, id) => {
      const def = getParam(id);
      return withParam(r, def, def.def);
    }, recipe);
    const faces = (FACE_SLIDERS[t.id] ?? []).reduce((fs, { key }) => withFaceSetting(fs, target, key, 0), next.faces);
    onChangeRecipe({ ...next, faces, ...CUSTOM_RESETS[t.id]?.() }, true);
  };
  const canReset = (t: ToolDef) =>
    (t.params?.length ?? 0) > 0 || CUSTOM_RESETS[t.id] !== undefined || (FACE_SLIDERS[t.id] !== undefined && recipe.faces.length > 0);

  const body = (t: ToolDef): React.ReactNode => {
    switch (t.kind) {
      case 'sliders':
        return (t.params ?? []).map((id) => {
          const def = getParam(id);
          return (
            <SliderRow
              key={id}
              def={def}
              context={t.label}
              value={recipe[def.key]}
              onInput={(v) => onChangeRecipe(withParam(recipe, def, v), false)}
              onCommit={(v) => onChangeRecipe(withParam(recipe, def, v), true)}
            />
          );
        });
      case 'rotation': {
        const def = getParam('shape.rotation.angle');
        return (
          <>
            <RotationButtons recipe={recipe} onChange={(r) => onChangeRecipe(r, true)} />
            <SliderRow
              def={def}
              context={t.label}
              value={recipe[def.key]}
              onInput={(v) => onChangeRecipe(withParam(recipe, def, v), false)}
              onCommit={(v) => onChangeRecipe(withParam(recipe, def, v), true)}
            />
          </>
        );
      }
      case 'curve':
        return <CurveBody recipe={recipe} histogram={props.histogram} onChange={onChangeRecipe} />;
      case 'colour-editor':
        return <ColourEditorBody recipe={recipe} onChange={onChangeRecipe} />;
      case 'black-white':
        return <BlackWhiteBody recipe={recipe} onChange={onChangeRecipe} />;
      case 'auto':
        return <AutoBody disabled={!props.currentItem} onAuto={props.onAutoAdjust} />;
      case 'faces':
        return (
          <FacesBody
            recipe={recipe}
            itemId={props.currentItem?.id ?? null}
            photoUrl={props.photoUrl}
            target={target}
            onTarget={setFaceTarget}
            onUpdateFaces={props.onUpdateFaces}
          />
        );
      case 'face-sliders':
        return (
          <FaceSlidersBody
            toolId={t.id}
            label={t.label}
            recipe={recipe}
            itemId={props.currentItem?.id ?? null}
            target={target}
            photoUrl={props.photoUrl}
            onChange={onChangeRecipe}
            onUpdateFaces={props.onUpdateFaces}
          />
        );
      case 'dust':
        return (
          <DustBody
            recipe={recipe}
            itemId={props.currentItem?.id ?? null}
            photoUrl={props.photoUrl}
            dust={props.refine.dust}
            onChange={onChangeRecipe}
            onUpdateRecipe={props.refine.onUpdateRecipe}
          />
        );
      case 'focus-loupe':
        return <FocusLoupeBody recipe={recipe} photoUrl={props.photoUrl} loadFull={props.refine.loadFull} />;
      case 'layers':
        return <LayersBody layers={props.layers} list={props.layerList} cursorTool={cursorTool} hasPhoto={Boolean(props.currentItem)} onNeutral={props.onNeutral} />;
      case 'style-brushes':
        return <StyleBrushesBody layers={props.layers} hasPhoto={Boolean(props.currentItem)} onArm={props.onArmBrush} />;
      case 'histogram':
        return <HistogramBody histogram={props.histogram} captureInfo={props.captureInfo} />;
      case 'base-curve':
        return <BaseCurveBody recipe={recipe} onChange={(r) => onChangeRecipe(r, true)} />;
      case 'presets':
        return <PresetsBody recipe={recipe} onApply={(r) => onChangeRecipe(r, true)} />;
      case 'copy-apply':
        return (
          <CopyApplyBody hasCopied={props.hasCopied} selectedCount={props.selectedCount} onCopy={props.onCopy} onApply={props.onApplyCopied} />
        );
      case 'crop':
        return <CropBody recipe={recipe} sourceAspect={props.sourceAspect} onChange={(r) => onChangeRecipe(r, true)} />;
      case 'library-folders':
        return <ImportBody p={props.r3} count={props.itemCount} />;
      case 'library-projects':
        return <ProjectsBody />;
      case 'library-collections':
        return <CollectionsBody />;
      case 'library-filters':
        return <FiltersBody />;
      case 'library-keywords':
        return <KeywordsBody />;
      case 'metadata':
        return <MetadataBody size={props.imageSize} onExportXmp={props.onExportXmp} />;
      case 'hot-folder':
        return <HotFolderBody p={props.r3} />;
      case 'smart-search':
        return <SmartSearchBody p={props.r3} />;
      case 'grid':
        return <GridBody p={props.r3} />;
      case 'navigator':
        return <NavigatorBody p={props.r3} />;
      case 'export-metadata':
        return <ExportMetadataBody p={props.r3} />;
      case 'deliver-galleries':
        return <GalleriesBody />;
      case 'deliver-favourites':
        return <FavouritesBody />;
      case 'deliver-orders':
        return <OrdersBody />;
      case 'match-look':
        return <MatchLookBody match={props.styleTools.match} />;
      case 'personal-style':
        return <PersonalStyleBody personal={props.styleTools.personal} onDelete={props.onDeleteStyle} />;
      case 'watermark':
        return <WatermarkBody recipes={props.exportRecipes} photoUrl={props.r3.navigator.imageUrl} />;
      case 'generate':
        return props.generateTools;
      case 'export':
        return (
          <button type="button" className="pg-chip-btn is-primary w-full" disabled={!props.currentItem} onClick={props.onOpenExport} title="Export (⌘E)">
            Export recipes…
          </button>
        );
      default:
        return null;
    }
  };

  const activeTab = TABS.find((t) => t.id === tab) ?? TABS[4];
  const tools = toolsForTab(tab);
  const plannedCount = tools.filter((t) => t.kind === 'planned').length;

  return (
    <aside className="pg-panel" aria-label="Tools">
      <div className="pg-tabs" role="tablist" aria-label="Tool tabs">
        {TABS.map((t) => {
          const Icon = TAB_ICONS[t.id];
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === tab}
              aria-label={t.label}
              title={`${t.label} (${t.shortcut})`}
              className={`pg-tab ${t.id === tab ? 'is-active' : ''}`}
              onClick={() => onTabChange(t.id)}
            >
              <Icon size={16} />
            </button>
          );
        })}
      </div>
      <div className="pg-panel-title">
        <span>{activeTab.label}</span>
        {tab === 'adjust' && props.layers.layer && <span className="pg-tool-state truncate">{props.layers.layer.name}</span>}
        {plannedCount > 0 && (
          <span className="pg-tool-state" title={`${plannedCount} tools planned for later releases`}>
            {tools.length - plannedCount} of {tools.length} ready
          </span>
        )}
      </div>
      <div className="pg-panel-scroll" role="tabpanel" aria-label={activeTab.label}>
        {tools.map((t) => (
          <Tool
            key={t.id}
            def={t}
            open={open.has(t.id)}
            onToggle={toggle}
            onReset={canReset(t) ? () => resetTool(t) : undefined}
          >
            {body(t)}
          </Tool>
        ))}
      </div>
    </aside>
  );
};
