import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const authDir = path.resolve(process.cwd(), 'playwright', '.auth');
const authFile = path.join(authDir, 'user.json');

fs.mkdirSync(authDir, { recursive: true });

console.log(`[smoke:login] Opening Chromium on ${baseURL}`);
console.log('[smoke:login] Log in via Microsoft SSO in the browser window. The session will be saved automatically once authenticated.');

async function launchBrowser() {
    const channels = [process.env.PLAYWRIGHT_CHANNEL, undefined, 'chrome', 'msedge'].filter(
        (v, idx, arr) => arr.indexOf(v) === idx
    );
    let lastError;
    for (const channel of channels) {
        try {
            return await chromium.launch(channel ? { headless: false, channel } : { headless: false });
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError;
}

const browser = await launchBrowser();
const context = await browser.newContext();
const page = await context.newPage();

await page.goto(baseURL, { waitUntil: 'domcontentloaded' });

// Wait up to 3 minutes for the user to finish Microsoft SSO + MFA and land back on the site with a session cookie.
const deadline = Date.now() + 180_000;
let authenticated = false;

while (Date.now() < deadline) {
    const cookies = await context.cookies(baseURL);
    const hasSessionCookie = cookies.some((cookie) =>
        cookie.name.includes('better-auth.session_token') ||
        cookie.name.includes('better-auth.session-token')
    );

    if (hasSessionCookie && page.url().startsWith(baseURL)) {
        // Confirm the session actually resolves via /api/auth/get-session
        const sessionOk = await page.evaluate(async () => {
            try {
                const res = await fetch('/api/auth/get-session', { credentials: 'include' });
                if (!res.ok) return false;
                const data = await res.json();
                return Boolean(data?.user?.id);
            } catch {
                return false;
            }
        });

        if (sessionOk) {
            authenticated = true;
            break;
        }
    }

    await page.waitForTimeout(1000);
}

if (!authenticated) {
    await browser.close();
    console.error('[smoke:login] Timed out waiting for authenticated session.');
    process.exit(1);
}

await context.storageState({ path: authFile });
await browser.close();

console.log(`[smoke:login] Saved authenticated Playwright storage state to ${authFile}`);
console.log(`[smoke:login] Run: BASE_URL=${baseURL} bun run test:smoke`);
