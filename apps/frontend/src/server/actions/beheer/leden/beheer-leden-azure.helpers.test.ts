import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildAzureGroupMembershipRequest,
    isLastAzureGroupOwnerError,
    LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE,
    requestAzureGroupMembershipChange,
    sanitizeAzureErrorReason,
    type AzureHttpErrorInfo,
} from './beheer-leden-azure.helpers';

void describe('beheer-leden-azure.helpers', () => {
    void describe('buildAzureGroupMembershipRequest', () => {
        void it('bouwt voor remove een DELETE-request zonder Content-Type-header en zonder body', () => {
            const req = buildAzureGroupMembershipRequest('group-123', 'user-456', 'remove');

            assert.equal(req.path, '/api/groups/group-123/members/user-456');
            assert.equal(req.init.method, 'DELETE');
            assert.equal(req.init.body, undefined);
            const headers = new Headers(req.init.headers);
            assert.equal(headers.has('content-type'), false);
        });

        void it('bouwt voor add een POST-request met Content-Type: application/json en geldige JSON-body', () => {
            const req = buildAzureGroupMembershipRequest('group-123', 'user-456', 'add');

            assert.equal(req.path, '/api/groups/group-123/members');
            assert.equal(req.init.method, 'POST');
            const headers = new Headers(req.init.headers);
            assert.equal(headers.get('content-type'), 'application/json');
            assert.equal(typeof req.init.body, 'string');
            assert.deepEqual(JSON.parse(String(req.init.body)), { userId: 'user-456' });
        });
    });

    void describe('requestAzureGroupMembershipChange', () => {
        void it('stuurt bij remove DELETE op zowel owners als members zonder Content-Type en slaagt bij 200', async () => {
            const capturedCalls: { path: string; init: RequestInit }[] = [];

            const result = await requestAzureGroupMembershipChange({
                azureGroupId: 'grp-1',
                userId: 'usr-1',
                action: 'remove',
                fetchService: async (path, init) => {
                    capturedCalls.push({ path, init });
                    return { ok: true, response: new Response(JSON.stringify({ success: true }), { status: 200 }) };
                },
            });

            assert.deepEqual(result, { ok: true });
            assert.equal(capturedCalls.length, 2);
            assert.equal(capturedCalls.at(0)?.path, '/api/groups/grp-1/owners/usr-1');
            assert.equal(capturedCalls.at(1)?.path, '/api/groups/grp-1/members/usr-1');
            for (const call of capturedCalls) {
                assert.equal(call.init.method, 'DELETE');
                assert.equal(call.init.body, undefined);
                assert.equal(new Headers(call.init.headers).has('content-type'), false);
            }
        });

        void it('stuurt bij add een POST met JSON-header en geldige body en slaagt bij 200', async () => {
            let capturedPath = '';
            let capturedInit: RequestInit = {};

            const result = await requestAzureGroupMembershipChange({
                azureGroupId: 'grp-1',
                userId: 'usr-1',
                action: 'add',
                fetchService: async (path, init) => {
                    capturedPath = path;
                    capturedInit = init;
                    return { ok: true, response: new Response(JSON.stringify({ success: true }), { status: 200 }) };
                },
            });

            assert.deepEqual(result, { ok: true });
            assert.equal(capturedPath, '/api/groups/grp-1/members');
            assert.equal(capturedInit.method, 'POST');
            assert.equal(new Headers(capturedInit.headers).get('content-type'), 'application/json');
            assert.deepEqual(JSON.parse(String(capturedInit.body)), { userId: 'usr-1' });
        });

        void it('breekt af vóór /members/ met duidelijke melding als gebruiker laatste Azure-owner is', async () => {
            const calledPaths: string[] = [];

            const result = await requestAzureGroupMembershipChange({
                azureGroupId: 'grp-1',
                userId: 'usr-1',
                action: 'remove',
                fetchService: async (path) => {
                    calledPaths.push(path);
                    return {
                        ok: true,
                        response: new Response(
                            JSON.stringify({
                                error: 'Failed to remove owner',
                                details: 'The group must have at least one owner, hence this owner cannot be removed.',
                            }),
                            { status: 500 }
                        ),
                    };
                },
            });

            assert.equal(result.ok, false);
            assert.equal(result.error, LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE);
            assert.deepEqual(calledPaths, ['/api/groups/grp-1/owners/usr-1']);
            assert.equal(isLastAzureGroupOwnerError('The group must have at least one owner'), true);
        });

        void it('geeft een fout terug en logt gesanitizede reden bij 400-response', async () => {
            const loggedErrors: AzureHttpErrorInfo[] = [];

            const result = await requestAzureGroupMembershipChange({
                azureGroupId: 'grp-1',
                userId: 'usr-1',
                action: 'remove',
                fetchService: async (path) => ({
                    ok: true,
                    response: path.includes('/owners/')
                        ? new Response(JSON.stringify({ success: true }), { status: 200 })
                        : new Response(
                            JSON.stringify({
                                code: 'FST_ERR_CTP_EMPTY_JSON_BODY',
                                error: 'Bad Request',
                                message: "Body cannot be empty when content-type is set to 'application/json'",
                            }),
                            { status: 400 }
                        ),
                }),
                onHttpError: (info) => {
                    loggedErrors.push(info);
                },
            });

            assert.equal(result.ok, false);
            assert.equal(result.error, 'Fout bij communicatie met de Azure Management service.');
            assert.equal(loggedErrors.length, 1);
            assert.equal(loggedErrors.at(0)?.status, 400);
            assert.equal(loggedErrors.at(0)?.action, 'remove');
            assert.match(loggedErrors.at(0)?.reason ?? '', /FST_ERR_CTP_EMPTY_JSON_BODY/);
        });

        void it('geeft een fout terug en anonimiseert PII/tokens bij 500-response', async () => {
            const loggedErrors: AzureHttpErrorInfo[] = [];

            const result = await requestAzureGroupMembershipChange({
                azureGroupId: 'grp-1',
                userId: 'usr-1',
                action: 'add',
                fetchService: async () => ({
                    ok: true,
                    response: new Response(
                        JSON.stringify({
                            error: 'Failed for user jan@salvemundi.nl (11111111-2222-3333-4444-555555555555) with Bearer secret123',
                        }),
                        { status: 500 }
                    ),
                }),
                onHttpError: (info) => {
                    loggedErrors.push(info);
                },
            });

            assert.equal(result.ok, false);
            assert.equal(loggedErrors.length, 1);
            assert.equal(loggedErrors.at(0)?.status, 500);
            assert.equal(loggedErrors.at(0)?.action, 'add');
            const reason = loggedErrors.at(0)?.reason ?? '';
            assert.equal(reason.includes('jan@salvemundi.nl'), false);
            assert.equal(reason.includes('11111111-2222-3333-4444-555555555555'), false);
            assert.equal(reason.includes('secret123'), false);
        });
    });

    void describe('sanitizeAzureErrorReason', () => {
        void it('valt terug op HTTP-status bij lege body', () => {
            assert.equal(sanitizeAzureErrorReason('', 502), 'HTTP 502');
        });
    });
});
