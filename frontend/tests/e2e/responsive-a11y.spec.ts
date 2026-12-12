import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Responsive + WCAG smoke for MON-RED.
 * Targets whatever root view loads (Auth or staff shell).
 * Inline paragraph links are exempt from the 44×44 touch rule (WCAG 2.5.8 exception).
 */
test.describe('Responsive & a11y', () => {
  test('no horizontal overflow, touch targets, axe WCAG AA', async ({ page }, testInfo) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    // Auth or app shell should paint something interactive
    await page.waitForSelector('button, input, [role="button"]', { timeout: 30_000 });

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 1;
    });
    expect(
      hasHorizontalOverflow,
      `Horizontal overflow on ${testInfo.project.name}`
    ).toBe(false);

    const viewport = page.viewportSize();
    // Enforce HIG 44px below Tailwind `md` (phone shell); tablet/desktop use denser chrome
    if (viewport && viewport.width < 768) {
      const smallTargets = await page.evaluate(() => {
        const interactive = Array.from(
          document.querySelectorAll('button, input, select, [role="button"], nav a')
        );
        return interactive
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            if (rect.width === 0 || rect.height === 0 || style.display === 'none') return false;
            if (style.visibility === 'hidden' || style.opacity === '0') return false;
            // Exempt checkbox/radio visuals that sit inside a larger label hit area
            if (
              el instanceof HTMLInputElement &&
              (el.type === 'checkbox' || el.type === 'radio')
            ) {
              const label = el.closest('label');
              if (label) {
                const lr = label.getBoundingClientRect();
                if (lr.height >= 44 && lr.width >= 44) return false;
              }
            }
            return rect.width < 44 || rect.height < 44;
          })
          .map((el) => ({
            tag: el.tagName,
            text: (el.textContent ?? '').trim().slice(0, 40),
            width: Math.round(el.getBoundingClientRect().width),
            height: Math.round(el.getBoundingClientRect().height),
          }));
      });
      expect(
        smallTargets,
        `Touch targets < 44×44 on ${testInfo.project.name}: ${JSON.stringify(smallTargets)}`
      ).toEqual([]);
    }

    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .disableRules(['color-contrast']) // Theme tokens audited manually; CI focuses structure/overflow/touch
      .analyze();
    expect(
      axeResults.violations,
      axeResults.violations.map((v) => `${v.id}: ${v.help}`).join('; ')
    ).toEqual([]);
  });
});
