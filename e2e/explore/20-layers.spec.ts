/** Local adjustments, end to end: paint a mask, see only that part change, undo, the overlay, gradients, brushes. */
import { test, expect, type Page } from '@playwright/test';
import { openApp, importPhotos, gotoTab, ensureOpen } from './helpers';

const PHOTO = 'portrait-glasses.jpg';
const tool = (page: Page, id: string) => page.locator(`[data-tool-id="${id}"]`);
const field = (page: Page, id: string) => page.locator(`[data-param-id="${id}"] input[type="text"]`);
const layersTool = (page: Page) => tool(page, 'adjust.layers');
const layerRow = (page: Page, name: string) => layersTool(page).getByRole('button', { name, exact: true });

async function start(page: Page) {
  await openApp(page);
  await importPhotos(page, [PHOTO]);
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.layers');
}

async function typeValue(page: Page, id: string, value: string) {
  await field(page, id).fill(value);
  await field(page, id).press('Enter');
}

/** Mean brightness of a 6% square of the displayed photo round a point (fractions). */
const light = (page: Page, fx: number, fy: number) =>
  page.evaluate(async ([x, y]) => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    await img.decode().catch(() => undefined);
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(x * c.width - 6, y * c.height - 6, 12, 12).data;
    return d.reduce((s, v, i) => (i % 4 < 3 ? s + v : s), 0) / (d.length / 4) / 3;
  }, [fx, fy]);

/** Drags on the photo through points given as fractions of it. */
async function drag(page: Page, pts: readonly (readonly [number, number])[]) {
  const b = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  const at = ([x, y]: readonly [number, number]) => [b.x + x * b.width, b.y + y * b.height] as const;
  await page.mouse.move(...at(pts[0]));
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps: 8 });
  await page.mouse.up();
}

test('painting a mask changes only that area, and undo takes it back', async ({ page }) => {
  await start(page);
  const before = { on: await light(page, 0.2, 0.45), off: await light(page, 0.9, 0.2) };
  await page.keyboard.press('b');
  await expect(page.locator('[data-cursor-tool="brush"]')).toHaveAttribute('aria-pressed', 'true');
  await drag(page, [[0.1, 0.45], [0.3, 0.45]]);
  await expect(layerRow(page, 'Layer 1')).toHaveAttribute('aria-pressed', 'true');
  // A new layer has no effect yet, so its mask shows by itself.
  await expect(page.getByTestId('mask-overlay')).toBeVisible();

  // The ordinary Exposure slider now edits the layer.
  await typeValue(page, 'adjust.exposure.exposure', '1.5');
  await expect.poll(() => light(page, 0.2, 0.45)).toBeGreaterThan(before.on + 15);
  expect(Math.abs((await light(page, 0.9, 0.2)) - before.off)).toBeLessThan(1);
  await expect(page.getByTestId('mask-overlay')).toHaveCount(0);

  // On the photo itself nothing was set; back on the layer the value is there.
  await layerRow(page, 'Photo').click();
  await expect(field(page, 'adjust.exposure.exposure')).toHaveValue('0.00');
  await layerRow(page, 'Layer 1').click();
  await expect(field(page, 'adjust.exposure.exposure')).toHaveValue('+1.50');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => light(page, 0.2, 0.45)).toBeLessThan(before.on + 2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(layerRow(page, 'Layer 1')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('erasing, hiding, opacity, reordering, renaming and deleting', async ({ page }) => {
  await start(page);
  const before = await light(page, 0.2, 0.45);
  await page.keyboard.press('b');
  await drag(page, [[0.08, 0.45], [0.32, 0.45]]);
  await typeValue(page, 'adjust.exposure.exposure', '1.5');
  await expect.poll(() => light(page, 0.2, 0.45)).toBeGreaterThan(before + 15);

  await page.keyboard.press('e');
  await drag(page, [[0.14, 0.45], [0.26, 0.45]]);
  await expect.poll(() => light(page, 0.2, 0.45)).toBeLessThan(before + 8);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => light(page, 0.2, 0.45)).toBeGreaterThan(before + 15);

  await layersTool(page).getByRole('button', { name: 'Show Layer 1' }).click();
  await expect.poll(() => light(page, 0.2, 0.45)).toBeLessThan(before + 2);
  await layersTool(page).getByRole('button', { name: 'Show Layer 1' }).click();
  const full = await expect.poll(() => light(page, 0.2, 0.45)).toBeGreaterThan(before + 15).then(() => light(page, 0.2, 0.45));
  await typeValue(page, 'adjust.layers.opacity', '40');
  await expect.poll(() => light(page, 0.2, 0.45)).toBeLessThan(full - 5);

  await layersTool(page).getByRole('button', { name: 'New layer' }).click();
  await expect(layerRow(page, 'Layer 2')).toHaveAttribute('aria-pressed', 'true');
  const order = () => layersTool(page).locator('[data-layer] .pg-list-main .truncate').allInnerTexts();
  expect(await order()).toEqual(['Layer 2', 'Layer 1']);
  await layersTool(page).getByRole('button', { name: 'Move layer down' }).click();
  await expect.poll(order).toEqual(['Layer 1', 'Layer 2']);
  await layersTool(page).getByRole('button', { name: 'Rename Layer 2' }).click();
  await layersTool(page).getByRole('textbox', { name: 'Rename Layer 2' }).fill('Sky');
  await page.keyboard.press('Enter');
  await expect(layerRow(page, 'Sky')).toHaveAttribute('aria-pressed', 'true');
  await layersTool(page).getByRole('button', { name: 'Delete layer' }).click();
  await expect(layerRow(page, 'Sky')).toHaveCount(0);
  expect(await order()).toEqual(['Layer 1']);
});

test('gradients draw a mask, can be dragged, and the overlay toggles', async ({ page }) => {
  await start(page);
  await page.keyboard.press('l');
  await drag(page, [[0.5, 0.1], [0.5, 0.5]]);
  await expect(layerRow(page, 'Layer 1')).toBeVisible();
  const top = await light(page, 0.9, 0.06);
  const low = await light(page, 0.3, 0.9);
  await typeValue(page, 'adjust.exposure.exposure', '-2');
  await expect.poll(() => light(page, 0.9, 0.06)).toBeLessThan(top - 10);
  expect(Math.abs((await light(page, 0.3, 0.9)) - low)).toBeLessThan(1);
  // Drag the far end down past the bottom patch: it darkens too.
  await drag(page, [[0.5, 0.5], [0.5, 0.99]]);
  await drag(page, [[0.5, 0.1], [0.5, 0.9]]);
  await expect.poll(() => light(page, 0.3, 0.9)).toBeLessThan(low - 5);

  await page.keyboard.press('m');
  await expect(page.getByTestId('mask-overlay')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.getByTestId('mask-overlay')).toHaveCount(0);

  await page.keyboard.press('g');
  await layersTool(page).getByRole('button', { name: 'New layer' }).click();
  await drag(page, [[0.5, 0.5], [0.65, 0.7]]);
  await expect(field(page, 'adjust.layers.feather')).toHaveValue('50');
  await expect(page.locator('[data-grip]')).toHaveCount(3);
  await layersTool(page).getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('[data-grip]')).toHaveCount(0);
});

test('a style brush paints its own adjustment on its own layer', async ({ page }) => {
  await start(page);
  await ensureOpen(page, 'adjust.style-brushes');
  const before = { a: await light(page, 0.2, 0.45), b: await light(page, 0.88, 0.5) };
  await tool(page, 'adjust.style-brushes').getByRole('button', { name: 'Dodge' }).click();
  await drag(page, [[0.1, 0.45], [0.3, 0.45]]);
  await expect(layerRow(page, 'Dodge')).toBeVisible();
  await expect.poll(() => light(page, 0.2, 0.45)).toBeGreaterThan(before.a + 5);
  await tool(page, 'adjust.style-brushes').getByRole('button', { name: 'Burn' }).click();
  await drag(page, [[0.83, 0.5], [0.93, 0.5]]);
  await expect.poll(() => light(page, 0.88, 0.5)).toBeLessThan(before.b - 2);
  // Dodging again goes back to the Dodge layer.
  await tool(page, 'adjust.style-brushes').getByRole('button', { name: 'Dodge' }).click();
  await drag(page, [[0.1, 0.25], [0.2, 0.25]]);
  await expect(layersTool(page).locator('[data-layer]')).toHaveCount(2);

  // A layer's own look can be kept as a brush.
  await typeValue(page, 'adjust.exposure.contrast', '20');
  await tool(page, 'adjust.style-brushes').getByRole('button', { name: 'Save as brush' }).click();
  await page.getByRole('textbox', { name: 'Save layer as brush' }).fill('Glow');
  await page.keyboard.press('Enter');
  await page.reload();
  await gotoTab(page, 'Adjust');
  await expect(tool(page, 'adjust.style-brushes').getByRole('button', { name: 'Glow', exact: true })).toBeVisible();
});

test('layers survive a reload', async ({ page }) => {
  await start(page);
  await page.keyboard.press('b');
  await drag(page, [[0.1, 0.45], [0.3, 0.45]]);
  await expect(layerRow(page, 'Layer 1')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('img[alt="Edited photo"]')).toBeVisible({ timeout: 30_000 });
  await gotoTab(page, 'Adjust');
  await expect(layerRow(page, 'Layer 1')).toBeVisible();
});

test('the mask lands where it was painted on a turned, cropped photo', async ({ page }) => {
  await start(page);
  await gotoTab(page, 'Shape');
  await ensureOpen(page, 'shape.rotation');
  await tool(page, 'shape.rotation').getByRole('button', { name: /right|clockwise/i }).first().click();
  await typeValue(page, 'shape.rotation.angle', '8');
  await gotoTab(page, 'Adjust');
  await page.waitForTimeout(1500);
  const spots = [[0.3, 0.35], [0.7, 0.7]] as const;
  const before = await Promise.all(spots.map(([x, y]) => light(page, x, y)));
  await page.keyboard.press('b');
  await drag(page, [[0.27, 0.35], [0.33, 0.35]]);
  await typeValue(page, 'adjust.exposure.exposure', '2');
  await expect.poll(() => light(page, ...spots[0])).toBeGreaterThan(before[0] + 10);
  expect(Math.abs((await light(page, ...spots[1])) - before[1])).toBeLessThan(1);
});

test('the colour picker samples the photo, sets neutral and masks the colour', async ({ page }) => {
  await start(page);
  await page.keyboard.press('i');
  const b = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.45);
  const sample = layersTool(page).getByRole('group', { name: 'Colour sample' });
  await expect(sample).toContainText(/\d+ \d+ \d+/);
  await sample.getByRole('button', { name: 'Mask colour' }).click();
  await expect(layerRow(page, 'Layer 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page, 'adjust.layers.colour_reach')).toHaveValue('30');
  const [hit, miss] = [await light(page, 0.5, 0.45), await light(page, 0.03, 0.5)];
  await typeValue(page, 'adjust.exposure.exposure', '1.5');
  await expect.poll(() => light(page, 0.5, 0.45)).toBeGreaterThan(hit + 5);
  expect(Math.abs((await light(page, 0.03, 0.5)) - miss)).toBeLessThan(12);
  // Neutral sets the photo's white balance, not the layer's.
  await sample.getByRole('button', { name: 'Set neutral' }).click();
  await layerRow(page, 'Photo').click();
  await expect(field(page, 'adjust.white_balance.kelvin')).not.toHaveValue('5500');
});

test('two keystone guides set the keystone', async ({ page }) => {
  await start(page);
  await page.keyboard.press('k');
  await expect(page.locator('.pg-panel-title > span').first()).toHaveText('Shape');
  await drag(page, [[0.2, 0.9], [0.26, 0.1]]);
  await expect(page.getByTestId('mask-surface').locator('.pg-mask-line')).not.toHaveCount(0);
  await drag(page, [[0.8, 0.9], [0.74, 0.1]]);
  await expect(field(page, 'shape.keystone.vertical')).not.toHaveValue('0');
  await expect(field(page, 'shape.keystone.horizontal')).toHaveValue('0');
  await expect(field(page, 'shape.rotation.angle')).toHaveValue(/^[+-]?0\.\d$/);
});
