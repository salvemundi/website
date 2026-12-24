import 'server-only';
import type { Trip, TripGroup, TripSignup, TripSignupActivity } from '@salvemundi/validations';
import { parseSelectedOptions } from '@/lib/reis';
import { getPaymentStatus, getStatusBadge } from '@/lib/reis/trip-beheer.utils';
import { serializeCsvObjects } from '@/shared/lib/utils/csv';
import { safeConsoleError } from '@/server/utils/logger';

export type BeheerTripSignup = Omit<TripSignup, 'access_token'>;

export function sanitizeTripSignupForAccess(
    signup: TripSignup,
    canViewSensitiveDocs: boolean
): BeheerTripSignup {
    const { access_token: _omittedAccessToken, ...safeSignup } = signup;
    if (canViewSensitiveDocs) return safeSignup;
    return {
        ...safeSignup,
        document_number: null,
    };
}

function formatCsvDate(dateInput: string | Date | null | undefined, includeTime = false): string {
    if (!dateInput) return '';
    try {
        const d = new Date(dateInput);
        if (Number.isNaN(d.getTime())) return '';

        const options: Intl.DateTimeFormatOptions = {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        };

        if (includeTime) {
            options.hour = '2-digit';
            options.minute = '2-digit';
        }

        return new Intl.DateTimeFormat('nl-NL', options).format(d);
    } catch (error) {
        safeConsoleError('[reis-export.utils.ts][formatCsvDate]', error);
        return '';
    }
}

const REIS_SIGNUPS_HEADERS = [
    'Voornaam',
    'Achternaam',
    'Volledige naam',
    'E-mailadres',
    'Telefoonnummer',
    'Geboortedatum',
    'ID Type',
    'Document nummer',
    'Allergieën',
    'Bijzonderheden',
    'Activiteiten',
    'Kamer',
    'Bus',
    'Wil rijden',
    'Rol',
    'Status',
    'Betalingstatus',
    'Aanbetaling betaald op',
    'Volledige betaling op',
    'Aangemeld op',
] as const;

export type ExportSignupActivity = TripSignupActivity & {
    activity_name?: string | null;
};

export function buildReisSignupsCsv(
    signups: TripSignup[],
    signupActivitiesMap:
        | ReadonlyMap<number, ReadonlyArray<ExportSignupActivity>>
        | Record<number, ReadonlyArray<ExportSignupActivity>>,
    groups: TripGroup[] = []
): { csv: string; rowCount: number } {
    const groupNameById = new Map<number, string>(groups.map((group) => [group.id, group.name]));
    const activitiesBySignup: ReadonlyMap<number, ReadonlyArray<ExportSignupActivity>> =
        signupActivitiesMap instanceof Map
            ? signupActivitiesMap
            : new Map(
                  Object.entries(signupActivitiesMap).map(([key, value]) => [Number(key), value])
              );

    const rows = signups.map((signup) => {
        const idDoc = signup.id_document || '';
        const idDocLabel = idDoc === 'passport' ? 'Paspoort' : idDoc === 'id_card' ? 'ID Kaart' : idDoc;

        const activities = activitiesBySignup.get(signup.id) ?? [];
        const activitiesStr = activities
            .map((a) => {
                const rawOptions = parseSelectedOptions(
                    typeof a.selected_options === 'string'
                        ? a.selected_options
                        : JSON.stringify(a.selected_options || {})
                );
                const activityLabel = a.activity_name?.trim() || String(a.trip_activity_id || '');
                const opts = Object.keys(rawOptions);
                return opts.length > 0 ? `${activityLabel} (${opts.join(', ')})` : activityLabel;
            })
            .filter((label) => label.length > 0)
            .join(' | ');

        return {
            Voornaam: signup.first_name,
            Achternaam: signup.last_name,
            'Volledige naam': `${signup.first_name} ${signup.last_name}`.trim(),
            'E-mailadres': signup.email,
            Telefoonnummer: signup.phone_number,
            Geboortedatum: formatCsvDate(signup.date_of_birth, false),
            'ID Type': idDocLabel,
            'Document nummer': signup.document_number || '',
            'Allergieën': signup.allergies || '',
            Bijzonderheden: signup.special_notes || '',
            Activiteiten: activitiesStr,
            Kamer: signup.room_id ? (groupNameById.get(signup.room_id) ?? '') : '',
            Bus: signup.bus_id ? (groupNameById.get(signup.bus_id) ?? '') : '',
            'Wil rijden': signup.willing_to_drive ? 'Ja' : 'Nee',
            Rol: signup.role === 'crew' ? 'Crew' : 'Deelnemer',
            Status: getStatusBadge(signup.status).label,
            Betalingstatus: getPaymentStatus(signup).label,
            'Aanbetaling betaald op': formatCsvDate(signup.deposit_paid_at, true),
            'Volledige betaling op': formatCsvDate(signup.full_payment_paid_at, true),
            'Aangemeld op': formatCsvDate(signup.created_at, true),
        };
    });

    return {
        csv: serializeCsvObjects(rows, { headers: REIS_SIGNUPS_HEADERS }),
        rowCount: rows.length,
    };
}

const REIS_GROUPING_HEADERS = [
    'Type',
    'Groep',
    'Capaciteit',
    'Bezetting',
    'Vergrendeld',
    'Notitie',
    'Deelnemer',
    'E-mailadres',
    'Telefoonnummer',
    'Rol',
    'Chauffeur',
    'Aanbetaling',
] as const;

function buildGroupingCsvRow(params: {
    type: 'room' | 'bus';
    groupName: string;
    capacity: number | '';
    occupied: number;
    isLocked: string;
    notes: string;
    member?: TripSignup;
}): Record<string, string | number> {
    const { type, groupName, capacity, occupied, isLocked, notes, member } = params;
    return {
        Type: type === 'room' ? 'Kamer' : 'Bus',
        Groep: groupName,
        Capaciteit: capacity,
        Bezetting: occupied,
        Vergrendeld: isLocked,
        Notitie: notes,
        Deelnemer: member ? `${member.first_name} ${member.last_name}`.trim() : '(Leeg)',
        'E-mailadres': member?.email ?? '',
        Telefoonnummer: member?.phone_number || '',
        Rol: member ? (member.role === 'crew' ? 'Crew' : 'Deelnemer') : '',
        Chauffeur: member && type === 'bus' ? (member.willing_to_drive ? 'Ja' : 'Nee') : '',
        Aanbetaling: member ? (member.deposit_paid ? 'Betaald' : 'Open') : '',
    };
}

export function buildTripGroupingCsv(
    groups: TripGroup[],
    signups: TripSignup[],
    trip: Pick<Trip, 'is_bus_trip'>
): { csv: string; rowCount: number } {
    const activeSignups = signups.filter((s) => s.status !== 'cancelled' && s.status !== 'waitlist');
    const typesToExport: Array<'room' | 'bus'> = trip.is_bus_trip ? ['room', 'bus'] : ['room'];
    const rows: Record<string, string | number>[] = [];

    for (const type of typesToExport) {
        const matchingGroups = groups
            .filter((g) => g.type === type)
            .sort((a, b) => a.display_order - b.display_order || a.id - b.id);

        for (const group of matchingGroups) {
            const members = activeSignups.filter(
                (s) => (type === 'room' ? s.room_id : s.bus_id) === group.id
            );
            const shared = {
                type,
                groupName: group.name,
                capacity: group.capacity,
                occupied: members.length,
                isLocked: group.is_locked ? 'Ja' : 'Nee',
                notes: group.notes || '',
            };

            if (members.length === 0) {
                rows.push(buildGroupingCsvRow(shared));
                continue;
            }

            for (const member of members) {
                rows.push(buildGroupingCsvRow({ ...shared, member }));
            }
        }

        const unassigned = activeSignups.filter((s) => (type === 'room' ? !s.room_id : !s.bus_id));
        for (const member of unassigned) {
            rows.push(
                buildGroupingCsvRow({
                    type,
                    groupName: 'Oningedeeld',
                    capacity: '',
                    occupied: unassigned.length,
                    isLocked: '',
                    notes: '',
                    member,
                })
            );
        }
    }

    return {
        csv: serializeCsvObjects(rows, { headers: REIS_GROUPING_HEADERS }),
        rowCount: rows.length,
    };
}
