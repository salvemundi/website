import 'server-only';
import { db } from '@salvemundi/db';
import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

/**
 * Elk e-mailadres (kleine letters) met het account waar het bij hoort.
 * Een lid kan van @lid.salvemundi.nl naar @salvemundi.nl zijn gegaan (of andersom); oude aanmeldingen staan dan
 * nog op het vorige adres. Dat adres telt mee, behalve als een ander account het zelf gebruikt.
 * Elk adres komt zo hooguit één keer voor.
 */
export const ACCOUNT_EMAILS = sql`
    SELECT du.id::text AS id, LOWER(du.email) AS email
    FROM directus_users du
    WHERE du.email IS NOT NULL
    UNION ALL
    SELECT alias.id, alias.email
    FROM (
        SELECT id::text AS id, CASE
            WHEN LOWER(email) LIKE '%@lid.salvemundi.nl' THEN REPLACE(LOWER(email), '@lid.salvemundi.nl', '@salvemundi.nl')
            WHEN LOWER(email) LIKE '%@salvemundi.nl' THEN REPLACE(LOWER(email), '@salvemundi.nl', '@lid.salvemundi.nl')
        END AS email
        FROM directus_users
    ) alias
    WHERE alias.email IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM directus_users own WHERE LOWER(own.email) = alias.email)
`;

/**
 * Aanmeldingen van vóór deze datum komen vrijwel allemaal uit de imports van 24 april en 8 juli 2026. Hun created_at
 * (en die van hun activiteit) is het importmoment, niet het echte aanmeldmoment. Ze tellen mee als activiteit,
 * maar niet voor statistieken over het tijdstip van aanmelden.
 */
export const SIGNUP_TIMES_RELIABLE_FROM = '2026-07-09T00:00:00Z';

/** ACCOUNT_EMAILS als tabel `acc` voor een leftJoin; koppel met `accountEmailMatches`. */
export const accountEmailsTable = sql`(${ACCOUNT_EMAILS}) AS acc`;

export function accountEmailMatches(email: AnyColumn): SQL {
    return sql`acc.email = LOWER(${email})`;
}

/** Account achter een aanmelding: direct gekoppeld of via het e-mailadres (`acc`). NULL = gast zonder account. */
export function accountIdOf(relation: AnyColumn): SQL<string | null> {
    return sql<string | null>`COALESCE(${relation}::text, acc.id)`;
}

/** Alle adressen waaronder aanmeldingen van dit account kunnen staan. */
export async function getAccountEmailsInternal(userId: string, sessionEmail: string): Promise<string[]> {
    const rows = await db.execute<{ email: string }>(sql`SELECT a.email FROM (${ACCOUNT_EMAILS}) a WHERE a.id = ${userId}`);
    return [...new Set([sessionEmail.toLowerCase(), ...rows.map((r) => r.email)])];
}
