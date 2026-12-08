import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const AUTH_STATE_PATH = path.resolve(process.cwd(), 'playwright', '.auth', 'user.json');
const DESKTOP_VIEWPORTS = [992, 1200, 1280, 1408, 1600] as const;
const WIDE_GAP_CHECK_VIEWPORTS = new Set<number>([1280, 1408, 1600]);
const MAX_HYDRATION_SHIFT_PX = 2;
const MAX_UNUSED_NAV_SPACE_WHEN_OVERFLOWING_PX = 360;

interface RectBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
}

interface NavbarSnapshot {
    nav: RectBox;
    logo: RectBox;
    rightGroup: RectBox;
    visibleBarLinks: Array<{ href: string; text: string; rect: RectBox }>;
    moreButton: RectBox | null;
}

async function captureNavbarSnapshot(page: Page): Promise<NavbarSnapshot> {
    await page.evaluate(() => document.fonts.ready);

    return page.evaluate(() => {
        const toRect = (el: Element): RectBox => {
            const r = el.getBoundingClientRect();
            return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
            };
        };

        const navEl = document.getElementById('main-desktop-nav');
        if (!navEl) throw new Error('Missing #main-desktop-nav');

        const headerRow = navEl.parentElement;
        if (!headerRow) throw new Error('Missing header row');

        const logoEl = headerRow.firstElementChild;
        const rightGroupEl = headerRow.lastElementChild;
        if (!logoEl || !rightGroupEl) throw new Error('Missing logo or right group');

        const visibleBarLinks = Array.from(
            navEl.querySelectorAll<HTMLAnchorElement>('a[data-header-nav-link]')
        )
            .map((el) => ({
                href: el.getAttribute('href') || '',
                text: el.textContent?.trim() || '',
                rect: toRect(el),
            }))
            .filter((item) => item.rect.width > 0 && item.rect.height > 0);

        const moreEl = document.getElementById('main-nav-more-btn');
        const moreRect = moreEl ? toRect(moreEl) : null;
        const moreButton = moreRect && moreRect.width > 0 && moreRect.height > 0 ? moreRect : null;

        return {
            nav: toRect(navEl),
            logo: toRect(logoEl),
            rightGroup: toRect(rightGroupEl),
            visibleBarLinks,
            moreButton,
        };
    });
}

async function verifyNavbarForState(
    browser: Browser,
    baseURL: string,
    storageState?: string
): Promise<void> {
    const ssrContext = await browser.newContext({
        baseURL,
        javaScriptEnabled: false,
        ...(storageState ? { storageState } : {}),
    });
    const hydratedContext = await browser.newContext({
        baseURL,
        javaScriptEnabled: true,
        ...(storageState ? { storageState } : {}),
    });

    try {
        const ssrPage = await ssrContext.newPage();
        const hydratedPage = await hydratedContext.newPage();

        await ssrPage.setViewportSize({ width: DESKTOP_VIEWPORTS[0], height: 900 });
        await hydratedPage.setViewportSize({ width: DESKTOP_VIEWPORTS[0], height: 900 });

        await ssrPage.goto('/', { waitUntil: 'load' });
        await hydratedPage.goto('/', { waitUntil: 'networkidle' });

        for (const width of DESKTOP_VIEWPORTS) {
            await ssrPage.setViewportSize({ width, height: 900 });
            await hydratedPage.setViewportSize({ width, height: 900 });

            const ssrSnap = await captureNavbarSnapshot(ssrPage);
            const hydratedSnap = await captureNavbarSnapshot(hydratedPage);

            // 1. 0 clipping / overflow and 0 overlap with logo or right action group
            expect(
                hydratedSnap.nav.left,
                `[${width}px] nav overlaps logo`
            ).toBeGreaterThanOrEqual(hydratedSnap.logo.right - 1);
            expect(
                hydratedSnap.nav.right,
                `[${width}px] nav overlaps right actions`
            ).toBeLessThanOrEqual(hydratedSnap.rightGroup.left + 1);

            expect(
                hydratedSnap.visibleBarLinks.length,
                `[${width}px] expected visible desktop nav links`
            ).toBeGreaterThan(0);

            for (const link of hydratedSnap.visibleBarLinks) {
                expect(
                    link.rect.left,
                    `[${width}px] link "${link.text}" clipped on left`
                ).toBeGreaterThanOrEqual(hydratedSnap.nav.left - 1);
                expect(
                    link.rect.right,
                    `[${width}px] link "${link.text}" clipped on right`
                ).toBeLessThanOrEqual(hydratedSnap.nav.right + 1);
            }

            if (hydratedSnap.moreButton) {
                expect(
                    hydratedSnap.moreButton.left,
                    `[${width}px] Meer button clipped on left`
                ).toBeGreaterThanOrEqual(hydratedSnap.nav.left - 1);
                expect(
                    hydratedSnap.moreButton.right,
                    `[${width}px] Meer button clipped on right`
                ).toBeLessThanOrEqual(hydratedSnap.nav.right + 1);
            }

            // 2. 0 SSR / hydration layout-shift on first visible link (Home) and Meer button
            expect(
                ssrSnap.visibleBarLinks.length,
                `[${width}px] SSR visible link count differs from hydrated`
            ).toBe(hydratedSnap.visibleBarLinks.length);

            const ssrFirst = ssrSnap.visibleBarLinks[0];
            const hydratedFirst = hydratedSnap.visibleBarLinks[0];
            expect(ssrFirst?.text).toBe('Home');
            expect(hydratedFirst?.text).toBe('Home');

            if (ssrFirst && hydratedFirst) {
                expect(
                    Math.abs(ssrFirst.rect.left - hydratedFirst.rect.left),
                    `[${width}px] Home shifted horizontally between SSR and hydration`
                ).toBeLessThanOrEqual(MAX_HYDRATION_SHIFT_PX);
                expect(
                    Math.abs(ssrFirst.rect.top - hydratedFirst.rect.top),
                    `[${width}px] Home shifted vertically between SSR and hydration`
                ).toBeLessThanOrEqual(MAX_HYDRATION_SHIFT_PX);
                expect(
                    Math.abs(ssrFirst.rect.width - hydratedFirst.rect.width),
                    `[${width}px] Home width changed between SSR and hydration`
                ).toBeLessThanOrEqual(MAX_HYDRATION_SHIFT_PX);
            }

            expect(
                Boolean(ssrSnap.moreButton),
                `[${width}px] Meer visibility changed between SSR and hydration`
            ).toBe(Boolean(hydratedSnap.moreButton));

            if (ssrSnap.moreButton && hydratedSnap.moreButton) {
                expect(
                    Math.abs(ssrSnap.moreButton.left - hydratedSnap.moreButton.left),
                    `[${width}px] Meer shifted horizontally between SSR and hydration`
                ).toBeLessThanOrEqual(MAX_HYDRATION_SHIFT_PX);
                expect(
                    Math.abs(ssrSnap.moreButton.top - hydratedSnap.moreButton.top),
                    `[${width}px] Meer shifted vertically between SSR and hydration`
                ).toBeLessThanOrEqual(MAX_HYDRATION_SHIFT_PX);
            }

            // 3. No duplicate items in Meer dropdown; dropdown is exact complement of bar
            if (hydratedSnap.moreButton) {
                const moreBtn = hydratedPage.locator('#main-nav-more-btn');
                await moreBtn.click();

                const dropdownItems = await hydratedPage.evaluate(() => {
                    const menuItems = Array.from(
                        document.querySelectorAll<HTMLAnchorElement>('.mantine-Menu-dropdown a.mantine-Menu-item')
                    );
                    return menuItems
                        .filter((el) => {
                            const r = el.getBoundingClientRect();
                            return r.width > 0 && r.height > 0;
                        })
                        .map((el) => ({
                            href: el.getAttribute('href') || '',
                            text: el.textContent?.trim() || '',
                        }));
                });

                expect(
                    dropdownItems.length,
                    `[${width}px] Meer button is visible but dropdown has 0 visible items`
                ).toBeGreaterThan(0);

                const barHrefs = new Set(hydratedSnap.visibleBarLinks.map((l) => l.href));
                for (const item of dropdownItems) {
                    expect(
                        barHrefs.has(item.href),
                        `[${width}px] duplicate route "${item.text}" (${item.href}) in both bar and Meer`
                    ).toBe(false);
                }

                // Close dropdown before next viewport
                await hydratedPage.keyboard.press('Escape');

                // 4. No excessive empty gap on wide screens while routes remain in Meer
                if (WIDE_GAP_CHECK_VIEWPORTS.has(width)) {
                    const firstLeft = hydratedSnap.visibleBarLinks[0].rect.left;
                    const lastRight = hydratedSnap.moreButton.right;
                    const contentWidth = lastRight - firstLeft;
                    const unusedSpace = hydratedSnap.nav.width - contentWidth;
                    expect(
                        unusedSpace,
                        `[${width}px] excessive empty space (${Math.round(unusedSpace)}px) while ${dropdownItems.length} route(s) remain in Meer`
                    ).toBeLessThanOrEqual(MAX_UNUSED_NAV_SPACE_WHEN_OVERFLOWING_PX);
                }
            }
        }
    } finally {
        await ssrContext.close();
        await hydratedContext.close();
    }
}

test.describe('Desktop navbar SSR, hydration & responsive layout', () => {
    test('logged-out navbar has 0 clipping, 0 SSR shift, clean Meer complement and tight spacing', async ({
        browser,
        baseURL,
    }) => {
        await verifyNavbarForState(browser, baseURL || 'http://127.0.0.1:3000');
    });

    test('authenticated navbar (with saved session) has 0 clipping, 0 SSR shift and clean Meer complement', async ({
        browser,
        baseURL,
    }) => {
        test.skip(
            !fs.existsSync(AUTH_STATE_PATH),
            'No saved Playwright auth state at playwright/.auth/user.json — run e2e/auth-login.mjs first.'
        );

        await verifyNavbarForState(browser, baseURL || 'http://127.0.0.1:3000', AUTH_STATE_PATH);
    });
});
