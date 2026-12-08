import { describe, expect, it } from 'bun:test';
import { resolveEmailSubject } from '../apps/services/mail-service/src/services/subjects';
import { prepareEmailQrAssets } from '../apps/services/mail-service/src/services/qr-attachments';

describe('mail-service event_reminder', () => {
    it('resolves a proper Dutch subject from SUBJECT_MAP and supports custom event-day subjects', () => {
        expect(resolveEmailSubject('event_reminder')).toBe(
            'Salve Mundi - Herinnering: Je ticket staat klaar!'
        );
        expect(resolveEmailSubject('event_reminder', 'Vandaag: Cantus — je ticket staat klaar!')).toBe(
            'Salve Mundi - Vandaag: Cantus — je ticket staat klaar!'
        );
    });

    it('attaches an inline CID PNG QR for a single activity event_reminder', async () => {
        const fakePng = Buffer.from('fake-png-bytes');
        const requestedTokens: string[] = [];

        const result = await prepareEmailQrAssets(
            'event_reminder',
            { qrToken: 'r-7-activity-token', eventName: 'Cantus' },
            async (token) => {
                requestedTokens.push(token);
                return fakePng;
            }
        );

        expect(requestedTokens).toEqual(['r-7-activity-token']);
        expect(result.renderData.qrCid).toBe('ticket-qr');
        expect(result.attachments).toHaveLength(1);
        expect(result.attachments[0]).toMatchObject({
            contentId: 'ticket-qr',
            contentType: 'image/png',
            isInline: true,
        });
    });

    it('attaches inline CID PNG QRs for every ticket in a pub crawl event_reminder', async () => {
        const fakePng = Buffer.from('fake-png-bytes');
        const requestedTokens: string[] = [];

        const result = await prepareEmailQrAssets(
            'event_reminder',
            {
                eventName: 'Kroegentocht 2026',
                tickets: [
                    { name: 'Tom G.', qrToken: 'pc-qr-1' },
                    { name: 'Eva M.', qrToken: 'pc-qr-2' },
                ],
            },
            async (token) => {
                requestedTokens.push(token);
                return fakePng;
            }
        );

        expect(requestedTokens).toEqual(['pc-qr-1', 'pc-qr-2']);
        expect(result.attachments).toHaveLength(2);
        expect(result.attachments.map(a => a.contentId)).toEqual(['qr-ticket-0', 'qr-ticket-1']);
        expect(result.renderData.tickets).toEqual([
            { name: 'Tom G.', qrToken: 'pc-qr-1', qrCid: 'qr-ticket-0' },
            { name: 'Eva M.', qrToken: 'pc-qr-2', qrCid: 'qr-ticket-1' },
        ]);
    });
});
