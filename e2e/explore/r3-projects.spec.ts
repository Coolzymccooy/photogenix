import { test, expect } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, openTool, tool, cellNames, r3shot, browserHead } from './r3-helpers';

test('r3 projects: create, rename, switch, scoped import, reload', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, ['couple-ceremony.jpg', 'portrait-bride.jpg']);
  await expect(page.locator('.pg-cell')).toHaveCount(2, { timeout: 30_000 });
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.projects');
  const projects = tool(page, 'library.projects');
  const rows = () => projects.locator('.pg-list-main').allInnerTexts();
  console.log('OBS initial projects', await rows());

  await projects.getByRole('button', { name: 'New project' }).click();
  const input = projects.getByRole('textbox', { name: 'New project' });
  await input.fill('Smith wedding');
  await input.press('Enter');
  await page.waitForTimeout(300);
  console.log('OBS after create', await rows(), 'active', await projects.locator('.pg-list-row.is-active').innerText().catch(() => 'none'));
  console.log('OBS cells in new project', await page.locator('.pg-cell').count(), 'head', await browserHead(page));
  expect.soft(await page.locator('.pg-cell').count()).toBe(0);

  await dropPhotos(page, ['portrait-glasses.jpg']);
  await expect.soft(page.locator('.pg-cell')).toHaveCount(1, { timeout: 15_000 });
  console.log('OBS cells after import into new project', await cellNames(page));

  // Rename the active project
  await projects.getByRole('button', { name: 'Rename' }).click();
  const ren = projects.getByRole('textbox', { name: 'Rename project' });
  console.log('OBS rename field prefill', await ren.inputValue());
  await ren.fill('Smith & Jones wedding');
  await ren.press('Enter');
  await page.waitForTimeout(200);
  console.log('OBS after rename', await rows());
  expect.soft(await rows()).toContain('Smith & Jones wedding');

  // switch to the first project
  const first = (await rows())[0];
  await projects.locator('.pg-list-main', { hasText: first }).first().click();
  await page.waitForTimeout(300);
  console.log('OBS switched to', first, 'cells', await cellNames(page));
  expect.soft(await page.locator('.pg-cell').count()).toBe(2);

  // Rename prefill after switching: should show the now-active project's name
  await projects.getByRole('button', { name: 'Rename' }).click();
  const pre = await projects.getByRole('textbox', { name: 'Rename project' }).inputValue();
  console.log('OBS rename prefill after switching to', first, '=>', JSON.stringify(pre));
  expect.soft(pre, 'rename field should prefill the active project name').toBe(first);
  await page.keyboard.press('Escape');

  // Empty rename / whitespace
  await projects.locator('.pg-list-main', { hasText: 'Smith & Jones wedding' }).click();
  await page.waitForTimeout(300);
  console.log('OBS back on new project cells', await cellNames(page));
  await page.screenshot({ path: r3shot('projects') });

  await page.waitForTimeout(8000);
  await page.reload();
  await expect(page.locator('.pg-shell')).toBeVisible();
  await page.waitForTimeout(5000);
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.projects');
  console.log('OBS after reload projects', await rows(), 'active', await projects.locator('.pg-list-row.is-active').innerText().catch(() => 'none'), 'cells', await cellNames(page));
  expect.soft(await rows()).toContain('Smith & Jones wedding');
  expect.soft(await page.locator('.pg-cell').count()).toBe(1);
  await projects.locator('.pg-list-main').first().click();
  await page.waitForTimeout(500);
  console.log('OBS after reload first project cells', await cellNames(page));
  expect.soft(await page.locator('.pg-cell').count()).toBe(2);
  await page.screenshot({ path: r3shot('projects-reload') });
  e.dump();
});
