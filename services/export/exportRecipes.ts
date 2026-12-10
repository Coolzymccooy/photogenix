/** Export recipes as saved on this machine. Built-in recipes always exist; saved settings overlay them. */
import { DEFAULT_EXPORT_RECIPES, type ExportRecipeConfig } from '../developPresets';
import { sanitizeWatermark } from './watermark';

const STORE_KEY = 'pg.export.recipes.v1';

export function mergeExportRecipes(saved: unknown): readonly ExportRecipeConfig[] {
  const list = Array.isArray(saved) ? (saved as Partial<ExportRecipeConfig>[]) : [];
  return DEFAULT_EXPORT_RECIPES.map((d) => {
    const s = list.find((r) => r && typeof r === 'object' && r.id === d.id);
    if (!s) return d;
    return {
      ...d,
      enabled: typeof s.enabled === 'boolean' ? s.enabled : d.enabled,
      format: s.format === 'jpeg' || s.format === 'tiff16' ? s.format : d.format,
      quality: typeof s.quality === 'number' && Number.isFinite(s.quality) ? Math.min(100, Math.max(1, s.quality)) : d.quality,
      namingPattern: typeof s.namingPattern === 'string' ? s.namingPattern : d.namingPattern,
      watermark: sanitizeWatermark(s.watermark),
    };
  });
}

export function loadExportRecipes(): readonly ExportRecipeConfig[] {
  try {
    return mergeExportRecipes(JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null'));
  } catch {
    return mergeExportRecipes(null);
  }
}

export function saveExportRecipes(recipes: readonly ExportRecipeConfig[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(recipes));
  } catch (err) {
    console.warn('[photogenix-export] recipes not saved', err);
  }
}
