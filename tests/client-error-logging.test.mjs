import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';

const require = createRequire(new URL('../apps/frontend/package.json', import.meta.url));
const ts = require('typescript');
const { z } = require('zod');

function transpileTsFile(relPath) {
    const source = readFileSync(new URL(relPath, import.meta.url), 'utf8');
    return ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
        },
    }).outputText;
}

async function loadClientReportingModule(windowMock) {
    const context = createContext({
        URL,
        Reflect,
        Date,
        Math,
        JSON,
        Set,
        Map,
        Array,
        Number,
        String,
        Boolean,
        Error,
        window: windowMock,
        document: windowMock?.document ?? { referrer: '' },
        fetch: windowMock?.fetch ?? (async () => ({ ok: true })),
    });

    const code = transpileTsFile('../apps/frontend/src/lib/utils/client-error-reporting.ts');
    const mod = new SourceTextModule(code, { context });
    await mod.link(() => {
        throw new Error('Unexpected dependency in client-error-reporting.ts');
    });
    await mod.evaluate();
    return mod.namespace;
}

async function createRouteHarness(options = {}) {
    const insertedEvents = [];
    const loggedInternalErrors = [];

    class MockNextResponse {
        constructor(body, init = {}) {
            this.body = body;
            this.status = init.status ?? 200;
            this.headers = new Map(Object.entries(init.headers ?? {}));
        }
        static json(payload, init = {}) {
            return new MockNextResponse(JSON.stringify(payload), {
                status: init.status ?? 200,
                headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
            });
        }
    }

    const fingerprintCode = transpileTsFile('../packages/logging/src/fingerprint.ts');
    const clientReportingCode = transpileTsFile('../apps/frontend/src/lib/utils/client-error-reporting.ts');
    const routeCode = transpileTsFile('../apps/frontend/src/app/api/client-errors/route.ts');

    const context = createContext({
        URL,
        Buffer,
        Reflect,
        Date,
        Math,
        JSON,
        Set,
        Map,
        Array,
        Object,
        Number,
        String,
        Boolean,
        Error,
        process: { env: { ...(options.env ?? {}) } },
    });

    const cryptoNode = require('node:crypto');
    const fpMod = new SourceTextModule(fingerprintCode, { context });
    await fpMod.link((specifier) => {
        if (specifier === 'node:crypto') {
            return new SyntheticModule(['createHash'], function () {
                this.setExport('createHash', cryptoNode.createHash);
            }, { context });
        }
        throw new Error(`Unexpected fp import: ${specifier}`);
    });
    await fpMod.evaluate();

    const clientMod = new SourceTextModule(clientReportingCode, { context });
    await clientMod.link(() => {
        throw new Error('Unexpected client import');
    });
    await clientMod.evaluate();

    const deps = {
        'next/server': { NextResponse: MockNextResponse },
        zod: { z },
        '@salvemundi/logging': {
            CORRELATION_ID_HEADER: 'x-correlation-id',
            runWithCorrelationId: (_id, fn) => fn(),
            buildFingerprint: fpMod.namespace.buildFingerprint,
            async logEvent(input) {
                if (options.throwOnLog) {
                    throw new Error('DB insert failed');
                }
                insertedEvents.push(input);
            },
        },
        '@/lib/utils/client-error-reporting': {
            isChunkLoadError: clientMod.namespace.isChunkLoadError,
            isIgnorableClientError: clientMod.namespace.isIgnorableClientError,
        },
        '@/server/auth/auth-utils': {
            async getEnrichedSession() {
                return options.session ?? null;
            },
        },
        '@/server/utils/error-telemetry': {
            isErrorTelemetryEnabled() {
                return options.telemetryEnabled ?? true;
            },
            async dispatchServerTelemetryEvent(input) {
                if (options.throwOnLog) {
                    throw new Error('DB insert failed');
                }
                insertedEvents.push(input);
                return true;
            },
        },
        '@/shared/lib/logger': {
            logInternalError(ctx, err) {
                loggedInternalErrors.push({ ctx, err });
            },
        },
        '@/server/security/client-ip': {
            resolveClientIpFromHeaders(headers) {
                const trusted = headers.get('x-trusted-ip')?.trim();
                if (trusted && trusted !== 'unknown') return trusted;
                return headers.get('x-real-ip')?.trim() || 'unknown';
            },
        },
        '@/server/utils/ratelimit': {
            async rateLimit() {
                if (options.redisDown) {
                    throw new Error('Redis connection refused');
                }
                if (options.rateLimited) {
                    return { success: false, remaining: 0, reset: 42 };
                }
                return { success: true, remaining: 19, reset: 60 };
            },
        },
    };

    const routeMod = new SourceTextModule(routeCode, { context });
    await routeMod.link((specifier) => {
        const target = deps[specifier];
        assert.ok(target, `Missing dependency mock for ${specifier}`);
        return new SyntheticModule(
            Object.keys(target),
            function () {
                for (const [k, v] of Object.entries(target)) {
                    this.setExport(k, v);
                }
            },
            { context }
        );
    });
    await routeMod.evaluate();

    function makeRequest({
        body,
        rawText,
        origin = 'https://salvemundi.nl',
        nextUrlOrigin = origin,
        headers = {},
    }) {
        const headerMap = new Map(
            Object.entries({
                origin,
                'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0.0.0 Safari/537.36',
                'x-trusted-ip': '145.93.44.234',
                ...headers,
            }).map(([k, v]) => [k.toLowerCase(), v])
        );

        const serialized = rawText !== undefined ? rawText : JSON.stringify(body);

        return {
            nextUrl: new URL(`${nextUrlOrigin}/api/client-errors`),
            headers: {
                get(name) {
                    return headerMap.get(name.toLowerCase()) ?? null;
                },
            },
            async text() {
                return serialized;
            },
        };
    }

    return {
        POST: routeMod.namespace.POST,
        makeRequest,
        insertedEvents,
        loggedInternalErrors,
    };
}

describe('Client Error Reporting & /api/client-errors', () => {
    it('ignores auto-reloaded chunk recoveries and groups unrecovered chunk hashes under one deterministic fingerprint', async () => {
        const h = await createRouteHarness();

        const resRecovered = await h.POST(
            h.makeRequest({
                body: {
                    source: 'error-boundary',
                    name: 'ChunkLoadError',
                    message: 'Failed to load chunk /_next/static/chunks/0k372y4iizcge.js',
                    pathname: '/activiteiten/bierproeverij',
                    referrer: 'https://salvemundi.nl/activiteiten',
                    autoReloaded: true,
                },
            })
        );
        const res1 = await h.POST(
            h.makeRequest({
                body: {
                    source: 'error-boundary',
                    name: 'ChunkLoadError',
                    message: 'Failed to load chunk /_next/static/chunks/0k372y4iizcge.js',
                    pathname: '/activiteiten/bierproeverij',
                    referrer: 'https://salvemundi.nl/activiteiten',
                    autoReloaded: false,
                },
            })
        );
        const res2 = await h.POST(
            h.makeRequest({
                body: {
                    source: 'unhandled-rejection',
                    name: 'ChunkLoadError',
                    message: 'Failed to load chunk /_next/static/chunks/0rte2q45prb73.js',
                    pathname: '/activiteiten/bierproeverij',
                    autoReloaded: false,
                },
            })
        );

        assert.equal(resRecovered.status, 204);
        assert.equal(res1.status, 204);
        assert.equal(res2.status, 204);
        assert.equal(h.insertedEvents.length, 2);

        const [first, second] = h.insertedEvents;
        assert.equal(first.action, 'frontend.client_error.chunk_load');
        assert.equal(first.stream, 'alert');
        assert.equal(first.domain, 'frontend');
        assert.equal(first.severity, 'error');
        assert.equal(second.severity, 'error');
        assert.equal(first.resourceId, '/activiteiten/bierproeverij');
        assert.equal(first.resourceLabel, '/activiteiten/bierproeverij');
        assert.equal(first.fingerprint, second.fingerprint);
    });

    it('structurally strips all query values and hashes regardless of parameter name (zero secret leakage)', async () => {
        const h = await createRouteHarness({
            session: {
                user: {
                    id: '45708e38-ed0e-4d8f-afd8-1fb10dd740d3',
                    first_name: 'Roan',
                    last_name: 'van Mook',
                },
                impersonatedBy: {
                    id: 'beheer-99',
                    name: 'Superbeheerder',
                },
            },
        });

        const res = await h.POST(
            h.makeRequest({
                body: {
                    source: 'window-error',
                    name: 'TypeError',
                    message: 'Cannot read properties of undefined (reading "map")',
                    pathname: '/beheer/leden/45708e38-ed0e-4d8f-afd8-1fb10dd740d3?unlistedSecretParam=LEAK_ME_NOT#hashSecret',
                    queryKeys: ['unlistedSecretParam', 'tab'],
                    referrer: 'https://salvemundi.nl/profiel?magicInviteCode=SUPER_SECRET_INVITE#private',
                    filename: 'https://salvemundi.nl/_next/static/chunks/abc123.js?cacheBustSecret=TOP_SECRET',
                },
            })
        );

        assert.equal(res.status, 204);
        assert.equal(h.insertedEvents.length, 1);

        const event = h.insertedEvents[0];
        const serializedEvent = JSON.stringify(event);
        assert.ok(!serializedEvent.includes('LEAK_ME_NOT'));
        assert.ok(!serializedEvent.includes('hashSecret'));
        assert.ok(!serializedEvent.includes('SUPER_SECRET_INVITE'));
        assert.ok(!serializedEvent.includes('TOP_SECRET'));

        assert.equal(event.resourceId, '/beheer/leden/:id');
        assert.equal(event.resourceLabel, '/beheer/leden/45708e38-ed0e-4d8f-afd8-1fb10dd740d3');
        assert.equal(event.actorId, '45708e38-ed0e-4d8f-afd8-1fb10dd740d3');
        assert.equal(event.actorLabel, 'Roan van Mook');
        assert.equal(event.impersonatedBy?.id, 'beheer-99');
        assert.deepEqual(event.metadata.query_keys, ['unlistedSecretParam', 'tab']);
        assert.equal(event.metadata.referrer, '/profiel');
    });

    it('rejects cross-site/origin mismatches, oversized payloads, invalid JSON, and rate-limited requests', async () => {
        const h = await createRouteHarness();

        const crossSite = await h.POST(
            h.makeRequest({
                headers: { 'sec-fetch-site': 'cross-site' },
                body: { source: 'window-error', message: 'Boom', pathname: '/' },
            })
        );
        assert.equal(crossSite.status, 403);

        const wrongOrigin = await h.POST(
            h.makeRequest({
                headers: { origin: 'https://evil.example.com' },
                body: { source: 'window-error', message: 'Boom', pathname: '/' },
            })
        );
        assert.equal(wrongOrigin.status, 403);

        const emptyBody = await h.POST(h.makeRequest({ rawText: '' }));
        assert.equal(emptyBody.status, 400);

        const badJson = await h.POST(h.makeRequest({ rawText: '{not-json' }));
        assert.equal(badJson.status, 400);

        const invalidSchema = await h.POST(
            h.makeRequest({ body: { source: 'unknown', message: '', pathname: '' } })
        );
        assert.equal(invalidSchema.status, 400);

        const oversized = await h.POST(h.makeRequest({ rawText: 'x'.repeat(40_000) }));
        assert.equal(oversized.status, 413);

        assert.equal(h.insertedEvents.length, 0);

        const limitedHarness = await createRouteHarness({ rateLimited: true });
        const limitedRes = await limitedHarness.POST(
            limitedHarness.makeRequest({
                body: { source: 'window-error', message: 'Boom', pathname: '/' },
            })
        );
        assert.equal(limitedRes.status, 429);
        assert.equal(limitedRes.headers.get('Retry-After'), '42');
    });

    it('falls back to bounded in-memory rate limiting when Redis is unavailable', async () => {
        const h = await createRouteHarness({ redisDown: true });

        for (let i = 0; i < 20; i += 1) {
            const okRes = await h.POST(
                h.makeRequest({
                    body: { source: 'window-error', message: `Err ${i}`, pathname: '/' },
                })
            );
            assert.equal(okRes.status, 204);
        }

        const blockedRes = await h.POST(
            h.makeRequest({
                body: { source: 'window-error', message: 'Err 21', pathname: '/' },
            })
        );
        assert.equal(blockedRes.status, 429);
        assert.equal(h.insertedEvents.length, 20);
    });

    it('ignores NEXT_REDIRECT, NEXT_NOT_FOUND, ResizeObserver, AbortError, and browser extension scripts', async () => {
        const h = await createRouteHarness();

        const ignorablePayloads = [
            { source: 'error-boundary', message: 'NEXT_REDIRECT', digest: 'NEXT_REDIRECT;replace;/login', pathname: '/profiel' },
            { source: 'error-boundary', message: 'NEXT_NOT_FOUND', digest: 'NEXT_NOT_FOUND', pathname: '/onbekend' },
            { source: 'window-error', message: 'ResizeObserver loop completed with undelivered notifications.', pathname: '/' },
            { source: 'unhandled-rejection', name: 'AbortError', message: 'The user aborted a request.', pathname: '/activiteiten' },
            { source: 'window-error', message: 'Injected failure', filename: 'chrome-extension://abcdef/content.js', pathname: '/' },
        ];

        for (const body of ignorablePayloads) {
            const res = await h.POST(h.makeRequest({ body }));
            assert.equal(res.status, 204);
        }

        assert.equal(h.insertedEvents.length, 0);
    });

    it('guards chunk auto-reload with sessionStorage cooldown to prevent reload loops and handles blocked storage', async () => {
        const storage = new Map();
        const timers = [];
        let reloads = 0;

        const windowMock = {
            location: {
                origin: 'https://salvemundi.nl',
                pathname: '/activiteiten/bierproeverij',
                href: 'https://salvemundi.nl/activiteiten/bierproeverij?customSecret=123',
                reload() {
                    reloads += 1;
                },
            },
            document: { referrer: 'https://salvemundi.nl/activiteiten?foo=bar' },
            sessionStorage: {
                getItem(k) {
                    return storage.get(k) ?? null;
                },
                setItem(k, v) {
                    storage.set(k, v);
                },
            },
            setTimeout(fn, delay) {
                timers.push({ fn, delay });
                return timers.length;
            },
        };

        const mod1 = await loadClientReportingModule(windowMock);
        assert.equal(mod1.attemptChunkErrorRecovery('/activiteiten/bierproeverij'), true);
        assert.equal(timers.length, 1);
        timers[0].fn();
        assert.equal(reloads, 1);

        // Simulate the reloaded page encountering the same chunk failure within 60s
        const mod2 = await loadClientReportingModule(windowMock);
        assert.equal(mod2.attemptChunkErrorRecovery('/activiteiten/bierproeverij'), false);
        assert.equal(timers.length, 1);

        // Navigating to a different route still permits one recovery attempt
        assert.equal(mod2.attemptChunkErrorRecovery('/commissies'), true);
        assert.equal(timers.length, 2);

        // Blocked sessionStorage (e.g. strict privacy mode) must never loop
        const blockedStorageWindow = {
            ...windowMock,
            sessionStorage: {
                getItem() {
                    throw new Error('SecurityError');
                },
                setItem() {
                    throw new Error('SecurityError');
                },
            },
        };
        const mod3 = await loadClientReportingModule(blockedStorageWindow);
        assert.equal(mod3.attemptChunkErrorRecovery('/activiteiten/bierproeverij'), false);
    });

    it('deduplicates identical client reports and sends only query key names via keepalive fetch', async () => {
        const fetchCalls = [];
        const windowMock = {
            location: {
                origin: 'https://salvemundi.nl',
                pathname: '/activiteiten/bierproeverij',
                href: 'https://salvemundi.nl/activiteiten/bierproeverij?token=secret-qr-999&status=paid#top',
                reload() {},
            },
            document: { referrer: 'https://salvemundi.nl/activiteiten?filter=secret' },
            sessionStorage: { getItem: () => null, setItem: () => {} },
            setTimeout: () => 1,
            fetch: async (url, init) => {
                fetchCalls.push({ url, init });
                return { ok: true };
            },
        };

        const mod = await loadClientReportingModule(windowMock);
        const err = new Error('Failed to load chunk /_next/static/chunks/0k372y4iizcge.js');
        err.name = 'ChunkLoadError';

        // Successful one-time auto-reload must NOT report noise to /api/client-errors
        mod.reportClientError({ source: 'error-boundary', error: err, autoReloaded: true });
        assert.equal(fetchCalls.length, 0);

        // Only unrecovered failures (loop-guard hit -> autoReloaded: false) are reported & deduped
        mod.reportClientError({ source: 'error-boundary', error: err, autoReloaded: false });
        mod.reportClientError({ source: 'error-boundary', error: err, autoReloaded: false });

        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].url, '/api/client-errors');
        assert.equal(fetchCalls[0].init.keepalive, true);

        const rawBody = fetchCalls[0].init.body;
        assert.ok(!rawBody.includes('secret-qr-999'));
        assert.ok(!rawBody.includes('#top'));
        assert.ok(!rawBody.includes('filter=secret'));

        const parsedBody = JSON.parse(rawBody);
        assert.deepEqual(parsedBody.queryKeys, ['token', 'status']);
        assert.equal(parsedBody.referrer, '/activiteiten');

        // Raw error messages (including minified React errors, DB errors, and Server Action hashes/URLs) must never leak to UI
        const serverActionMessage =
            'Server Action "60151507f9f72e4342b970004e13bf929556069781" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action';

        assert.equal(mod.isServerActionMismatchError('Failed to find Server Action "abc"'), true);
        assert.equal(mod.isServerActionMismatchError(new Error(serverActionMessage)), true);
        assert.equal(mod.isServerActionMismatchError(new Error('ECONNREFUSED 127.0.0.1:5432')), false);

        const friendlyReact = mod.resolveUserFriendlyErrorDescription({
            errorMessage: 'Minified React error #441; visit https://react.dev/errors/441',
            chunkError: false,
        });
        assert.ok(!friendlyReact.includes('Minified React error'));
        assert.ok(!friendlyReact.includes('https://react.dev'));
        assert.ok(friendlyReact.includes('ICT-commissie'));

        const friendlyTechnical = mod.resolveUserFriendlyErrorDescription({
            errorMessage: 'ECONNREFUSED 127.0.0.1:5432',
            chunkError: false,
        });
        assert.ok(!friendlyTechnical.includes('ECONNREFUSED'));
        assert.ok(!friendlyTechnical.includes('127.0.0.1'));
        assert.ok(friendlyTechnical.includes('ICT-commissie'));

        const friendlyServerAction = mod.resolveUserFriendlyErrorDescription({
            errorMessage: serverActionMessage,
            chunkError: false,
            description: 'Aangepaste beschrijving',
        });
        assert.ok(!friendlyServerAction.includes('60151507'));
        assert.ok(!friendlyServerAction.includes('https://nextjs.org'));
        assert.ok(friendlyServerAction.includes('Ververs de pagina'));

        const friendlyCustom = mod.resolveUserFriendlyErrorDescription({
            errorMessage: 'ECONNREFUSED 127.0.0.1:5432',
            chunkError: false,
            description: 'Onze servers konden je lidmaatschapsgegevens niet ophalen.',
        });
        assert.equal(friendlyCustom, 'Onze servers konden je lidmaatschapsgegevens niet ophalen.');
    });

    it('filters offline users, third-party script origins, React warnings, and caps unique errors at 10 per session', async () => {
        const storage = new Map();
        const fetchCalls = [];
        const windowMock = {
            location: {
                origin: 'https://salvemundi.nl',
                pathname: '/beheer/commissies',
                href: 'https://salvemundi.nl/beheer/commissies',
                reload() {},
            },
            document: { referrer: '' },
            sessionStorage: {
                getItem: (k) => (storage.has(k) ? storage.get(k) : null),
                setItem: (k, v) => {
                    storage.set(k, v);
                },
            },
            setTimeout: () => 1,
            fetch: async (url, init) => {
                fetchCalls.push({ url, init });
                return { ok: true };
            },
        };

        const mod = await loadClientReportingModule(windowMock);

        assert.equal(
            mod.isIgnorableClientError({
                message: 'Failed to fetch',
                isOffline: true,
                appOrigin: 'https://salvemundi.nl',
            }),
            true
        );

        assert.equal(
            mod.isIgnorableClientError({
                message: 'Uncaught ReferenceError: widget is not defined',
                filename: 'https://cdn.third-party.example/widget.js',
                stack: 'ReferenceError: widget is not defined\n    at https://cdn.third-party.example/widget.js:1:42',
                appOrigin: 'https://salvemundi.nl',
            }),
            true
        );

        assert.equal(
            mod.extractReportableConsoleError(['Warning: Each child in a list should have a unique key'], 'https://salvemundi.nl'),
            null
        );

        const realErr = new TypeError('Cannot read properties of undefined');
        const extracted = mod.extractReportableConsoleError(['Committees failed', realErr], 'https://salvemundi.nl');
        assert.ok(extracted);
        assert.equal(extracted.name, 'TypeError');

        for (let i = 1; i <= 14; i += 1) {
            mod.reportClientError({
                source: 'window-error',
                message: `Unique failure #${i}`,
                filename: 'https://salvemundi.nl/_next/static/chunks/app.js',
            });
        }
        assert.equal(fetchCalls.length, 10);
    });

    it('routes console-error to telemetry stream, skips DB writes when telemetry is disabled, and rejects cross-origin referer', async () => {
        const enabledHarness = await createRouteHarness({ telemetryEnabled: true });
        const consoleRes = await enabledHarness.POST(
            enabledHarness.makeRequest({
                body: {
                    source: 'console-error',
                    name: 'TypeError',
                    message: 'Unexpected state in island',
                    pathname: '/beheer/commissies',
                },
            })
        );
        assert.equal(consoleRes.status, 204);
        assert.equal(enabledHarness.insertedEvents.length, 1);
        assert.equal(enabledHarness.insertedEvents[0].action, 'frontend.client_error.console_error');
        assert.equal(enabledHarness.insertedEvents[0].stream, 'telemetry');

        const disabledHarness = await createRouteHarness({ telemetryEnabled: false });
        const skippedRes = await disabledHarness.POST(
            disabledHarness.makeRequest({
                body: {
                    source: 'error-boundary',
                    name: 'Error',
                    message: 'Dev error should not write to shared DB',
                    pathname: '/beheer/commissies',
                },
            })
        );
        assert.equal(skippedRes.status, 204);
        assert.equal(disabledHarness.insertedEvents.length, 0);

        const crossRefererRes = await enabledHarness.POST(
            enabledHarness.makeRequest({
                headers: {
                    origin: '',
                    referer: 'https://evil.example/phish',
                },
                body: {
                    source: 'window-error',
                    message: 'Should be blocked',
                    pathname: '/',
                },
            })
        );
        assert.equal(crossRefererRes.status, 403);
    });

    it('does not misclassify runtime errors from /_next/static/chunks/ as ChunkLoadError and ignores stackless Load failed', async () => {
        const h = await createRouteHarness();

        const runtimeRes = await h.POST(
            h.makeRequest({
                body: {
                    source: 'window-error',
                    name: 'IndexSizeError',
                    message: "Uncaught IndexSizeError: Failed to set the 'volume' property on 'HTMLMediaElement': The volume provided (-0.0052875) is outside the range [0, 1].",
                    filename: 'https://salvemundi.nl/_next/static/chunks/1s21bcsq0udni.js',
                    lineno: 1,
                    colno: 23609,
                    pathname: '/profiel/wrapped',
                    autoReloaded: false,
                },
            })
        );
        assert.equal(runtimeRes.status, 204);
        assert.equal(h.insertedEvents.length, 1);
        assert.equal(h.insertedEvents[0].action, 'frontend.client_error.runtime');

        const stacklessLoadFailed = await h.POST(
            h.makeRequest({
                body: {
                    source: 'error-boundary',
                    name: 'TypeError',
                    message: 'Load failed',
                    pathname: '/',
                },
            })
        );
        assert.equal(stacklessLoadFailed.status, 204);
        assert.equal(h.insertedEvents.length, 1);

        const loadFailedWithStack = await h.POST(
            h.makeRequest({
                body: {
                    source: 'error-boundary',
                    name: 'TypeError',
                    message: 'Load failed',
                    stack: 'TypeError: Load failed\n    at https://salvemundi.nl/_next/static/chunks/app.js:1:42',
                    pathname: '/',
                },
            })
        );
        assert.equal(loadFailedWithStack.status, 204);
        assert.equal(h.insertedEvents.length, 2);
        assert.equal(h.insertedEvents[1].action, 'frontend.client_error.boundary');
    });

    it('resolves public origin via x-forwarded-host and x-forwarded-proto behind reverse proxy (0.0.0.0:3000)', async () => {
        const proxyHarness = await createRouteHarness({ telemetryEnabled: true });
        const proxyRes = await proxyHarness.POST(
            proxyHarness.makeRequest({
                origin: 'https://salvemundi.nl',
                nextUrlOrigin: 'http://0.0.0.0:3000',
                headers: {
                    'x-forwarded-host': 'salvemundi.nl',
                    'x-forwarded-proto': 'https',
                    host: '0.0.0.0:3000',
                },
                body: {
                    source: 'window-error',
                    name: 'TypeError',
                    message: 'Crash behind reverse proxy',
                    pathname: '/activiteiten',
                },
            })
        );
        assert.equal(proxyRes.status, 204);
        assert.equal(proxyHarness.insertedEvents.length, 1);
    });
});
