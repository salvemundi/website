import { test, expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const AUTH_STATE_PATH = path.resolve(process.cwd(), 'playwright', '.auth', 'user.json');

const PUBLIC_SMOKE_ROUTES = [
    '/',
    '/activiteiten',
    '/commissies',
    '/commissies/bestuur',
    '/commissies/oud-besturen',
    '/lidmaatschap',
    '/clubs',
    '/safe-havens',
    '/contact',
    '/qr-generator',
    '/bijbanenbank',
    '/stickers',
] as const;

const AUTHENTICATED_SMOKE_ROUTES = [
    '/',
    '/activiteiten',
    '/profiel',
    '/beheer',
    '/beheer/activiteiten',
    '/beheer/leden',
] as const;

const MAX_CLS = 0.08;
const MAX_RSC_PREFETCH_BURST = 8;

interface RuntimeDiagnostics {
    consoleErrors: string[];
    pageErrors: string[];
    cspViolations: string[];
    failedRequests: string[];
    rscRequestCount: number;
}

function attachRuntimeMonitors(page: Page, baseOrigin: string): RuntimeDiagnostics {
    const diagnostics: RuntimeDiagnostics = {
        consoleErrors: [],
        pageErrors: [],
        cspViolations: [],
        failedRequests: [],
        rscRequestCount: 0,
    };

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            diagnostics.consoleErrors.push(msg.text());
        }
    });

    page.on('pageerror', (err) => {
        diagnostics.pageErrors.push(err.message);
    });

    page.on('request', (req) => {
        const url = req.url();
        if (!url.startsWith(baseOrigin)) return;
        const headers = req.headers();
        if (headers['rsc'] === '1' || headers['next-router-prefetch'] === '1' || url.includes('_rsc=')) {
            diagnostics.rscRequestCount += 1;
        }
    });

    page.on('response', (res) => {
        const url = res.url();
        if (!url.startsWith(baseOrigin)) return;
        if (res.status() >= 400) {
            diagnostics.failedRequests.push(`${res.status()} ${url}`);
        }
    });

    return diagnostics;
}

async function installBrowserObservers(context: BrowserContext): Promise<void> {
    await context.addInitScript(() => {
        const win = window as Window & {
            __smokeCspViolations?: string[];
            __smokeCls?: number;
        };
        win.__smokeCspViolations = [];
        win.__smokeCls = 0;

        document.addEventListener('securitypolicyviolation', (event) => {
            // Zod v4 probes `new Function` inside a try/catch to detect CSP and falls back cleanly.
            if (event.violatedDirective.startsWith('script-src') && event.blockedURI === 'eval') {
                return;
            }
            win.__smokeCspViolations?.push(
                `${event.violatedDirective} blocked ${event.blockedURI || 'inline'}`
            );
        });

        try {
            const observer = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
                    if (!shift.hadRecentInput && typeof shift.value === 'number') {
                        win.__smokeCls = (win.__smokeCls ?? 0) + shift.value;
                    }
                }
            });
            observer.observe({ type: 'layout-shift', buffered: true });
        } catch {
            // PerformanceObserver layout-shift may be unavailable in some environments.
        }
    });
}

async function readBrowserObservers(page: Page): Promise<{ cspViolations: string[]; cls: number }> {
    return page.evaluate(() => {
        const win = window as Window & {
            __smokeCspViolations?: string[];
            __smokeCls?: number;
        };
        return {
            cspViolations: win.__smokeCspViolations ?? [],
            cls: win.__smokeCls ?? 0,
        };
    });
}

async function assertNoNavbarOverlap(page: Page, route: string): Promise<void> {
    const overlap = await page.evaluate(() => {
        const nav = document.getElementById('main-desktop-nav');
        const logo = document.querySelector('[data-header-logo]');
        if (!nav || !logo) return null;

        const navRect = nav.getBoundingClientRect();
        if (navRect.width === 0) return null;

        const logoRect = logo.getBoundingClientRect();
        const rightGroup = nav.nextElementSibling as HTMLElement | null;
        const rightRect = rightGroup ? rightGroup.getBoundingClientRect() : null;

        const visibleSlots = Array.from(nav.querySelectorAll<HTMLElement>('[data-nav-slot], #main-nav-more-btn'))
            .filter((el) => window.getComputedStyle(el).display !== 'none');

        for (const el of visibleSlots) {
            const r = el.getBoundingClientRect();
            if (r.width === 0) continue;
            if (r.left < logoRect.right - 1) {
                return `Nav item "${el.textContent?.trim()}" (left=${Math.round(r.left)}) overlaps logo (right=${Math.round(logoRect.right)})`;
            }
            if (rightRect && r.right > rightRect.left + 1) {
                return `Nav item "${el.textContent?.trim()}" (right=${Math.round(r.right)}) overlaps right controls (left=${Math.round(rightRect.left)})`;
            }
        }
        return null;
    });

    expect(overlap, `Navbar overlap detected on ${route}`).toBeNull();
}

function assertCleanDiagnostics(route: string, diagnostics: RuntimeDiagnostics, cls: number): void {
    expect(diagnostics.consoleErrors, `Console errors on ${route}`).toEqual([]);
    expect(diagnostics.pageErrors, `Uncaught page errors on ${route}`).toEqual([]);
    expect(diagnostics.cspViolations, `CSP violations on ${route}`).toEqual([]);
    expect(diagnostics.failedRequests, `HTTP >= 400 responses on ${route}`).toEqual([]);
    expect(diagnostics.rscRequestCount, `RSC prefetch burst on ${route}`).toBeLessThanOrEqual(MAX_RSC_PREFETCH_BURST);
    expect(cls, `Unexpected layout shift (CLS) on ${route}`).toBeLessThanOrEqual(MAX_CLS);
}

async function verifyThemePersistence(page: Page): Promise<void> {
    await page.goto('/', { waitUntil: 'networkidle' });

    const toggleButton = page.getByRole('button', {
        name: /Schakel naar (lichte|donkere) modus/i,
    });
    await expect(toggleButton).toBeVisible();

    const initialScheme = await page.locator('html').getAttribute('data-mantine-color-scheme');
    const targetScheme = initialScheme === 'dark' ? 'light' : 'dark';

    await toggleButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', targetScheme);

    // Reload and verify the scheme is applied immediately at domcontentloaded AND stays after hydration.
    await page.reload({ waitUntil: 'domcontentloaded' });
    const schemeAtDomReady = await page.locator('html').getAttribute('data-mantine-color-scheme');
    expect(schemeAtDomReady, 'Color scheme must already match at domcontentloaded (no dark/light flash)').toBe(targetScheme);

    await page.waitForLoadState('networkidle');
    const schemeAfterHydration = await page.locator('html').getAttribute('data-mantine-color-scheme');
    expect(schemeAfterHydration, 'Color scheme must persist after hydration').toBe(targetScheme);

    // Toggle back to clean up.
    await page.getByRole('button', {
        name: /Schakel naar (lichte|donkere) modus/i,
    }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', initialScheme ?? 'dark');
}

function hasAuthConfig(): boolean {
    return (
        fs.existsSync(AUTH_STATE_PATH) ||
        Boolean(process.env.SMOKE_SESSION_COOKIE) ||
        Boolean(process.env.SMOKE_STORAGE_STATE_JSON)
    );
}

async function createAuthenticatedContext(
    browser: Browser,
    baseURL: string
): Promise<BrowserContext> {
    if (process.env.SMOKE_STORAGE_STATE_JSON) {
        const parsed = JSON.parse(process.env.SMOKE_STORAGE_STATE_JSON) as BrowserContextOptions['storageState'];
        return browser.newContext({ baseURL, storageState: parsed });
    }

    if (fs.existsSync(AUTH_STATE_PATH)) {
        return browser.newContext({ baseURL, storageState: AUTH_STATE_PATH });
    }

    const context = await browser.newContext({ baseURL });
    const sessionCookieValue = process.env.SMOKE_SESSION_COOKIE;
    if (sessionCookieValue) {
        const parsedUrl = new URL(baseURL);
        const isSecure = parsedUrl.protocol === 'https:';
        await context.addCookies([
            {
                name: isSecure ? '__Secure-better-auth.session_token' : 'better-auth.session_token',
                value: sessionCookieValue,
                domain: parsedUrl.hostname,
                path: '/',
                httpOnly: true,
                secure: isSecure,
                sameSite: 'Lax',
            },
        ]);
    }
    return context;
}

test.describe('Anonymous public smoke & runtime health', () => {
    for (const route of PUBLIC_SMOKE_ROUTES) {
        test(`GET ${route} renders with 0 hydration/console/CSP errors and low CLS`, async ({ context, page, baseURL }) => {
            const origin = new URL(baseURL ?? 'http://127.0.0.1:3000').origin;
            await installBrowserObservers(context);
            const diagnostics = attachRuntimeMonitors(page, origin);

            const response = await page.goto(route, { waitUntil: 'networkidle' });
            expect(response?.status(), `Unexpected status for ${route}`).toBeLessThan(400);

            await page.waitForTimeout(500);
            const browserMetrics = await readBrowserObservers(page);
            diagnostics.cspViolations.push(...browserMetrics.cspViolations);

            assertCleanDiagnostics(route, diagnostics, browserMetrics.cls);
            await assertNoNavbarOverlap(page, route);
        });
    }

    test('Dark/light mode persists cleanly across refresh (anonymous)', async ({ context, page, baseURL }) => {
        const origin = new URL(baseURL ?? 'http://127.0.0.1:3000').origin;
        await installBrowserObservers(context);
        const diagnostics = attachRuntimeMonitors(page, origin);

        await verifyThemePersistence(page);

        const browserMetrics = await readBrowserObservers(page);
        diagnostics.cspViolations.push(...browserMetrics.cspViolations);
        assertCleanDiagnostics('/', diagnostics, browserMetrics.cls);
    });
});

test.describe('Authenticated smoke & runtime health', () => {
    test.skip(
        !hasAuthConfig(),
        'No auth session found. Run `bun run test:smoke:login` once (or set SMOKE_SESSION_COOKIE) to enable authenticated smoke tests.'
    );

    for (const route of AUTHENTICATED_SMOKE_ROUTES) {
        test(`GET ${route} (authenticated) renders cleanly without CSP/hydration errors, CLS, or prefetch burst`, async ({ browser, baseURL }) => {
            const resolvedBaseURL = baseURL ?? 'http://127.0.0.1:3000';
            const origin = new URL(resolvedBaseURL).origin;
            const context = await createAuthenticatedContext(browser, resolvedBaseURL);
            try {
                await installBrowserObservers(context);
                const page = await context.newPage();
                const diagnostics = attachRuntimeMonitors(page, origin);

                const response = await page.goto(route, { waitUntil: 'networkidle' });
                expect(response?.status(), `Unexpected status for ${route}`).toBeLessThan(400);
                expect(page.url(), `Expected authenticated access to ${route} without login redirect`).not.toContain('needLogin=true');

                await page.waitForTimeout(500);
                const browserMetrics = await readBrowserObservers(page);
                diagnostics.cspViolations.push(...browserMetrics.cspViolations);

                assertCleanDiagnostics(route, diagnostics, browserMetrics.cls);
            await assertNoNavbarOverlap(page, route);
            } finally {
                await context.close();
            }
        });
    }

    test('Dark/light mode persists cleanly across refresh (authenticated)', async ({ browser, baseURL }) => {
        const resolvedBaseURL = baseURL ?? 'http://127.0.0.1:3000';
        const origin = new URL(resolvedBaseURL).origin;
        const context = await createAuthenticatedContext(browser, resolvedBaseURL);
        try {
            await installBrowserObservers(context);
            const page = await context.newPage();
            const diagnostics = attachRuntimeMonitors(page, origin);

            await verifyThemePersistence(page);

            const browserMetrics = await readBrowserObservers(page);
            diagnostics.cspViolations.push(...browserMetrics.cspViolations);
            assertCleanDiagnostics('/', diagnostics, browserMetrics.cls);
        } finally {
            await context.close();
        }
    });
});
