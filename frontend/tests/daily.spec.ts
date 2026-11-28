import { expect, test } from '@playwright/test';
import type { Challenge } from '../lib/api';

const sample = [
  ['oak_planks', 'Oak Planks'], ['stick', 'Stick'], ['iron_ingot', 'Iron Ingot'],
  ['string', 'String'], ['coal', 'Coal'], ['cobblestone', 'Cobblestone'], ['redstone', 'Redstone Dust'],
].map(([id, name]) => ({ id: `minecraft:${id}`, name, iconPath: `/icons/minecraft_${id}.png` }));

function daily(date: string, items = sample): Challenge {
  return { id: `daily-${date}`, type: 'daily', title: 'Daily Crafting Challenge',
    date, items, totalResults: 7, hints: [] };
}

test('shows UTC rollover without replacing the old game and loads separate progress on demand', async ({ page }) => {
  const old = daily('2026-12-01');
  const next = daily('2026-12-02', [...sample.slice(1),
    { id: 'minecraft:birch_planks', name: 'Birch Planks', iconPath: '/icons/minecraft_birch_planks.png' }]);
  await page.clock.install({ time: new Date('2026-12-01T23:59:50Z') });
  await page.addInitScript(({ id, item }) => {
    localStorage.setItem(`crafting-challenge:${id}`, JSON.stringify([item]));
  }, { id: old.id, item: sample[1] });

  let requests = 0;
  let response: 'old' | 'unavailable' | 'next' = 'old';
  await page.route('**/api/challenges/daily', route => {
    requests++;
    if (response === 'unavailable') return route.fulfill({ status: 503, json: { message: 'Daily challenge unavailable' } });
    return route.fulfill({ json: response === 'old' ? old : next });
  });

  await page.goto('/daily');
  const ingredients = page.getByRole('group', { name: 'Available ingredients' });
  await expect(page.getByLabel('Discovered 1 of 7')).toBeVisible();
  await expect(ingredients.getByRole('button', { name: 'Oak Planks', exact: true })).toBeVisible();
  await expect(page.locator('.game-heading')).not.toContainText(/December|2026|UTC/);

  const initialRequests = requests;
  await page.clock.fastForward(15_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('New Daily Challenge available', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Discovered 1 of 7')).toBeVisible();
  await expect(ingredients.getByRole('button', { name: 'Oak Planks', exact: true })).toBeVisible();
  expect(requests).toBe(initialRequests);

  const load = page.getByRole('button', { name: 'Load new challenge' });
  response = 'unavailable';
  await load.click();
  await expect(page.getByText('Could not load the new challenge. Try again.')).toBeVisible();
  await expect(page.getByLabel('Discovered 1 of 7')).toBeVisible();
  response = 'next';
  await load.click();
  await expect(ingredients.getByRole('button', { name: 'Birch Planks', exact: true })).toBeVisible();
  await expect(ingredients.getByRole('button', { name: 'Oak Planks', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Discovered 0 of 7')).toBeVisible();
  await expect(page.getByText('New Daily Challenge available', { exact: true })).toBeHidden();
  expect(await page.evaluate(id => JSON.parse(localStorage.getItem(`crafting-challenge:${id}`)!).length, old.id)).toBe(1);
  expect(requests).toBe(initialRequests + 2);
});

test('the final craft celebrates once and the completed header survives a reload', async ({ page }) => {
  const challenge = { ...daily('2026-12-01'), totalResults: 1 };
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  await page.route('**/api/challenges/daily', route => route.fulfill({ json: challenge }));
  await page.route('**/api/crafting/check', route => route.fulfill({
    json: { valid: true, recipeId: 'minecraft:oak_button', result: {
      id: 'minecraft:oak_button', name: 'Oak Button', iconPath: '/icons/minecraft_oak_button.png', count: 1,
    } },
  }));
  await page.goto('/daily');
  const finish = page.getByRole('heading', { name: 'Daily challenge complete!' });
  await expect(page.getByText('How many items can you craft with seven ingredients?')).toBeVisible();
  await expect(finish).toHaveCount(0);
  await page.getByRole('button', { name: 'Oak Planks', exact: true }).click();
  await page.locator('[data-grid-slot="4"]').click();
  await page.clock.setFixedTime(new Date('2026-12-01T12:19:36Z'));
  await page.getByRole('button', { name: 'Craft Oak Button ×1' }).click();
  await expect(finish).toBeVisible();
  await expect(page.locator('.game-heading')).not.toContainText(/December|2026|UTC/);
  await expect(page.getByText('Oak Button was your final discovery.')).toBeVisible();
  await expect(page.locator('.daily-finish')).toContainText('Finished in 00:19:36');
  await page.clock.setFixedTime(new Date('2026-12-01T15:00:00Z'));
  await page.reload();
  await expect(finish).toBeVisible();
  await expect(page.locator('.daily-finish')).toContainText('Finished in 00:19:36');
  await expect(page.locator('.challenge-time')).toContainText('00:19:36');
  await expect(page.getByText('Oak Button was your final discovery.')).toHaveCount(0);
});

test('a daily challenge completed before finish times were recorded has no invented duration', async ({ page }) => {
  const challenge = { ...daily('2026-12-01'), totalResults: 1 };
  await page.addInitScript(({ id, item }) => {
    localStorage.setItem(`crafting-challenge:${id}`, JSON.stringify([item]));
  }, { id: challenge.id, item: sample[0] });
  await page.route('**/api/challenges/daily', route => route.fulfill({ json: challenge }));
  await page.goto('/daily');
  await expect(page.getByRole('heading', { name: 'Daily challenge complete!' })).toBeVisible();
  await expect(page.locator('.challenge-time')).toContainText('Not recorded');
  await expect(page.locator('.daily-finish')).not.toContainText('Finished in');
});
