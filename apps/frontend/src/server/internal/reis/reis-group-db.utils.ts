import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, asc, eq, ne, notInArray, sql } from 'drizzle-orm';
import {
    tripGroupSchema,
    type CreateTripGroupInput,
    type TripGroup,
    type TripGroupType,
    type UpdateTripGroupInput,
} from '@salvemundi/validations/schema/beheer-trip.zod';
import {
    assignSignupToGroupWithExecutor,
    type AssignSignupToGroupInput,
    type AssignSignupToGroupResult,
} from './reis-group-assignment';

function mapTripGroupRow(raw: typeof schema.trip_groups.$inferSelect): TripGroup {
    return tripGroupSchema.parse({
        ...raw,
        notes: raw.notes ?? null,
    });
}

export async function fetchTripGroupsDb(tripId: number, type?: TripGroupType): Promise<TripGroup[]> {
    const conditions = [eq(schema.trip_groups.trip_id, tripId)];
    if (type) {
        conditions.push(eq(schema.trip_groups.type, type));
    }

    const rows = await db
        .select()
        .from(schema.trip_groups)
        .where(and(...conditions))
        .orderBy(asc(schema.trip_groups.display_order), asc(schema.trip_groups.id));

    return rows.map(mapTripGroupRow);
}

export async function fetchTripGroupByIdDb(groupId: number): Promise<TripGroup | null> {
    const rows = await db
        .select()
        .from(schema.trip_groups)
        .where(eq(schema.trip_groups.id, groupId))
        .limit(1);

    if (rows.length === 0) return null;
    return mapTripGroupRow(rows[0]);
}

export async function createTripGroupDb(input: CreateTripGroupInput): Promise<TripGroup> {
    const now = new Date().toISOString();
    const [created] = await db
        .insert(schema.trip_groups)
        .values({
            trip_id: input.trip_id,
            type: input.type,
            name: input.name,
            capacity: input.capacity,
            notes: input.notes ?? null,
            is_locked: input.is_locked,
            display_order: input.display_order,
            created_at: now,
            updated_at: now,
        })
        .returning();

    return mapTripGroupRow(created);
}

export async function updateTripGroupDb(input: UpdateTripGroupInput): Promise<TripGroup | null> {
    const { id, ...rest } = input;
    const updatePayload: Partial<typeof schema.trip_groups.$inferInsert> = {
        updated_at: new Date().toISOString(),
    };

    if (rest.name !== undefined) updatePayload.name = rest.name;
    if (rest.capacity !== undefined) updatePayload.capacity = rest.capacity;
    if (rest.notes !== undefined) updatePayload.notes = rest.notes;
    if (rest.is_locked !== undefined) updatePayload.is_locked = rest.is_locked;
    if (rest.display_order !== undefined) updatePayload.display_order = rest.display_order;

    const rows = await db
        .update(schema.trip_groups)
        .set(updatePayload)
        .where(eq(schema.trip_groups.id, id))
        .returning();

    if (rows.length === 0) return null;
    return mapTripGroupRow(rows[0]);
}

export async function deleteTripGroupDb(groupId: number): Promise<boolean> {
    const result = await db
        .delete(schema.trip_groups)
        .where(eq(schema.trip_groups.id, groupId));

    return result.count > 0;
}

export async function assignSignupToGroup(
    input: AssignSignupToGroupInput
): Promise<AssignSignupToGroupResult> {
    return db.transaction(async (tx) => {
        return assignSignupToGroupWithExecutor(
            {
                getSignup: async (signupId) => {
                    const rows = await tx
                        .select({
                            id: schema.trip_signups.id,
                            trip_id: schema.trip_signups.trip_id,
                            status: schema.trip_signups.status,
                            deposit_paid: schema.trip_signups.deposit_paid,
                            room_id: schema.trip_signups.room_id,
                            bus_id: schema.trip_signups.bus_id,
                        })
                        .from(schema.trip_signups)
                        .where(eq(schema.trip_signups.id, signupId))
                        .limit(1);

                    return rows[0] ?? null;
                },
                lockGroup: async (groupId) => {
                    const rows = await tx
                        .select({
                            id: schema.trip_groups.id,
                            trip_id: schema.trip_groups.trip_id,
                            type: schema.trip_groups.type,
                            name: schema.trip_groups.name,
                            capacity: schema.trip_groups.capacity,
                            is_locked: schema.trip_groups.is_locked,
                        })
                        .from(schema.trip_groups)
                        .where(eq(schema.trip_groups.id, groupId))
                        .for('update')
                        .limit(1);

                    return rows[0] ?? null;
                },
                countOccupied: async (tripId, type, groupId, excludeSignupId) => {
                    const groupColumn = type === 'room' ? schema.trip_signups.room_id : schema.trip_signups.bus_id;
                    const rows = await tx
                        .select({ count: sql<number>`count(*)::int` })
                        .from(schema.trip_signups)
                        .where(
                            and(
                                eq(schema.trip_signups.trip_id, tripId),
                                eq(groupColumn, groupId),
                                ne(schema.trip_signups.id, excludeSignupId),
                                notInArray(schema.trip_signups.status, ['cancelled', 'waitlist'])
                            )
                        );

                    return Number(rows[0]?.count ?? 0);
                },
                setSignupGroup: async (signupId, type, groupId) => {
                    const patch = type === 'room' ? { room_id: groupId } : { bus_id: groupId };
                    await tx
                        .update(schema.trip_signups)
                        .set({
                            ...patch,
                            updated_at: new Date().toISOString(),
                        })
                        .where(eq(schema.trip_signups.id, signupId));
                },
            },
            input
        );
    });
}
