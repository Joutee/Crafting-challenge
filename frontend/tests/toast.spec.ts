import { expect, test } from '@playwright/test';

test('join errors can be dismissed and shown again', async ({ page }) => {
  await page.goto('/join');
  await page.getByLabel('Challenge code').fill('bad');
  const submit = page.getByRole('button', { name: 'Join Challenge' });
  await submit.click();
  const error = page.locator('.toast-stack').getByRole('alert');
  await expect(error).toContainText('That challenge code was not found.');
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
  await dismiss.focus();
  await dismiss.press('Enter');
  await expect(error).toHaveCount(0);
  await submit.click();
  await expect(error).toBeVisible();
});

test('an item search failure stays accessible inside the open dialog', async ({ page }) => {
  await page.goto('/create');
  await page.getByRole('button', { name: /^Replace / }).first().click();
  const dialog = page.getByRole('dialog');
  await page.route('**/api/items/search?q=failed-search', route => route.fulfill({ status: 503, json: {} }));
  await dialog.getByRole('searchbox').fill('failed-search');
  await expect(dialog.getByRole('alert')).toContainText('Item search failed');
  await dialog.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog).toBeVisible();
});
