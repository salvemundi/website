import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:3000';

function resolveBrowserChannel(): 'chrome' | 'msedge' | undefined {
    const envChannel = process.env.PLAYWRIGHT_CHANNEL;
    if (envChannel === 'chrome' || envChannel === 'msedge') return envChannel;
    if (fs.existsSync(chromium.executablePath())) return undefined;
    return process.platform === 'win32' ? 'msedge' : 'chrome';
}

const browserChannel = resolveBrowserChannel();

export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.spec.ts',
    timeout: 30_000,
    expect: {
        timeout: 10_000,
    },
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL,
        trace: 'on-first-retry',
        ignoreHTTPSErrors: baseURL.startsWith('https://localhost') || baseURL.startsWith('https://127.0.0.1'),
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                ...(browserChannel ? { channel: browserChannel } : {}),
            },
        },
    ],
});
