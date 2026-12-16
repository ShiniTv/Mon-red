import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Responsive + WCAG smoke for MON-RED.
 * Targets whatever root view loads (Auth or staff shell).
 * Inline paragraph links are exempt from the 44×44 touch rule (WCAG 2.5.8 exception).
 */
test.describe('Responsive & a11y', () => {
  test('chrome contract: no phone-island; tabs vs sidebar by breakpoint', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('button, input, [role="button"]', { timeout: 30_000 });

    expect(await page.locator('.phone-island-dock, .phone-island').count()).toBe(0);

    const width = page.viewportSize()?.width ?? 0;
    if (width < 768) {
      // Auth screen may not show tabs; only assert when staff shell is present
      const tabbar = page.locator('nav.phone-tabbar, nav[aria-label="Navegación principal"]');
      const sidebar = page.locator('aside').filter({ hasText: 'MON-RED' }).first();
      if ((await tabbar.count()) > 0) {
        await expect(tabbar.first()).toBeVisible();
      }
      if ((await sidebar.count()) > 0) {
        await expect(sidebar).toBeHidden();
      }
    } else if (width >= 768) {
      const tabbar = page.locator('nav.phone-tabbar');
      if ((await tabbar.count()) > 0) {
        await expect(tabbar.first()).toBeHidden();
      }
    }
    void testInfo;
  });

  test('no horizontal overflow, touch targets, axe WCAG AA', async ({ page }, testInfo) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    // Auth or app shell should paint something interactive
    await page.waitForSelector('button, input, [role="button"]', { timeout: 30_000 });

    expect(await page.locator('.phone-island-dock, .phone-island').count()).toBe(0);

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

  test('reduced-motion: page-enter animations disabled', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('button, input, [role="button"]', { timeout: 30_000 });

    const animated = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('.page-enter, .page-situation, .signal-strip-item, .overview-hero')
      );
      return nodes.map((el) => {
        const anim = window.getComputedStyle(el).animationName;
        return { anim };
      });
    });
    for (const n of animated) {
      expect(
        !n.anim || n.anim === 'none',
        `Expected no page-enter animation under reduced-motion (${testInfo.project.name}), got ${n.anim}`
      ).toBe(true);
    }
  });

  test('public report mode: no overflow and phone touch targets', async ({ page }, testInfo) => {
    await page.goto('/report');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('button, input, [role="button"], .report-shell', {
      timeout: 30_000,
    });

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 1;
    });
    expect(
      hasHorizontalOverflow,
      `Horizontal overflow on report ${testInfo.project.name}`
    ).toBe(false);

    const viewport = page.viewportSize();
    if (viewport && viewport.width < 768) {
      const smallTargets = await page.evaluate(() => {
        const interactive = Array.from(
          document.querySelectorAll(
            'button, input, select, [role="button"], .report-submit, .report-icon-btn'
          )
        );
        return interactive
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            if (rect.width === 0 || rect.height === 0 || style.display === 'none') return false;
            if (style.visibility === 'hidden' || style.opacity === '0') return false;
            return rect.width < 44 || rect.height < 44;
          })
          .map((el) => ({
            tag: el.tagName,
            cls: el.className?.toString?.().slice(0, 40) ?? '',
            width: Math.round(el.getBoundingClientRect().width),
            height: Math.round(el.getBoundingClientRect().height),
          }));
      });
      expect(
        smallTargets,
        `Report touch targets < 44×44 on ${testInfo.project.name}: ${JSON.stringify(smallTargets)}`
      ).toEqual([]);
    }
  });

  test('canonical URLs: /report /widget /app/overview + legacy ?mode= redirect', async ({
    page,
  }) => {
    await page.goto('/report');
    await expect(page).toHaveURL(/\/report\/?$/);

    await page.goto('/widget');
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/widget/);

    await page.goto('/app/overview');
    await page.waitForLoadState('domcontentloaded');
    // Auth or shell both OK; path must stay under /app/
    expect(page.url()).toMatch(/\/app\/overview/);

    await page.goto('/?mode=report');
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/report/, { timeout: 10_000 });
  });
});
