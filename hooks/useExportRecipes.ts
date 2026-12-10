/** Export recipes shared by the export dialog and the Watermark tool, saved as they change. */
import { useCallback, useEffect, useState } from 'react';
import type { ExportRecipeConfig } from '../services/developPresets';
import { loadExportRecipes, saveExportRecipes } from '../services/export/exportRecipes';
import { deleteWatermarkImage } from '../services/export/watermarkImages';

export interface ExportRecipesState {
  readonly recipes: readonly ExportRecipeConfig[];
  readonly active: ExportRecipeConfig;
  setActive: (id: string) => void;
  update: (id: string, patch: Partial<ExportRecipeConfig>) => void;
}

const imageIds = (recipes: readonly ExportRecipeConfig[]) => new Set(recipes.flatMap((r) => r.watermark.imageId ?? []));

export function useExportRecipes(): ExportRecipesState {
  const [recipes, setRecipes] = useState<readonly ExportRecipeConfig[]>(loadExportRecipes);
  const [activeId, setActive] = useState(recipes[0].id);

  useEffect(() => saveExportRecipes(recipes), [recipes]);

  const update = useCallback(
    (id: string, patch: Partial<ExportRecipeConfig>) => {
      const before = recipes.find((r) => r.id === id)?.watermark.imageId;
      const after = recipes.map((r) => (r.id === id ? { ...r, ...patch } : r));
      setRecipes((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      // A logo no recipe uses any more is dropped from the store.
      if (before && !imageIds(after).has(before)) void deleteWatermarkImage(before).catch(() => undefined);
    },
    [recipes],
  );

  return { recipes, active: recipes.find((r) => r.id === activeId) ?? recipes[0], setActive, update };
}
