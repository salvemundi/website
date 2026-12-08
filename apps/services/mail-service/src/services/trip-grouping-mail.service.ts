import { type Redis } from 'ioredis';
import { type TripGroupMailAudience } from '@salvemundi/validations';
import { db, schema, eq } from './db.js';
import { MailWorkerService } from './mail-worker.js';
import { buildTripGroupingMailPayloads } from './trip-grouping-mail.utils.js';

export interface QueueTripGroupingMailsResult {
    tripName: string;
    queuedCount: number;
    withoutRoomCount: number;
    withoutBusCount: number;
}

export async function queueTripGroupingMails(
    redis: Redis,
    input: { tripId: number; audience: TripGroupMailAudience }
): Promise<QueueTripGroupingMailsResult | null> {
    const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '').trim();
    if (!publicUrl) {
        throw new Error('PUBLIC_URL is not configured');
    }

    const [tripRows, groupRows, signupRows] = await Promise.all([
        db
            .select({
                id: schema.trips.id,
                name: schema.trips.name,
                is_bus_trip: schema.trips.is_bus_trip,
                allow_group_selection: schema.trips.allow_group_selection,
                show_group_members: schema.trips.show_group_members,
            })
            .from(schema.trips)
            .where(eq(schema.trips.id, input.tripId))
            .limit(1),
        db
            .select({
                id: schema.trip_groups.id,
                type: schema.trip_groups.type,
                name: schema.trip_groups.name,
                notes: schema.trip_groups.notes,
            })
            .from(schema.trip_groups)
            .where(eq(schema.trip_groups.trip_id, input.tripId)),
        db
            .select({
                id: schema.trip_signups.id,
                first_name: schema.trip_signups.first_name,
                last_name: schema.trip_signups.last_name,
                email: schema.trip_signups.email,
                status: schema.trip_signups.status,
                deposit_paid: schema.trip_signups.deposit_paid,
                directus_relations: schema.trip_signups.directus_relations,
                access_token: schema.trip_signups.access_token,
                room_id: schema.trip_signups.room_id,
                bus_id: schema.trip_signups.bus_id,
            })
            .from(schema.trip_signups)
            .where(eq(schema.trip_signups.trip_id, input.tripId)),
    ]);

    const trip = tripRows.at(0);
    if (!trip) {
        return null;
    }

    const prepared = buildTripGroupingMailPayloads({
        trip,
        groups: groupRows,
        allSignups: signupRows,
        audience: input.audience,
        publicUrl,
    });

    let withoutRoomCount = 0;
    let withoutBusCount = 0;

    const mailItems = prepared.map((item) => {
        if (!item.data.room) withoutRoomCount++;
        if (item.data.isBusTrip && !item.data.bus) withoutBusCount++;
        return {
            to: item.email,
            templateId: 'trip_grouping',
            data: item.data as unknown as Record<string, unknown>,
        };
    });

    await MailWorkerService.queueMails(redis, mailItems);

    return {
        tripName: (trip.name ?? '').trim() || `Reis #${trip.id}`,
        queuedCount: prepared.length,
        withoutRoomCount,
        withoutBusCount,
    };
}
