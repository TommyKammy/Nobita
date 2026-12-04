import { expect, test } from '@playwright/test';

for (const confirmation of [
  { name: 'while composing', isComposing: true, keyCode: 13 },
  { name: 'after compositionend (WebKit event order)', isComposing: false, keyCode: 229 },
]) {
  test(`IME confirmation ${confirmation.name} keeps focus in the title`, async ({ page }) => {
    await page.goto('/');
    const title = page.locator('.nb-title');
    await title.focus();
    await expect(title).toBeFocused();

    const defaultPrevented = await title.evaluate((element, { isComposing, keyCode }) => {
      const endComposition = () => {
        element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      };
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      if (!isComposing) endComposition();

      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        composed: true,
        isComposing,
      });
      Object.defineProperty(enter, 'keyCode', { value: keyCode });
      element.dispatchEvent(enter);
      if (isComposing) endComposition();
      return enter.defaultPrevented;
    }, confirmation);

    expect(defaultPrevented).toBe(false);
    await expect(title).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.locator('.nb-body')).toBeFocused();
  });
}
