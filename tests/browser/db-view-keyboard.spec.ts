import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

async function setup(page: Page, readonly = false) {
  await openFixture(page);
  return page.evaluate(readonly => {
    const editor = window.__editor!;
    editor.setDoc(JSON.stringify({
      id: 'note',
      blocks: [{
        id: 'db', type: 'database', props: { database: {
          variant: 'database', columns: [{ id: 'c', type: 'text', name: 'Name' }],
          rows: [{ id: 'r', cells: { c: { text: 'One' } } }],
          views: [
            { id: 'first', type: 'table', name: 'First' },
            { id: 'cards', type: 'board', name: 'Cards' },
            { id: 'last', type: 'table', name: 'Last' },
          ],
          activeViewId: 'first',
        } },
      }],
    }));
    editor.setReadonly(readonly);
    window.__changes = [];
    return editor.getJSON();
  }, readonly);
}

for (const readonly of [false, true]) {
  test('DB tabs keep keyboard focus across table and board switches, readonly=' + readonly, async ({ page }) => {
    const original = await setup(page, readonly);
    const first = page.getByRole('tab', { name: 'First' });
    const cards = page.getByRole('tab', { name: 'Cards' });
    const last = page.getByRole('tab', { name: 'Last' });
    const panel = page.getByRole('tabpanel');
    await first.focus();
    for (const [key, target] of [
      ['ArrowLeft', last], ['ArrowRight', first], ['End', last], ['Home', first], ['ArrowRight', cards],
    ] as const) {
      await page.keyboard.press(key);
      await expect(target).toBeFocused();
      await expect(first).toHaveAttribute('aria-selected', 'true');
      await expect(panel).toHaveAccessibleName('First');
    }
    const state = () => page.evaluate(() => ({
      json: window.__editor!.getJSON(), changes: window.__changes.length, undo: window.__editor!.store.canUndo,
    }));
    const unchanged = { json: original, changes: 0, undo: false };
    expect(await state()).toEqual(unchanged);
    await page.keyboard.press('Enter');
    await expect(cards).toHaveAttribute('aria-selected', 'true');
    await expect(cards).toBeFocused();
    await expect(panel).toHaveAccessibleName('Cards');
    await expect(panel.locator('.nb-db-board')).toBeVisible();
    await expect(cards).toHaveAttribute('aria-controls', (await panel.getAttribute('id'))!);
    if (readonly) expect(await state()).toEqual(unchanged);
    else expect(await state()).toMatchObject({ changes: 1, undo: true });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeFocused();
    await expect(panel).toHaveAccessibleName('Last');
    if (readonly) expect(await state()).toEqual(unchanged);
    else {
      expect(await state()).toMatchObject({ changes: 2 });
      await page.evaluate(() => window.__editor!.undo());
      await expect(cards).toHaveAttribute('aria-selected', 'true');
    }
  });
}

test('DB tabs have one Tab stop and ignore IME and modified arrows', async ({ page }) => {
  await setup(page);
  const first = page.getByRole('tab', { name: 'First' });
  const last = page.getByRole('tab', { name: 'Last' });
  await first.focus();
  for (const options of [{ isComposing: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) {
    await first.dispatchEvent('keydown', { key: 'ArrowRight', ...options });
    await expect(first).toBeFocused();
  }
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Add view', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.nb-db-title-input')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
});

test('DB tab rebuild never pulls focus back from a host input', async ({ page }) => {
  await setup(page);
  await page.getByRole('tab', { name: 'Cards' }).press('Enter');
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'external';
    document.body.prepend(input);
    input.focus();
    window.__editor!.undo();
  });
  await expect(page.getByRole('tab', { name: 'First' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#external')).toBeFocused();
});
