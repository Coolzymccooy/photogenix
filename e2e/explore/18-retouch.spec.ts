/** Release 5 per-face retouch, end to end: find faces, pick one or all, and retouch skin, eyes and teeth. */
import { test, expect, type Page } from '@playwright/test';
import { openApp, importPhotos, gotoTab, ensureOpen } from './helpers';

const tool = (page: Page, id: string) => page.locator(`[data-tool-id="${id}"]`);
const field = (page: Page, id: string) => page.locator(`[data-param-id="${id}"] input[type="text"]`);
const range = (page: Page, id: string) => page.locator(`[data-param-id="${id}"] input[type="range"]`);

async function typeValue(page: Page, id: string, value: string) {
  await field(page, id).click();
  await field(page, id).fill(value);
  await field(page, id).press('Enter');
  await expect(range(page, id)).toHaveValue(value);
}

async function openRetouch(page: Page, photo: string) {
  await openApp(page);
  await importPhotos(page, [photo]);
  await gotoTab(page, 'Retouch');
  for (const id of ['retouch.faces', 'retouch.face-skin', 'retouch.eyes', 'retouch.teeth']) await ensureOpen(page, id);
}

/** Grey values of a patch of the displayed photo (normalised box), on a 200 px copy. */
const pixels = (page: Page, box: [number, number, number, number]) =>
  page.evaluate(([x, y, w, h]) => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(Math.round(x * c.width), Math.round(y * c.height), Math.max(1, Math.round(w * c.width)), Math.max(1, Math.round(h * c.height))).data;
    const out: number[] = [];
    for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    return out;
  }, box);
const meanDiff = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

/** Mean brightness of a patch of the displayed photo (normalised box), on a 200 px copy. */
const patch = (page: Page, box: [number, number, number, number]) =>
  page.evaluate(([x, y, w, h]) => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(Math.round(x * c.width), Math.round(y * c.height), Math.max(1, Math.round(w * c.width)), Math.max(1, Math.round(h * c.height))).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4) / 3;
  }, box);

test('finds the face in a portrait on its own and retouches only the face', async ({ page }) => {
  await openRetouch(page, 'portrait-glasses.jpg');
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toHaveAttribute('aria-pressed', 'true');

  const corner = await patch(page, [0.02, 0.05, 0.1, 0.2]);
  // The face in this portrait sits near the middle of the frame.
  const faceBox: [number, number, number, number] = [0.42, 0.25, 0.16, 0.3];
  const before = await pixels(page, faceBox);
  await typeValue(page, 'retouch.face_skin.smooth', '80');
  await typeValue(page, 'retouch.face_skin.under_eye', '60');
  await typeValue(page, 'retouch.eyes.whites', '50');
  await typeValue(page, 'retouch.eyes.iris', '50');
  await typeValue(page, 'retouch.teeth.whiten', '60');
  await expect.poll(async () => meanDiff(await pixels(page, faceBox), before), { timeout: 10_000 }).toBeGreaterThan(0.5);
  expect(Math.abs((await patch(page, [0.02, 0.05, 0.1, 0.2])) - corner)).toBeLessThan(0.5);

  // One undo step per slider; reset puts a tool back to 0.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(range(page, 'retouch.teeth.whiten')).toHaveValue('0');
  await tool(page, 'retouch.face-skin').getByRole('button', { name: 'Reset Face skin' }).click();
  await expect(range(page, 'retouch.face_skin.smooth')).toHaveValue('0');
  await expect(range(page, 'retouch.eyes.whites')).toHaveValue('50');
});

test('a group photo lists each face; All edits every face, a single face only itself', async ({ page }) => {
  await openRetouch(page, 'couple-ceremony.jpg');
  const faces = tool(page, 'retouch.faces');
  await expect(faces.getByRole('button', { name: 'Face 2' })).toBeVisible({ timeout: 30_000 });
  await faces.getByRole('button', { name: 'All' }).click();
  await typeValue(page, 'retouch.face_skin.smooth', '60');
  await faces.getByRole('button', { name: 'Face 2' }).click();
  await expect(range(page, 'retouch.face_skin.smooth')).toHaveValue('60');
  await typeValue(page, 'retouch.face_skin.smooth', '20');
  await faces.getByRole('button', { name: 'Face 1' }).click();
  await expect(range(page, 'retouch.face_skin.smooth')).toHaveValue('60');
});

test('retouch sliders wait for a face, and finding again keeps the photo', async ({ page }) => {
  await openRetouch(page, 'portrait-bride.jpg');
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });
  await tool(page, 'retouch.faces').getByRole('button', { name: 'Find again' }).click();
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });
  await expect(range(page, 'retouch.face_skin.smooth')).toBeEnabled();
  await expect(page.locator('.pg-cell')).toHaveCount(1);
});

test('an edit made while faces are being found is kept, with its own undo step (Codex P1 on #14)', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  await gotoTab(page, 'Retouch');
  await ensureOpen(page, 'retouch.faces'); // starts finding faces
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const exposure = page.locator('[data-param-id="adjust.exposure.exposure"] input[type="text"]');
  await exposure.fill('1.25');
  await exposure.press('Enter');
  await expect(exposure).toHaveValue('+1.25');
  await gotoTab(page, 'Retouch');
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });
  await gotoTab(page, 'Adjust');
  await expect(exposure).toHaveValue('+1.25');
  // Each is its own undo step (in whichever order they landed): one Undo removes exactly one of them.
  await page.getByRole('button', { name: 'Undo' }).click();
  await gotoTab(page, 'Retouch');
  const facesLeft = await tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' }).count();
  await gotoTab(page, 'Adjust');
  const exposureLeft = (await exposure.inputValue()) === '+1.25';
  expect(Number(facesLeft > 0) + Number(exposureLeft)).toBe(1);
});

test('Skin tone Even can be set for a detected face and undone', async ({ page }) => {
  await openRetouch(page, 'portrait-bride.jpg');
  await expect(tool(page, 'retouch.faces').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });
  await ensureOpen(page, 'retouch.skin-tone');
  const id = 'retouch.skin_tone.even';
  await typeValue(page, id, '70');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(range(page, id)).toHaveValue('0');
});
