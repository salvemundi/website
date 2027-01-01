import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildIcsResponse } from './ics';

const MAX_LINE_BYTES = 75;

async function buildFeedLines(title: string, description?: string): Promise<string[]> {
    const response = buildIcsResponse(
        [{ uid: 'test', title, description, date: '2027-01-14', timeStart: '20:00' }],
        'Test',
        { filename: 'test.ics' },
    );
    const bytes = await response.arrayBuffer();
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).split('\r\n');
}

function assertValidFolding(lines: string[], expectedLine: string): void {
    for (const line of lines) {
        assert.ok(!line.includes('\uFFFD'), `vervangteken in: ${line}`);
        assert.ok(Buffer.byteLength(line, 'utf8') <= MAX_LINE_BYTES, `te lange regel: ${line}`);
    }
    assert.ok(lines.join('\r\n').replaceAll('\r\n ', '').split('\r\n').includes(expectedLine));
}

void describe('ICS-regels vouwen', () => {
    void it('houdt een emoji heel op elke positie rond de regelgrens', async () => {
        for (let offset = 0; offset <= 160; offset++) {
            const title = `${'a'.repeat(offset)}💸${'b'.repeat(160 - offset)}`;
            assertValidFolding(await buildFeedLines(title), `SUMMARY:${title}`);
        }
    });

    void it('vouwt lange tekst met tekens van één tot vier bytes en samengestelde emoji', async () => {
        const text = 'Gala 💸 café € 👩‍👩‍👧 🇳🇱 feest 🎉🎉🎉 '.repeat(12);
        assertValidFolding(await buildFeedLines(text, text), `SUMMARY:${text}`);
        assertValidFolding(await buildFeedLines(text, text), `DESCRIPTION:${text}`);
    });

    void it('vouwt pas boven 75 bytes', async () => {
        const fits = 'a'.repeat(MAX_LINE_BYTES - 'SUMMARY:'.length);
        assert.ok((await buildFeedLines(fits)).includes(`SUMMARY:${fits}`));

        const lines = await buildFeedLines(`${fits}b`);
        assert.equal(lines[lines.indexOf(`SUMMARY:${fits}`) + 1], ' b');
    });
});
