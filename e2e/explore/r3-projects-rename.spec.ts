import { test } from '@playwright/test';
import { openFresh, dropPhotos, gotoTabR3, openTool, tool, r3shot } from './r3-helpers';

test('r3 projects: Rename then Enter without typing', async ({ page }) => {
  await openFresh(page);
  await dropPhotos(page, ['couple-ceremony.jpg']);
  await page.waitForTimeout(1500);
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.projects');
  const p = tool(page, 'library.projects');
  await p.getByRole('button', { name: 'New project' }).click();
  await p.getByRole('textbox', { name: 'New project' }).fill('Jones wedding');
  await p.getByRole('textbox', { name: 'New project' }).press('Enter');
  await page.waitForTimeout(200);
  await p.getByRole('button', { name: 'Rename' }).click();
  await p.getByRole('textbox', { name: 'Rename project' }).press('Enter');
  await page.waitForTimeout(200);
  console.log('OBS projects after Rename+Enter on "Jones wedding"', await p.locator('.pg-list-main').allInnerTexts());
  await page.screenshot({ path: r3shot('projects-rename-enter') });
});
