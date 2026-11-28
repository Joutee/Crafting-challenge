import { expect, test, type Page } from '@playwright/test';

const preferred = [
  ['minecraft:iron_ingot', 'Iron Ingot'],
  ['minecraft:stick', 'Stick'],
  ['minecraft:oak_planks', 'Oak Planks'],
  ['minecraft:coal', 'Coal'],
  ['minecraft:cobblestone', 'Cobblestone'],
  ['minecraft:redstone', 'Redstone Dust'],
  ['minecraft:string', 'String'],
];
const alternates = [
  ['minecraft:iron_block', 'Block of Iron'],
  ['minecraft:bamboo', 'Bamboo'],
  ['minecraft:spruce_planks', 'Spruce Planks'],
  ['minecraft:charcoal', 'Charcoal'],
  ['minecraft:stone', 'Stone'],
  ['minecraft:lapis_lazuli', 'Lapis Lazuli'],
  ['minecraft:white_wool', 'White Wool'],
];

function editorSlots(page: Page) {
  return page.getByRole('list', { name: 'Challenge items' });
}

test('explains when daily and short-term creation limits reset', async ({ page }) => {
  const items = preferred.map(([id, name]) => ({ id, name, iconPath: `/icons/${id.replace(':', '_')}.png` }));
  await page.route('**/api/challenges/generate', route => route.fulfill({ json: { items, totalResults: 1 } }));
  await page.route('**/api/challenges', route => route.fulfill({ status: 429, body: 'Too many requests' }));
  await page.route('**/api/challenges', route => route.fulfill({
    status: 429, json: { code: 'DAILY_CHALLENGE_LIMIT' },
  }), { times: 1 });

  await page.goto('/create');
  const share = page.getByRole('button', { name: 'Create & Share' });
  const alert = page.locator('.toast-stack').getByRole('alert');
  await share.click();
  await expect(alert).toContainText('Players sharing this IP address have reached the daily limit for creating challenges. Try again after midnight UTC.');
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await share.click();
  await expect(alert).toContainText('Too many requests. Wait a minute and try again.');
});

async function generate(page: Page, name: 'Generate Challenge' | 'Reroll') {
  await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
  const response = page.waitForResponse(value => value.url().endsWith('/api/challenges/generate') && value.ok());
  await page.getByRole('button', { name, exact: true }).click();
  const { items, totalResults } = await (await response).json();
  const ids: string[] = items.map((item: { id: string }) => item.id);
  expect(new Set(ids).size).toBe(7);
  const icons = editorSlots(page).locator('img');
  await expect(icons).toHaveCount(7);
  await expect.poll(() => icons.evaluateAll(images =>
    images.every(image => image instanceof HTMLImageElement && image.naturalWidth === 64),
  )).toBe(true);
  await expect(page.getByText(`${totalResults} craftable items`, { exact: true })).toBeVisible();
  return ids;
}

async function choose(page: Page, slot: number, id: string, name: string) {
  await editorSlots(page).getByRole('button').nth(slot).click();
  const picker = page.getByRole('dialog', { name: 'Choose an item' });
  await picker.getByRole('searchbox').fill(id);
  await picker.getByRole('button', { name, exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(editorSlots(page).getByRole('button').nth(slot)).toHaveAttribute('data-item-id', id);
}

test('generates, rerolls and allows replacing every slot with distinct items', async ({ page }) => {
  await page.goto('/create');
  const filledSlots = editorSlots(page).locator('button[data-item-id]');
  await expect(filledSlots).toHaveCount(7);
  await expect(page.getByText(/^\d+ craftable items?$/)).toBeVisible();
  const original = await filledSlots.evaluateAll(slots => slots.map(slot => slot.getAttribute('data-item-id')!));
  expect(new Set(original).size).toBe(7);
  const [editedId, editedName] = [...preferred, ...alternates].find(([id]) => !original.includes(id))!;
  await choose(page, 0, editedId, editedName);
  const rerolled = await generate(page, 'Reroll');
  expect([...rerolled].sort()).not.toEqual([editedId, ...original.slice(1)].sort());

  const picker = page.getByRole('dialog', { name: 'Choose an item' });
  await editorSlots(page).getByRole('button').first().click();
  await picker.getByRole('searchbox').fill(rerolled[1]);
  await expect(picker.getByRole('button', { name: /Already selected/ }).first()).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  const expected = [...rerolled];
  for (let slot = 0; slot < 7; slot++) {
    const [id, name] = [preferred[slot], alternates[slot], ...preferred, ...alternates]
      .find(([id]) => !expected.includes(id))!;
    await choose(page, slot, id, name);
    expected[slot] = id;
  }
  expect(expected.every((id, index) => id !== rerolled[index])).toBe(true);
  await expect(editorSlots(page).getByRole('button')).toHaveCount(7);
  await expect(page.getByText(/^\d+ craftable items?$/)).toBeVisible();
});

test('edits a draft, shares it, crafts in a new context and keeps Daily progress separate', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Daily Crafting Challenge' })).toBeVisible();
  const navigation = page.getByRole('navigation');
  await expect(navigation.getByRole('link', { name: /^Join/ })).toHaveAttribute('href', '/join');
  await navigation.getByRole('link', { name: /^Create/ }).click();
  const generated = await generate(page, 'Generate Challenge');

  const edit = generated.indexOf('minecraft:iron_ingot');
  const slot = edit === 0 ? 1 : 0;
  const [ironId, ironName] = preferred[0];
  const [replacementId, replacementName] = edit < 0 ? [ironId, ironName]
    : [...preferred, ...alternates].find(([id]) => !generated.includes(id))!;
  const preview = page.waitForResponse(value => value.url().endsWith('/api/challenges/preview') && value.ok());
  await choose(page, slot, replacementId, replacementName);
  const { totalResults } = await (await preview).json();
  await expect(page.getByText(`${totalResults} craftable ${totalResults === 1 ? 'item' : 'items'}`)).toBeVisible();

  const request = page.waitForResponse(value => value.url().endsWith('/api/challenges') && value.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create & Share' }).click();
  const response = await request;
  expect(response.status(), await response.text()).toBe(201);
  const created = await response.json();
  await expect(page.getByRole('heading', { name: 'Share Your Challenge' })).toBeVisible();
  await expect(page.getByLabel('Public link')).toHaveValue(created.shareUrl);
  await expect(page.getByRole('link', { name: 'Play Challenge' })).toHaveAttribute('href', `/challenge/${created.id}`);
  await page.getByRole('button', { name: 'Copy Code' }).click();
  await expect(page.getByRole('status')).toContainText('Code copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(created.id);
  await page.getByRole('button', { name: 'Copy Link' }).click();
  await expect(page.getByRole('status')).toContainText('Link copied.');
  const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiedUrl).toBe(created.shareUrl);
  expect(new URL(copiedUrl).origin).toBe(new URL(page.url()).origin);

  const friend = await browser.newContext({ baseURL: new URL(copiedUrl).origin });
  try {
    const game = await friend.newPage();
    await game.goto(copiedUrl);
    await expect(game.getByRole('heading', { name: 'Custom Crafting Challenge' })).toBeVisible();
    await game.reload();
    const supplies = game.getByRole('group', { name: 'Available ingredients' });
    const expectedOffers = generated.map((id, index) => index === slot ? replacementId : id).sort();
    const expectedIcons = expectedOffers.map(id => `/icons/${id.replace(':', '_')}.png`);
    await expect.poll(() => supplies.locator('img').evaluateAll(icons => icons.map(icon => icon.getAttribute('src'))))
      .toEqual(expectedIcons);
    await expect(game.getByLabel(`Discovered 0 of ${totalResults}`)).toBeVisible();
    await supplies.getByRole('button', { name: ironName, exact: true }).click();
    await game.locator('[data-grid-slot="0"]').click();
    await game.getByRole('button', { name: 'Craft Iron Nugget ×9' }).click();
    await expect(game.getByLabel(`Discovered 1 of ${totalResults}`)).toBeVisible();
    await game.goto('/daily');
    await expect(game.getByLabel(/^Discovered 0 of [1-9]\d*$/)).toBeVisible();
    await game.goto('/join');
    await game.getByLabel('Challenge code').fill('z'.repeat(16));
    await game.getByRole('button', { name: 'Join Challenge' }).click();
    await expect(game.getByText('That challenge code was not found.', { exact: true })).toBeVisible();
    await game.getByLabel('Challenge code').fill(created.shareCode);
    await game.getByRole('button', { name: 'Join Challenge' }).click();
    await expect(game).toHaveURL(copiedUrl);
    await expect(game.getByLabel(`Discovered 1 of ${totalResults}`)).toBeVisible();

    await page.getByRole('link', { name: 'Play Challenge' }).click();
    await expect(page.getByLabel(`Discovered 0 of ${totalResults}`)).toBeVisible();
  } finally {
    await friend.close();
  }
});
