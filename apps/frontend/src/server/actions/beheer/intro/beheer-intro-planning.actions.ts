'use server';

import { z } from 'zod';
import 'server-only';
import { revalidatePath } from 'next/cache';
import { introPlanningFormSchema, type IntroPlanningItem } from '@salvemundi/validations/schema/intro.zod';
import { getIntroPlanningInternal } from '@/server/queries/intro/beheer-intro.queries';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

interface IntroPlanningDbResult {
    id: number | string;
    date?: string | null;
    time_start?: string | null;
    title?: string | null;
    description?: string | null;
    day?: string | null;
    location?: string | null;
}

export async function getIntroPlanning(): Promise<IntroPlanningItem[]> {
    await requireBeheerFeature('intro');
    return getIntroPlanningInternal();
}

type UpsertPlanningResult = {
    success: boolean;
    data?: IntroPlanningItem;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

const executeUpsertIntroPlanning = withBeheerAction<
    Partial<IntroPlanningItem>,
    Partial<IntroPlanningItem>,
    UpsertPlanningResult
>({
    actionName: 'beheer-intro-planning.upsertIntroPlanning',
    feature: 'intro',
    fallbackErrorMessage: 'Opslaan mislukt.',
    audit: { action: 'intro.planning.saved' },
    handler: async (item, ctx) => {
        const validated = introPlanningFormSchema.safeParse(item);
        if (!validated.success) {
            const fieldErrors = z.flattenError(validated.error).fieldErrors;
            return {
                success: false,
                error: `Validatie mislukt: ${Object.keys(fieldErrors).join(', ')}`,
                fieldErrors,
            };
        }

        const { date, ...rest } = validated.data;
        const id = item.id ? Number(item.id) : undefined;

        let day = rest.day || 'Onbekend';
        if (date) {
            try {
                const d = new Date(date);
                if (!isNaN(d.getTime())) {
                    day = d.toLocaleDateString('nl-NL', { weekday: 'long' });
                }
            } catch (error) {
                safeConsoleError('[intro-planning.actions.ts][upsertIntroPlanning] Error calculating day:', error);
            }
        }

        const payload = { ...rest, date, day };

        let result: IntroPlanningDbResult;
        if (id) {
            const updated = await db
                .update(schema.intro_planning)
                .set(payload)
                .where(eq(schema.intro_planning.id, id))
                .returning();
            result = updated[0] as unknown as IntroPlanningDbResult;
        } else {
            const inserted = await db.insert(schema.intro_planning).values(payload).returning();
            result = inserted[0] as unknown as IntroPlanningDbResult;
        }

        ctx.setAudit({
            resource: {
                type: 'intro_planning',
                id: String(result.id),
                label: result.title || `Planning #${result.id}`,
            },
            after: {
                title: result.title,
                date: result.date,
                time_start: result.time_start,
                day: result.day,
                location: result.location,
            },
            metadata: { mode: id ? 'update' : 'create' },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/qr-code');
        return {
            success: true,
            data: {
                id: Number(result.id),
                date: result.date || '',
                time_start: result.time_start || '',
                title: result.title || '',
                description: result.description || '',
                day: result.day || '',
                location: result.location || null,
            } as IntroPlanningItem,
        };
    },
});

export async function upsertIntroPlanning(item: Partial<IntroPlanningItem>): Promise<UpsertPlanningResult> {
    return executeUpsertIntroPlanning(item);
}

const executeDeleteIntroPlanning = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-planning.deleteIntroPlanning',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.planning.deleted' },
    handler: async (id, ctx) => {
        const existing = await db
            .select({ title: schema.intro_planning.title })
            .from(schema.intro_planning)
            .where(eq(schema.intro_planning.id, id))
            .limit(1);

        await db.delete(schema.intro_planning).where(eq(schema.intro_planning.id, id));

        ctx.setAudit({
            resource: {
                type: 'intro_planning',
                id: String(id),
                label: existing[0]?.title || `Planning #${id}`,
            },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/qr-code');
        return { success: true };
    },
});

export async function deleteIntroPlanning(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteIntroPlanning(id);
}
