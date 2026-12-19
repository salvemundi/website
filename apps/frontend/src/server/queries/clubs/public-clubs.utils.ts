import type { Club } from '@salvemundi/validations/schema/clubs.zod';

export type PublicClub = Club & {
    has_whatsapp: boolean;
    has_discord: boolean;
};

function hasNonEmptyLink(value: string | null | undefined): boolean {
    return typeof value === 'string' && value.trim().length > 0;
}

export function sanitizeClubsForViewer(clubs: Club[], isMember: boolean): PublicClub[] {
    return clubs.map((club) => {
        const hasWhatsapp = hasNonEmptyLink(club.whatsapp_link);
        const hasDiscord = hasNonEmptyLink(club.discord_link);

        return {
            ...club,
            whatsapp_link: isMember && hasWhatsapp ? club.whatsapp_link : null,
            discord_link: isMember && hasDiscord ? club.discord_link : null,
            has_whatsapp: hasWhatsapp,
            has_discord: hasDiscord,
        };
    });
}
