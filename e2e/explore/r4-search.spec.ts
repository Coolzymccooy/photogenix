/**
 * Release 4 plain-language search. Gemini is stubbed in the browser (the real endpoint is unit tested), so this runs
 * offline and without quota: Describe fills descriptions, then the browser search matches phrases word by word.
 */
import { test, expect, type Route } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, tool, gotoTabR3 } from './r3-helpers';

const FILES = ['a-ceremony.jpg', 'b-bride.jpg', 'c-glasses.jpg'];
const ASSET: Record<string, string> = { 'a-ceremony.jpg': 'couple-ceremony.jpg', 'b-bride.jpg': 'portrait-bride.jpg', 'c-glasses.jpg': 'portrait-glasses.jpg' };

/** Stub answers by request order (each photo is described once). */
const ANSWERS = [
  { description: 'Couple exchanging rings at an outdoor ceremony.', tags: ['couple', 'rings', 'ceremony', 'outside'] },
  { description: 'Bride laughing in a garden at golden hour.', tags: ['bride', 'laughing', 'garden', 'outdoors', 'outside'] },
  { description: 'Man in glasses smiling in a studio portrait.', tags: ['man', 'glasses', 'studio', 'portrait'] },
];

test('r4 smart search: describe photos, then search in plain language', async ({ page }, info) => {
  const e = collectErrors(page, info);
  let calls = 0;
  await page.route('**/api/ai/describe-image', async (route: Route) => {
    const body = route.request().postDataJSON() as { imageBase64?: string };
    expect(body.imageBase64?.length ?? 0).toBeGreaterThan(100);
    const answer = ANSWERS[calls % ANSWERS.length];
    calls += 1;
    await route.fulfill({ json: { ok: true, data: answer } });
  });

  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });

  await gotoTabR3(page, 'Library');
  const smart = tool(page, 'library.smart-search');
  await smart.scrollIntoViewIfNeeded();
  if ((await smart.getByRole('button', { name: /^Describe/ }).count()) === 0) await smart.locator('button').first().click();
  await expect(smart.getByLabel('Photos described')).toHaveText('0 of 3');
  // Nothing is sent before the user presses Describe.
  expect(calls).toBe(0);

  // With the browser filtered, only the photos it shows are described.
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search photos' }).fill('b-bride');
  await expect(page.locator('.pg-cell')).toHaveCount(1);
  await smart.getByRole('button', { name: 'Describe 1' }).click();
  await expect(smart.getByLabel('Photos described')).toHaveText('1 of 1', { timeout: 15_000 });
  expect(calls).toBe(1);
  await page.getByRole('button', { name: 'Clear search' }).click();

  await smart.getByRole('button', { name: 'Describe 2' }).click();
  await expect(smart.getByLabel('Photos described')).toHaveText('3 of 3', { timeout: 15_000 });
  await expect(smart.getByRole('button', { name: 'Describe 0' })).toBeDisabled();
  expect(calls).toBe(3);

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search photos' });
  const cells = page.locator('.pg-cell');

  await search.fill('photos of something outside');
  await expect(cells).toHaveCount(2);
  await search.fill('laughing bride');
  await expect(cells).toHaveCount(1);
  await search.fill('glasses studio');
  await expect(cells).toHaveCount(1);
  await search.fill('bride at night');
  await expect(cells).toHaveCount(0);
  await search.fill('');
  await expect(cells).toHaveCount(3);

  e.dump();
  expect(e.errs.filter((x) => !x.includes('XNNPACK'))).toEqual([]);
});

test('r4 smart search: an exhausted Gemini quota is reported and stops describing', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/ai/describe-image', async (route: Route) => {
    calls += 1;
    await route.fulfill({ status: 429, json: { ok: false, error: 'AI_QUOTA_EXCEEDED' } });
  });
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await gotoTabR3(page, 'Library');
  const smart = tool(page, 'library.smart-search');
  await smart.scrollIntoViewIfNeeded();
  if ((await smart.getByRole('button', { name: /^Describe/ }).count()) === 0) await smart.locator('button').first().click();
  await smart.getByRole('button', { name: 'Describe 3' }).click();
  await expect(smart.getByRole('alert')).toHaveText('Gemini quota used up');
  await expect(smart.getByRole('button', { name: 'Describe 3' })).toBeEnabled();
  // Two workers start together; neither starts another photo after the failure.
  expect(calls).toBeLessThanOrEqual(2);
});
