/** Release 4 Adjust tools, driven as a photographer would: Levels, Curve, Colour editor, Colour balance, B&W, Auto. */
import { test, expect, type Page } from '@playwright/test';
import { openApp, importPhotos, gotoTab, ensureOpen, imageStats, waitImageChange } from './helpers';

const tool = (page: Page, id: string) => page.locator(`[data-tool-id="${id}"]`);

async function typeValue(page: Page, paramId: string, value: string) {
  const field = page.locator(`[data-param-id="${paramId}"] input[type="text"]`);
  await field.click();
  await field.fill(value);
  await field.press('Enter');
}

/** Largest gap between channels across the displayed photo: 0 for a grey image. */
const colourSpread = (page: Page) =>
  page.evaluate(() => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 48, 48);
    const d = ctx.getImageData(0, 0, 48, 48).data;
    let max = 0;
    for (let i = 0; i < d.length; i += 4) max = Math.max(max, Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2]));
    return max;
  });

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-glasses.jpg']);
  await gotoTab(page, 'Adjust');
  await page.waitForTimeout(1200);
});

test('the Adjust tab has no planned tools left except layers and brushes', async ({ page }) => {
  for (const id of ['adjust.levels', 'adjust.curve', 'adjust.colour-editor', 'adjust.colour-balance', 'adjust.black-white', 'adjust.auto']) {
    await expect(tool(page, id)).toHaveAttribute('data-tool-status', 'ready');
  }
  const planned = await page.locator('.pg-panel-scroll [data-tool-status="planned"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool-id')));
  expect(planned.sort()).toEqual(['adjust.layers', 'adjust.style-brushes']);
});

test('levels: raising the input black point darkens the photo, and reset brings it back', async ({ page }) => {
  await ensureOpen(page, 'adjust.levels');
  const base = await imageStats(page);
  await typeValue(page, 'adjust.levels.in_black', '60');
  const after = await waitImageChange(page, base);
  expect(after.changed).toBe(true);
  expect(after.now.r + after.now.g + after.now.b).toBeLessThan(base.r + base.g + base.b);
  await tool(page, 'adjust.levels').getByRole('button', { name: 'Reset Levels' }).click();
  await expect(page.locator('[data-param-id="adjust.levels.in_black"] input[type="text"]')).toHaveValue('0');
});

test('curve: click adds a point that brightens, arrows move it, Delete removes it, undo restores it', async ({ page }) => {
  await ensureOpen(page, 'adjust.curve');
  const svg = tool(page, 'adjust.curve').locator('svg.pg-curve');
  await expect(svg.locator('circle')).toHaveCount(2);
  const box = (await svg.boundingBox())!;
  const base = await imageStats(page);
  // Input 128, output about 180: a brighter midtone.
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * (1 - 0.7));
  await expect(svg.locator('circle')).toHaveCount(3);
  const brighter = await waitImageChange(page, base);
  expect(brighter.changed).toBe(true);
  expect(brighter.now.r + brighter.now.g + brighter.now.b).toBeGreaterThan(base.r + base.g + base.b);

  const point = svg.getByRole('button', { name: /^Point 2:/ });
  const label = await point.getAttribute('aria-label');
  await point.focus();
  await page.keyboard.press('Shift+ArrowUp');
  await expect(point).not.toHaveAttribute('aria-label', label!);

  await page.keyboard.press('Delete');
  await expect(svg.locator('circle')).toHaveCount(2);
  // The key stays with the curve: the photo is still there.
  await expect(page.locator('.pg-cell')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(svg.locator('circle')).toHaveCount(3);
});

test('curve: a red channel curve warms the photo', async ({ page }) => {
  await ensureOpen(page, 'adjust.curve');
  const body = tool(page, 'adjust.curve');
  await body.getByRole('group', { name: 'Curve channel' }).getByRole('button', { name: 'Red' }).click();
  const box = (await body.locator('svg.pg-curve').boundingBox())!;
  const base = await imageStats(page);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * (1 - 0.65));
  const after = await waitImageChange(page, base);
  expect(after.now.r - base.r).toBeGreaterThan(5);
  expect(Math.abs(after.now.b - base.b)).toBeLessThan(2);
});

test('colour editor: orange saturation -100 takes the colour out of skin', async ({ page }) => {
  await ensureOpen(page, 'adjust.colour-editor');
  const body = tool(page, 'adjust.colour-editor');
  await body.getByRole('button', { name: 'Orange' }).click();
  await expect(body.getByRole('button', { name: 'Orange' })).toHaveAttribute('aria-pressed', 'true');
  const before = await colourSpread(page);
  const base = await imageStats(page);
  await typeValue(page, 'adjust.colour_editor.orange.saturation', '-100');
  await waitImageChange(page, base);
  expect(await colourSpread(page)).toBeLessThan(before);
  await expect(body.getByRole('button', { name: 'Orange' })).toHaveClass(/is-edited/);
});

test('colour balance: a blue shadow tint makes the photo cooler', async ({ page }) => {
  await ensureOpen(page, 'adjust.colour-balance');
  const base = await imageStats(page);
  await typeValue(page, 'adjust.colour_balance.shadow_hue', '220');
  await typeValue(page, 'adjust.colour_balance.shadow_amount', '80');
  const after = await waitImageChange(page, base);
  expect(after.now.b - after.now.r).toBeGreaterThan(base.b - base.r);
});

test('black and white: enabling makes the photo grey; colour sliders wait until then', async ({ page }) => {
  await ensureOpen(page, 'adjust.black-white');
  const body = tool(page, 'adjust.black-white');
  await expect(page.locator('[data-param-id="adjust.black_white.red"] input[type="range"]')).toBeDisabled();
  const base = await imageStats(page);
  await body.getByRole('switch', { name: 'Enable' }).check();
  await waitImageChange(page, base);
  expect(await colourSpread(page)).toBeLessThanOrEqual(3);
  const grey = await imageStats(page);
  await typeValue(page, 'adjust.black_white.red', '80');
  const lighter = await waitImageChange(page, grey);
  expect(lighter.changed).toBe(true);
  expect(await colourSpread(page)).toBeLessThanOrEqual(3);
});

test('auto adjust: sets white balance, exposure and levels, and is one undo step', async ({ page }) => {
  await ensureOpen(page, 'adjust.auto');
  await ensureOpen(page, 'adjust.exposure');
  await ensureOpen(page, 'adjust.white-balance');
  const kelvin = page.locator('[data-param-id="adjust.white_balance.kelvin"] input[type="text"]');
  const exposure = page.locator('[data-param-id="adjust.exposure.exposure"] input[type="text"]');
  await typeValue(page, 'adjust.exposure.exposure', '-1.5');
  await expect(exposure).toHaveValue('-1.50');
  await tool(page, 'adjust.auto').locator('.pg-tool-body').getByRole('button', { name: 'Apply' }).click();
  await expect(exposure).not.toHaveValue('-1.50');
  const auto = { kelvin: await kelvin.inputValue(), exposure: await exposure.inputValue() };
  // Pressing again measures from the same reset start, so nothing moves.
  await tool(page, 'adjust.auto').locator('.pg-tool-body').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  expect({ kelvin: await kelvin.inputValue(), exposure: await exposure.inputValue() }).toEqual(auto);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(exposure).toHaveValue('-1.50');
});
