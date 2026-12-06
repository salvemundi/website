import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import {
    filterTripGroupingMailRecipients,
    type TripGroupMailAudience,
    type TripGroupType,
} from '@salvemundi/validations';

export interface GroupingMailTripRecord {
    id: number;
    name: string | null;
    is_bus_trip: boolean | null;
    allow_group_selection: boolean | null;
    show_group_members: boolean | null;
}

export interface GroupingMailGroupRecord {
    id: number;
    type: TripGroupType;
    name: string;
    notes: string | null;
}

export interface GroupingMailSignupRecord {
    id: number;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    status: string;
    deposit_paid: boolean | null;
    directus_relations: string | null;
    access_token: string | null;
    room_id: number | null;
    bus_id: number | null;
}

export interface TripGroupingMailGroupInfo {
    name: string;
    notes: string | null;
    members: string[];
}

export interface TripGroupingMailPayloadData {
    subject: string;
    firstName: string;
    tripName: string;
    isBusTrip: boolean;
    showGroupMembers: boolean;
    allowGroupSelection: boolean;
    room: TripGroupingMailGroupInfo | null;
    bus: TripGroupingMailGroupInfo | null;
    manageUrl: string;
}

export interface PreparedTripGroupingMail {
    signupId: number;
    email: string;
    data: TripGroupingMailPayloadData;
}

function formatFullName(firstName: string | null, lastName: string | null): string {
    return `${(firstName ?? '').trim()} ${(lastName ?? '').trim()}`.trim();
}

export function buildTripGroupingMailPayloads(params: {
    trip: GroupingMailTripRecord;
    groups: readonly GroupingMailGroupRecord[];
    allSignups: readonly GroupingMailSignupRecord[];
    audience: TripGroupMailAudience;
    publicUrl: string;
}): PreparedTripGroupingMail[] {
    const { trip, groups, allSignups, audience, publicUrl } = params;
    const isBusTrip = trip.is_bus_trip === true;
    const showGroupMembers = trip.show_group_members !== false;
    const allowGroupSelection = trip.allow_group_selection === true;
    const tripName = (trip.name ?? '').trim() || `Reis #${trip.id}`;
    const normalizedBaseUrl = publicUrl.replace(/\/$/, '').trim();

    const groupsById = new Map<number, GroupingMailGroupRecord>();
    for (const group of groups) {
        groupsById.set(group.id, group);
    }

    const activeSignups = allSignups.filter(
        (s) => s.status !== 'cancelled' && s.status !== 'waitlist'
    );

    const roomMembers = new Map<number, string[]>();
    const busMembers = new Map<number, string[]>();

    for (const signup of activeSignups) {
        const fullName = formatFullName(signup.first_name, signup.last_name);
        if (!fullName) continue;

        if (signup.room_id !== null) {
            const list = roomMembers.get(signup.room_id) ?? [];
            list.push(fullName);
            roomMembers.set(signup.room_id, list);
        }

        if (isBusTrip && signup.bus_id !== null) {
            const list = busMembers.get(signup.bus_id) ?? [];
            list.push(fullName);
            busMembers.set(signup.bus_id, list);
        }
    }

    const recipients = filterTripGroupingMailRecipients(allSignups, audience, isBusTrip);

    return recipients.map((recipient) => {
        const roomGroup = recipient.room_id !== null ? groupsById.get(recipient.room_id) ?? null : null;
        const busGroup = isBusTrip && recipient.bus_id !== null ? groupsById.get(recipient.bus_id) ?? null : null;

        const room: TripGroupingMailGroupInfo | null =
            roomGroup && roomGroup.type === 'room'
                ? {
                      name: roomGroup.name,
                      notes: roomGroup.notes ?? null,
                      members: showGroupMembers ? [...(roomMembers.get(roomGroup.id) ?? [])] : [],
                  }
                : null;

        const bus: TripGroupingMailGroupInfo | null =
            isBusTrip && busGroup && busGroup.type === 'bus'
                ? {
                      name: busGroup.name,
                      notes: busGroup.notes ?? null,
                      members: showGroupMembers ? [...(busMembers.get(busGroup.id) ?? [])] : [],
                  }
                : null;

        const tokenQuery = recipient.access_token
            ? `&t=${encodeURIComponent(recipient.access_token)}`
            : '';
        const manageUrl = `${normalizedBaseUrl}/reis/betalen/restbetaling?id=${recipient.id}${tokenQuery}`;

        return {
            signupId: recipient.id,
            email: (recipient.email ?? '').trim(),
            data: {
                subject: `Jouw indeling voor ${tripName}`,
                firstName: (recipient.first_name ?? '').trim() || 'Deelnemer',
                tripName,
                isBusTrip,
                showGroupMembers,
                allowGroupSelection,
                room,
                bus,
                manageUrl,
            },
        };
    });
}

export function renderTripGroupingTemplate(data: TripGroupingMailPayloadData): string {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const templatesDir = path.join(currentDir, '../templates');
    const layoutSource = fs.readFileSync(path.join(templatesDir, 'layout.hbs'), 'utf-8');
    const templateSource = fs.readFileSync(path.join(templatesDir, 'trip_grouping.hbs'), 'utf-8');

    const hbs = Handlebars.create();
    hbs.registerPartial('layout', layoutSource);
    return hbs.compile(templateSource)(data);
}

