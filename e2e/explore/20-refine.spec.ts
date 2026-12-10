/** Refine tools: dust and spots, purple fringing, moiré and the focus loupe, on photos painted in the test. */
import { test, expect, type Page } from '@playwright/test';
import { ensureOpen, gotoTab, openApp, valueField } from './helpers';

const W = 900;
const H = 600;
const SPOTS = [
  [250, 180],
  [640, 400],
];

type Scene = 'sky' | 'fringe' | 'cloth' | 'focus';

/** Paints a scene and drops it on the studio as a PNG. */
async function dropScene(page: Page, scene: Scene): Promise<void> {
  await page.evaluate(
    async ({ scene: s, W: w, H: h, SPOTS: spots }) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d')!;
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          let rgb = [0, 0, 0];
          if (s === 'sky') {
            const k = 0.75 + (0.2 * y) / h;
            const dark = spots.reduce((m, [cx, cy]) => Math.max(m, 0.14 * Math.max(0, Math.min(1, (1.25 - Math.hypot(x - cx, y - cy) / 6) / 0.5))), 0);
            rgb = [150, 190, 240].map((c) => c * k * (1 - dark));
          } else if (s === 'fringe') {
            if (y > 450) rgb = [128, 76, 190]; // a purple cloth
            else rgb = x < 450 ? [30, 30, 30] : x < 452 ? [128, 76, 190] : [217, 217, 217];
          } else if (s === 'cloth') {
            const band = 22 * Math.sin(((x + y * 0.5) / w) * 2 * Math.PI * 90);
            rgb = [128 + band, 128 - band * 0.196, 128 - band];
          } else {
            // Every pixel names its place: red the column, green the row, blue the hundreds of each.
            rgb = [x % 100, y % 100, Math.floor(x / 100) * 10 + Math.floor(y / 100)];
          }
          img.data.set([...rgb, 255], (y * w + x) * 4);
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(new File([blob], `${s}.png`, { type: 'image/png' }));
      const target = document.querySelector('.pg-shell')!;
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    { scene, W, H, SPOTS },
  );
  await expect(page.locator('img[alt="Edited photo"]')).toBeVisible({ timeout: 30_000 });
}

const start = async (page: Page, scene: Scene, tool: string) => {
  await page.addInitScript(() => localStorage.setItem('pg.lama.backend', 'wasm'));
  await openApp(page);
  await dropScene(page, scene);
  await gotoTab(page, 'Refine');
  await ensureOpen(page, tool);
};

/** The displayed photo at given pixels. */
const shown = (page: Page, pts: number[][]) =>
  page.evaluate(
    async ({ points, w, h }) => {
      // The preview is swapped for a new one after each edit; wait for one that has loaded.
      const current = () => document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
      while (!(await current().decode().then(() => true, () => false))) await new Promise((r) => setTimeout(r, 50));
      const img = current();
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);
      return points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    { points: pts, w: W, h: H },
  );
const chroma = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);

async function clickPhoto(page: Page, x: number, y: number) {
  const box = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.click(box.x + ((x + 0.5) / W) * box.width, box.y + ((y + 0.5) / H) * box.height);
}

async function setValue(page: Page, param: string, value: string) {
  const field = page.locator(`[data-param-id="${param}"] input[type="text"]`);
  await field.fill(value);
  await field.press('Enter');
}

test('Dust and spots: finds dust, heals it, and clicks add and remove spots', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, 'sky', 'refine.dust');
  const tool = page.locator('[data-tool-id="refine.dust"]');
  const before = (await shown(page, SPOTS)).map((c) => c[1]);
  const beside = (await shown(page, SPOTS.map(([x, y]) => [x + 30, y]))).map((c) => c[1]);
  expect(beside[0] - before[0]).toBeGreaterThan(10);

  await tool.getByRole('button', { name: 'Find dust' }).click();
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(2, { timeout: 30_000 });
  await expect
    .poll(async () => (await shown(page, SPOTS)).every((c, i) => Math.abs(c[1] - beside[i]) < 5), { timeout: 180_000 })
    .toBe(true);
  await expect(tool.getByRole('status')).toHaveText('2 spots', { timeout: 30_000 });
  // Finding again adds nothing new.
  await tool.getByRole('button', { name: 'Find dust' }).click();
  await expect(tool.getByRole('button', { name: 'Find dust' })).toBeEnabled();
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(2);

  // A click on a spot removes it, and the dust comes back.
  const edit = tool.getByRole('button', { name: 'Edit spots' });
  await edit.click();
  await expect(edit).toHaveAttribute('aria-pressed', 'true');
  await clickPhoto(page, SPOTS[0][0], SPOTS[0][1]);
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(1);
  await expect.poll(async () => (await shown(page, SPOTS))[0][1] - before[0], { timeout: 120_000 }).toBeLessThan(4);

  // A click elsewhere adds one; undo and the marks in the panel remove it.
  await clickPhoto(page, 450, 500);
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(1);
  await tool.getByRole('button', { name: 'Remove spot 1' }).click();
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(0);

  // Leaving the tab ends spot editing: clicks on the photo no longer add spots.
  await gotoTab(page, 'Adjust');
  await clickPhoto(page, 450, 500);
  await gotoTab(page, 'Refine');
  await expect(tool.getByRole('button', { name: /^Remove spot/ })).toHaveCount(0);
});

test('Dust and spots: a click lands on the right place in a turned, straightened and cropped photo', async ({ page }) => {
  await start(page, 'sky', 'refine.dust');
  await gotoTab(page, 'Shape');
  await ensureOpen(page, 'shape.rotation');
  await page.getByRole('button', { name: 'Rotate right' }).first().click();
  await setValue(page, 'shape.rotation.angle', '8');
  await expect.poll(() => page.locator('img[alt="Edited photo"]').evaluate((i: HTMLImageElement) => i.naturalHeight > i.naturalWidth)).toBe(true);
  await page.waitForTimeout(500);
  // Where the first spot shows now: the darkest point against its surroundings, near its turned position.
  const at = await page.locator('img[alt="Edited photo"]').evaluate(async (img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [600, 900];
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 600, 900);
    const d = ctx.getImageData(0, 0, 600, 900).data;
    const g = (x: number, y: number) => d[(y * 600 + x) * 4 + 1];
    let best = { x: 0, y: 0, v: 0 };
    for (let y = 60; y < 450; y += 1) for (let x = 60; x < 540; x += 1) {
      const v = (g(x - 25, y) + g(x + 25, y) + g(x, y - 25) + g(x, y + 25)) / 4 - g(x, y);
      if (v > best.v) best = { x, y, v };
    }
    return best;
  });
  await gotoTab(page, 'Refine');
  const tool = page.locator('[data-tool-id="refine.dust"]');
  await tool.getByRole('button', { name: 'Edit spots' }).click();
  const box = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.click(box.x + (at.x / 600) * box.width, box.y + (at.y / 900) * box.height);
  const mark = tool.getByRole('button', { name: 'Remove spot 1' });
  await expect(mark).toHaveCount(1);
  const [left, top] = await mark.evaluate((el: HTMLElement) => [parseFloat(el.style.left), parseFloat(el.style.top)]);
  expect(Math.abs((left / 100) * W - SPOTS[0][0])).toBeLessThan(6);
  expect(Math.abs((top / 100) * H - SPOTS[0][1])).toBeLessThan(6);
});

test('Purple fringing takes the colour out of a thin edge and leaves purple cloth alone', async ({ page }) => {
  await start(page, 'fringe', 'refine.fringing');
  const at = [[451, 200], [450, 530]];
  const before = await shown(page, at);
  expect(chroma(before[0])).toBeGreaterThan(50);
  await setValue(page, 'refine.fringing.purple', '100');
  await expect.poll(async () => chroma((await shown(page, at))[0]), { timeout: 20_000 }).toBeLessThan(chroma(before[0]) * 0.5);
  expect(chroma((await shown(page, at))[1])).toBeGreaterThan(chroma(before[1]) - 6);
  // Reset brings the fringe back.
  await page.getByRole('button', { name: 'Reset Purple fringing' }).click();
  await expect(valueField(page, 'Purple fringing purple')).toHaveValue('0');
  await expect.poll(async () => chroma((await shown(page, at))[0]), { timeout: 20_000 }).toBeGreaterThan(50);
});

test('Moiré takes the colour out of a band pattern', async ({ page }) => {
  await start(page, 'cloth', 'refine.moire');
  const pts = Array.from({ length: 60 }, (_, i) => [200 + i * 3, 300]);
  const colour = async () => (await shown(page, pts)).reduce((t, c) => t + chroma(c), 0) / pts.length;
  const before = await colour();
  expect(before).toBeGreaterThan(15);
  await setValue(page, 'refine.moire.amount', '100');
  await expect.poll(colour, { timeout: 20_000 }).toBeLessThan(before * 0.4);
});

test('Focus loupe shows the photo pixel for pixel under the cursor, and keeps the last click', async ({ page }) => {
  await start(page, 'focus', 'refine.focus-loupe');
  const loupe = page.getByRole('img', { name: 'Focus loupe, 100%' });
  await expect(loupe).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  // Pixels of the loupe at its centre and at an offset from it, as positions in the photo.
  const read = (dx = 0, dy = 0) =>
    loupe.evaluate(
      (c: HTMLCanvasElement, [x, y]) => {
        const d = c.getContext('2d')!.getImageData(Math.floor(c.width / 2) + x, Math.floor(c.height / 2) + y, 1, 1).data;
        return [Math.floor(d[2] / 10) * 100 + d[0], (d[2] % 10) * 100 + d[1]];
      },
      [dx, dy],
    );
  await expect.poll(() => read()).toEqual([450, 300]);

  const box = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  const point = (x: number, y: number) => [box.x + (x / W) * box.width, box.y + (y / H) * box.height] as const;
  await page.mouse.move(...point(200, 150));
  const [cx, cy] = await read();
  expect(Math.abs(cx - 200)).toBeLessThan(3);
  expect(Math.abs(cy - 150)).toBeLessThan(3);
  // One photo pixel is one screen pixel.
  expect(await read(40, 25)).toEqual([cx + 40, cy + 25]);

  await page.mouse.move(...point(700, 420));
  await page.mouse.down();
  await page.mouse.up();
  // The click may change the zoom; the loupe holds the clicked point once the pointer has gone.
  await page.mouse.move(20, 400);
  const [kx, ky] = await read();
  expect(Math.abs(kx - 700)).toBeLessThan(3);
  expect(Math.abs(ky - 420)).toBeLessThan(3);
});

test('Focus loupe turns with the photo', async ({ page }) => {
  await start(page, 'focus', 'refine.focus-loupe');
  const loupe = page.getByRole('img', { name: 'Focus loupe, 100%' });
  await expect(loupe).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await gotoTab(page, 'Shape');
  await ensureOpen(page, 'shape.rotation');
  await page.getByRole('button', { name: 'Rotate right' }).first().click();
  await gotoTab(page, 'Refine');
  await expect(loupe).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  // Turned clockwise, a step right on screen is a step up in the photo.
  const px = await loupe.evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    const at = (x: number) => Array.from(ctx.getImageData(Math.floor(c.width / 2) + x, Math.floor(c.height / 2), 1, 1).data);
    return [at(0), at(30)].map((d) => [Math.floor(d[2] / 10) * 100 + d[0], (d[2] % 10) * 100 + d[1]]);
  });
  expect(px[1][0]).toBe(px[0][0]);
  expect(px[0][1] - px[1][1]).toBe(30);
});

test('the Refine tab has no planned tools left', async ({ page }) => {
  await openApp(page);
  await gotoTab(page, 'Refine');
  await expect(page.locator('.pg-panel-scroll [data-tool-status="planned"]')).toHaveCount(0);
});
