import type { Trip, TripGroup, TripSignup, TripSignupActivity } from '@salvemundi/validations';
import { parseSelectedOptions } from '@/lib/reis';
import { getPaymentStatus, getStatusBadge } from './trip-beheer.utils';
import { safeConsoleError } from '@/server/utils/logger';

const formatCSVDate = (dateInput: string | Date | null | undefined, includeTime: boolean = false) => {
    if (!dateInput) return '';
    try {
        const d = new Date(dateInput);
        if (isNaN(d.getTime())) return '';

        const options: Intl.DateTimeFormatOptions = {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        };

        if (includeTime) {
            options.hour = '2-digit';
            options.minute = '2-digit';
        }

        return new Intl.DateTimeFormat('nl-NL', options).format(d);
    } catch (error) {
        safeConsoleError('[trip-export.ts][formatCSVDate] ', error);
        return '';
    }
};

export function generateReisCSVData(
    signups: TripSignup[],
    signupActivitiesMap: Record<number, TripSignupActivity[]>,
    _trip: Trip,
    groups: TripGroup[] = []
) {
    const groupNameById = new Map<number, string>(groups.map((group) => [group.id, group.name]));

    return signups.map(signup => {
        const idDoc = signup.id_document || '';
        const idDocLabel = idDoc === 'passport' ? 'Paspoort' : idDoc === 'id_card' ? 'ID Kaart' : idDoc;

        const activities = signupActivitiesMap[signup.id] ?? [];
        const activitiesStr = activities.map(a => {
            const rawOptions = parseSelectedOptions(typeof a.selected_options === 'string' ? a.selected_options : JSON.stringify(a.selected_options || {}));
            const name = String(a.trip_activity_id || '');
            const opts = Object.keys(rawOptions);
            return opts.length > 0 ? `${name} (${opts.join(', ')})` : name;
        }).join(' | ');

        return {
            'Voornaam': signup.first_name,
            'Achternaam': signup.last_name,
            'Volledige naam': `${signup.first_name} ${signup.last_name}`.trim(),
            'E-mailadres': signup.email,
            'Telefoonnummer': signup.phone_number,
            'Geboortedatum': formatCSVDate(signup.date_of_birth, false),
            'ID Type': idDocLabel,
            'Document nummer': signup.document_number || '',
            'Allergieën': signup.allergies || '',
            'Bijzonderheden': signup.special_notes || '',
            'Activiteiten': activitiesStr,
            'Kamer': signup.room_id ? (groupNameById.get(signup.room_id) ?? '') : '',
            'Bus': signup.bus_id ? (groupNameById.get(signup.bus_id) ?? '') : '',
            'Wil rijden': signup.willing_to_drive ? 'Ja' : 'Nee',
            'Rol': signup.role === 'crew' ? 'Crew' : 'Deelnemer',
            'Status': getStatusBadge(signup.status).label,
            'Betalingstatus': getPaymentStatus(signup).label,
            'Aanbetaling betaald op': formatCSVDate(signup.deposit_paid_at, true),
            'Volledige betaling op': formatCSVDate(signup.full_payment_paid_at, true),
            'Aangemeld op': formatCSVDate(signup.created_at, true)
        };
    });
}

function buildGroupingCSVRow(params: {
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
        'Type': type === 'room' ? 'Kamer' : 'Bus',
        'Groep': groupName,
        'Capaciteit': capacity,
        'Bezetting': occupied,
        'Vergrendeld': isLocked,
        'Notitie': notes,
        'Deelnemer': member ? `${member.first_name} ${member.last_name}`.trim() : '(Leeg)',
        'E-mailadres': member?.email ?? '',
        'Telefoonnummer': member?.phone_number || '',
        'Rol': member ? (member.role === 'crew' ? 'Crew' : 'Deelnemer') : '',
        'Chauffeur': member && type === 'bus' ? (member.willing_to_drive ? 'Ja' : 'Nee') : '',
        'Aanbetaling': member ? (member.deposit_paid ? 'Betaald' : 'Open') : '',
    };
}

export function generateTripGroupingCSVData(
    groups: TripGroup[],
    signups: TripSignup[],
    isBusTrip: boolean
) {
    const activeSignups = signups.filter((s) => s.status !== 'cancelled' && s.status !== 'waitlist');
    const typesToExport: Array<'room' | 'bus'> = isBusTrip ? ['room', 'bus'] : ['room'];
    const rows: Record<string, string | number>[] = [];

    for (const type of typesToExport) {
        const matchingGroups = groups
            .filter((g) => g.type === type)
            .sort((a, b) => a.display_order - b.display_order || a.id - b.id);

        for (const group of matchingGroups) {
            const members = activeSignups.filter((s) => (type === 'room' ? s.room_id : s.bus_id) === group.id);
            const shared = {
                type,
                groupName: group.name,
                capacity: group.capacity,
                occupied: members.length,
                isLocked: group.is_locked ? 'Ja' : 'Nee',
                notes: group.notes || '',
            };

            if (members.length === 0) {
                rows.push(buildGroupingCSVRow(shared));
                continue;
            }

            for (const member of members) {
                rows.push(buildGroupingCSVRow({ ...shared, member }));
            }
        }

        const unassigned = activeSignups.filter((s) => (type === 'room' ? !s.room_id : !s.bus_id));
        for (const member of unassigned) {
            rows.push(
                buildGroupingCSVRow({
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

    return rows;
}
