import { expect, test } from '@playwright/test';
import type { Challenge } from '../lib/api';

const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://130.61.226.64';
let dailyFixture: Challenge;

test.beforeAll(async ({ request }) => {
  const items = ['oak_planks', 'stick', 'iron_ingot', 'string', 'coal', 'cobblestone', 'redstone'];
  const created = await request.post(`${api}/api/challenges`, { data: { items: items.map(id => `minecraft:${id}`) } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const response = await request.get(`${api}/api/challenges/${id}`);
  expect(response.ok()).toBe(true);
  dailyFixture = { ...await response.json(), type: 'daily', title: 'Daily Crafting Challenge',
    date: new Date().toISOString().slice(0, 10) };
});

test.beforeEach(async ({ context }) => {
  // Keep recipe-specific playback stable while validating the grid against the real API.
  await context.route('**/api/challenges/daily', route => route.fulfill({ json: dailyFixture }));
});

test('crafts, confirms, deduplicates and restores a discovery', async ({ page, isMobile }) => {
  await page.goto('/daily');
  await expect(page.getByRole('heading', { name: 'Daily Crafting Challenge' })).toBeVisible();
  const supplies = page.getByRole('group', { name: 'Available ingredients' });
  const slots = page.getByRole('group', { name: 'Crafting grid' }).getByRole('button');
  await expect(supplies.getByRole('button')).toHaveCount(7);
  await expect.poll(() => supplies.locator('img').evaluateAll(images =>
    images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth === 64),
  )).toBe(true);

  const iron = supplies.getByRole('button', { name: 'Iron Ingot' });
  if (isMobile) {
    await iron.tap();
    for (const slot of [0, 1, 2]) await slots.nth(slot).tap();
  } else {
    for (const slot of [0, 1, 2]) await iron.dragTo(slots.nth(slot));
  }
  await supplies.getByRole('button', { name: 'Stick', exact: true }).click();
  await slots.nth(4).click();
  await slots.nth(7).click();

  const craft = page.getByRole('button', { name: 'Craft Iron Pickaxe ×1' });
  await expect(craft).toBeEnabled();
  await expect(page.getByLabel('Discovered 0 of 65')).toBeVisible();
  const workbench = page.getByRole('region', { name: 'Crafting Table' });
  const hints = workbench.locator('details').filter({ has: page.getByText('Hints', { exact: true }) });
  const toggle = hints.locator('summary');
  const pickaxe = hints.locator('img[src="/icons/minecraft_iron_pickaxe.png"]');
  await expect(pickaxe).toBeHidden();
  await toggle.click();
  await expect(hints.locator('img')).toHaveCount(65);
  await expect(pickaxe).toBeVisible();
  await expect(pickaxe).toHaveCSS('filter', /brightness\(0\)/);
  await craft.click();
  const emptySlots = page.getByRole('button', { name: /^Slot \d+ – empty$/ });
  const emptyOutput = page.getByRole('button', { name: 'Crafting result' });
  await expect(emptySlots).toHaveCount(9);
  await expect(emptyOutput).toBeDisabled();

  await iron.click();
  for (const slot of [0, 1, 2]) await slots.nth(slot).click();
  await supplies.getByRole('button', { name: 'Stick', exact: true }).click();
  for (const slot of [4, 7]) await slots.nth(slot).click();
  await craft.click();
  await expect(emptySlots).toHaveCount(9);
  await expect(emptyOutput).toBeDisabled();
  await expect(page.getByText('You already crafted Iron Pickaxe.', { exact: true })).toBeVisible();
  await expect(hints.locator('img')).toHaveCount(64);
  await expect(pickaxe).toHaveCount(0);
  await toggle.click();
  const discoveries = page.getByRole('complementary');
  await expect(discoveries.getByRole('listitem')).toHaveCount(1);
  await expect(discoveries.getByText('Iron Pickaxe', { exact: true })).toBeVisible();
  await expect.poll(() => discoveries.getByRole('listitem').locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(64);
  await expect(page.getByLabel('Discovered 1 of 65')).toBeVisible();

  await page.reload();
  await toggle.click();
  await expect(hints.locator('img')).toHaveCount(64);
  await expect(pickaxe).toHaveCount(0);
  await toggle.click();
  await expect(discoveries.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByLabel('Discovered 1 of 65')).toBeVisible();
});

test('automatically crafts only undiscovered results when enabled', async ({ page }) => {
  await page.goto('/daily');
  const auto = page.getByRole('checkbox', { name: 'Auto-craft new items' });
  const slot = page.locator('[data-grid-slot="0"]');
  const iron = page.getByRole('button', { name: 'Iron Ingot', exact: true });
  const nuggets = page.getByRole('button', { name: 'Craft Iron Nugget ×9' });
  const discoveries = page.getByRole('complementary').getByRole('listitem');
  await expect(auto).not.toBeChecked();
  await iron.click();
  await slot.click();
  await expect(nuggets).toBeEnabled();
  await auto.check();
  await expect(discoveries).toHaveText(['Iron Nugget']);
  await expect(page.getByRole('button', { name: /^Slot \d+ – empty$/ })).toHaveCount(9);

  await iron.click();
  await slot.click();
  await expect(nuggets).toBeEnabled();
  await nuggets.click();
  await expect(page.getByText('You already crafted Iron Nugget.')).toBeVisible();
  await expect(discoveries).toHaveCount(1);

  await page.getByRole('button', { name: 'Oak Planks', exact: true }).click();
  await slot.click();
  await expect(discoveries).toHaveText(['Iron Nugget', 'Oak Button']);
  await expect(slot).toHaveAccessibleName('Slot 1 – empty');

  await auto.uncheck();
  await page.getByRole('button', { name: 'String', exact: true }).click();
  for (const index of [0, 1, 3, 4]) await page.locator(`[data-grid-slot="${index}"]`).click();
  await expect(page.getByRole('button', { name: 'Craft White Wool ×1' })).toBeEnabled();
  await expect(discoveries).toHaveCount(2);
});

test('moves, swaps and empties grid slots by clicking', async ({ page }) => {
  await page.goto('/daily');
  const supplies = page.getByRole('group', { name: 'Available ingredients' });
  const slots = page.getByRole('group', { name: 'Crafting grid' }).getByRole('button');
  await supplies.getByRole('button', { name: 'Iron Ingot' }).click();
  await slots.nth(0).click();
  const stick = supplies.getByRole('button', { name: 'Stick', exact: true });
  await stick.click();
  await slots.nth(1).click();
  await stick.click();
  await slots.nth(0).click();
  await slots.nth(1).click();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – Stick');
  await expect(slots.nth(1)).toHaveAccessibleName('Slot 2 – Iron Ingot');
  await slots.nth(0).click();
  await slots.nth(2).click();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – empty');
  await expect(slots.nth(2)).toHaveAccessibleName('Slot 3 – Stick');
  await slots.nth(2).click();
  await slots.nth(2).click();
  await expect(slots.nth(2)).toHaveAccessibleName('Slot 3 – empty');
});

test('paints slots with Shift only while dragging a material', async ({ page }) => {
  await page.goto('/daily');
  const stick = page.getByRole('button', { name: 'Stick', exact: true });
  const slots = page.getByRole('group', { name: 'Crafting grid' }).getByRole('button');

  await stick.click();
  await page.keyboard.down('Shift');
  for (const index of [0, 1, 0]) await slots.nth(index).hover();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – empty');
  await expect(slots.nth(1)).toHaveAccessibleName('Slot 2 – empty');
  await page.keyboard.up('Shift');
  await slots.nth(0).click();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – Stick');
  await slots.nth(2).hover();
  await expect(slots.nth(2)).toHaveAccessibleName('Slot 3 – empty');

  const iron = page.getByRole('button', { name: 'Iron Ingot', exact: true });
  await iron.hover();
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await slots.nth(0).hover();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – Stick');
  await slots.nth(1).hover();
  await slots.nth(2).hover();
  await slots.nth(0).hover();
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – Stick');
  for (const index of [1, 2]) {
    await expect(slots.nth(index)).toHaveAccessibleName(`Slot ${index + 1} – Iron Ingot`);
  }
});

test('paints during a held mouse drag when Shift is pressed mid-drag', async ({ page }) => {
  await page.goto('/daily');
  const iron = page.getByRole('button', { name: 'Iron Ingot', exact: true });
  const slots = page.getByRole('group', { name: 'Crafting grid' }).getByRole('button');
  await slots.nth(0).evaluate(slot => slot.scrollIntoView({ block: 'start' }));
  await iron.hover();
  const firstSlot = (await slots.nth(0).boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(firstSlot.x + firstSlot.width / 2, firstSlot.y + firstSlot.height / 2, { steps: 4 });
  await expect(page.locator('.drag-preview img')).toBeVisible();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – empty');

  await page.keyboard.down('Shift');
  await slots.nth(1).hover();
  await expect(slots.nth(1)).toHaveAccessibleName('Slot 2 – Iron Ingot');
  await slots.nth(2).hover();
  await expect(slots.nth(2)).toHaveAccessibleName('Slot 3 – Iron Ingot');
  await page.keyboard.up('Shift');
  await slots.nth(5).hover();
  await page.mouse.up();
  await expect(slots.nth(5)).toHaveAccessibleName('Slot 6 – empty');
  await expect(page.locator('.drag-preview')).toHaveCount(0);
});

test('Shift-click removes an occupied slot and Shift-drag from it paints', async ({ page }) => {
  await page.goto('/daily');
  const slots = page.getByRole('group', { name: 'Crafting grid' }).getByRole('button');
  await page.getByRole('button', { name: 'Stick', exact: true }).click();
  await slots.nth(0).click();
  await page.getByRole('button', { name: 'Iron Ingot', exact: true }).click();
  await page.keyboard.down('Shift');
  await slots.nth(0).hover();
  await page.mouse.down();
  await slots.nth(1).hover();
  await page.mouse.up();
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – Stick');
  await expect(slots.nth(1)).toHaveAccessibleName('Slot 2 – Stick');
  await page.keyboard.up('Shift');

  await page.getByRole('button', { name: 'Iron Ingot', exact: true }).click();
  await slots.nth(0).click({ modifiers: ['Shift'] });
  await expect(slots.nth(0)).toHaveAccessibleName('Slot 1 – empty');
  await expect(slots.nth(1)).toHaveAccessibleName('Slot 2 – Stick');
});

test('times the challenge from first open, including time spent with the page closed', async ({ page, context }) => {
  const start = Date.UTC(2026, 10, 28, 12);
  await page.clock.setFixedTime(start);
  await page.goto('/daily');
  const timer = page.getByRole('timer', { name: 'Time since opening the challenge' });
  await expect(timer).toHaveText('00:00:00');
  await page.clock.setFixedTime(start + 3_000);
  await expect(timer).toHaveText('00:00:03');
  await page.close();

  const reopened = await context.newPage();
  await reopened.clock.setFixedTime(start + 3_725_000);
  await reopened.goto('/daily');
  await expect(reopened.getByRole('timer', { name: 'Time since opening the challenge' })).toHaveText('01:02:05');
});
