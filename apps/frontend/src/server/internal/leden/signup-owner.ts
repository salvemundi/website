import 'server-only';
import { type AnyColumn, eq, or, sql, type SQL } from 'drizzle-orm';

type SignupTable = { directus_relations: AnyColumn } & ({ participant_email: AnyColumn } | { email: AnyColumn });

export interface SignupOwner {
    id?: string | null;
    email?: string | null;
}

/**
 * A signup belongs to a member when it is linked to their account or uses their email address.
 * To return signup data, take the owner from the session or a verified token, never from user input.
 */
export function signupOwnerWhere(table: SignupTable, owner: SignupOwner): SQL {
    const emailColumn = 'participant_email' in table ? table.participant_email : table.email;
    const email = owner.email?.trim();

    return or(
        owner.id ? eq(table.directus_relations, owner.id) : undefined,
        email ? sql`LOWER(${emailColumn}) = LOWER(${email})` : undefined
    ) ?? sql`FALSE`;
}
