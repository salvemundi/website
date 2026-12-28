import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Club } from '@salvemundi/validations/schema/clubs.zod';
import { sanitizeClubsForViewer } from './public-clubs.utils';

const sampleClubs: Club[] = [
    {
        id: 1,
        name: 'Gaming Club',
        created_at: '2026-01-01T10:00:00.000Z',
        updated_at: null,
        whatsapp_link: 'https://chat.whatsapp.com/secret-gaming',
        discord_link: 'https://discord.gg/secret-gaming',
        website_link: null,
        description: 'Samen gamen',
        image: null,
    },
    {
        id: 2,
        name: 'Boulderen',
        created_at: '2026-01-02T10:00:00.000Z',
        updated_at: null,
        whatsapp_link: 'https://chat.whatsapp.com/secret-boulder',
        discord_link: '   ',
        website_link: null,
        description: null,
        image: null,
    },
    {
        id: 3,
        name: 'Zonder Links',
        created_at: '2026-01-03T10:00:00.000Z',
        updated_at: null,
        whatsapp_link: null,
        discord_link: null,
        website_link: null,
        description: null,
        image: null,
    },
];

void describe('sanitizeClubsForViewer', () => {
    void it('strips whatsapp_link and discord_link to null for non-members while preserving flags', () => {
        const result = sanitizeClubsForViewer(sampleClubs, false);

        assert.equal(result.length, 3);

        assert.equal(result[0].whatsapp_link, null);
        assert.equal(result[0].discord_link, null);
        assert.equal(result[0].has_whatsapp, true);
        assert.equal(result[0].has_discord, true);

        assert.equal(result[1].whatsapp_link, null);
        assert.equal(result[1].discord_link, null);
        assert.equal(result[1].has_whatsapp, true);
        assert.equal(result[1].has_discord, false);

        assert.equal(result[2].whatsapp_link, null);
        assert.equal(result[2].discord_link, null);
        assert.equal(result[2].has_whatsapp, false);
        assert.equal(result[2].has_discord, false);
    });

    void it('preserves whatsapp_link and discord_link for active members', () => {
        const result = sanitizeClubsForViewer(sampleClubs, true);

        assert.equal(result[0].whatsapp_link, 'https://chat.whatsapp.com/secret-gaming');
        assert.equal(result[0].discord_link, 'https://discord.gg/secret-gaming');
        assert.equal(result[0].has_whatsapp, true);
        assert.equal(result[0].has_discord, true);

        assert.equal(result[1].whatsapp_link, 'https://chat.whatsapp.com/secret-boulder');
        assert.equal(result[1].discord_link, null);
        assert.equal(result[1].has_whatsapp, true);
        assert.equal(result[1].has_discord, false);
    });
});
