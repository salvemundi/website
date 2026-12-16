'use server';

import 'server-only';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { and, asc, isNotNull, notInArray } from 'drizzle-orm';
import { isActiveMember } from '@salvemundi/validations';
import { EXCLUDED_EMAILS } from '@/shared/lib/constants/beheer.constants';
import { withBeheerAction, type ActionFailureResult } from '@/server/actions/action-wrapper';
import { canExportFeature } from '@/shared/lib/permissions';
import { serializeCsvObjects, type CsvExportResult } from '@/shared/lib/utils/csv';

const exportLedenSchema = z.object({
    activeTab: z.enum(['active', 'inactive']).optional().default('active'),
    searchQuery: z.string().max(200).optional().default(''),
});

type ExportLedenInput = z.input<typeof exportLedenSchema>;
type ExportLedenParsed = z.output<typeof exportLedenSchema>;

function formatExpiryDate(dateString: string | Date | null | undefined): string {
    if (!dateString) return 'Onbekend';
    const d = new Date(dateString);
    if (Number.isNaN(d.getTime())) return 'Onbekend';
    return new Intl.DateTimeFormat('nl-NL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).format(d);
}

const executeExportLedenCsv = withBeheerAction<
    ExportLedenInput,
    ExportLedenParsed,
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-leden-export.exportLedenCsvAction',
    feature: 'leden',
    requireLeader: true,
    leaderErrorMessage: 'Alleen bestuur of ICT mogen het ledenoverzicht exporteren.',
    schema: exportLedenSchema,
    validationErrorMessage: 'Ongeldige exportparameters.',
    fallbackErrorMessage: 'Exporteren van leden mislukt.',
    audit: { action: 'leden.export.downloaded' },
    handler: async ({ activeTab, searchQuery }, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'leden')) {
            return { success: false, error: 'Alleen bestuur of ICT mogen het ledenoverzicht exporteren.' };
        }

        const rows = await db
            .select({
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
                email: schema.directus_users.email,
                membership_expiry: schema.directus_users.membership_expiry,
                membership_status: schema.directus_users.membership_status,
                status: schema.directus_users.status,
            })
            .from(schema.directus_users)
            .where(
                and(
                    isNotNull(schema.directus_users.email),
                    notInArray(schema.directus_users.email, EXCLUDED_EMAILS)
                )
            )
            .orderBy(asc(schema.directus_users.last_name), asc(schema.directus_users.first_name));

        const queryLower = searchQuery.trim().toLowerCase();
        const filtered = rows.filter((m) => {
            const active = isActiveMember({
                membership_status: m.membership_status,
                membership_expiry: m.membership_expiry ? String(m.membership_expiry) : null,
            });
            const matchesTab = activeTab === 'active' ? active : !active;
            if (!matchesTab) return false;
            if (!queryLower) return true;

            const fullName = `${m.first_name ?? ''} ${m.last_name ?? ''}`.toLowerCase();
            const email = (m.email ?? '').toLowerCase();
            return fullName.includes(queryLower) || email.includes(queryLower);
        });

        const data = filtered.map((m) => {
            const active = isActiveMember({
                membership_status: m.membership_status,
                membership_expiry: m.membership_expiry ? String(m.membership_expiry) : null,
            });
            return {
                Naam: `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim(),
                Email: m.email ?? '',
                'Lidmaatschap Tot': formatExpiryDate(m.membership_expiry),
                Status: active ? 'Actief' : 'Niet Actief',
            };
        });

        const dateStr = new Date().toISOString().split('T')[0];
        const filename = `Leden_${dateStr}.csv`;
        const csv = serializeCsvObjects(data, {
            headers: ['Naam', 'Email', 'Lidmaatschap Tot', 'Status'],
        });

        ctx.setAudit({
            resource: { type: 'leden_export', id: activeTab, label: `Ledenoverzicht (${activeTab})` },
            metadata: { active_tab: activeTab, row_count: data.length },
        });

        return { success: true, csv, filename, rowCount: data.length };
    },
});

export async function exportLedenCsvAction(
    input: ExportLedenInput
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportLedenCsv(input);
}
