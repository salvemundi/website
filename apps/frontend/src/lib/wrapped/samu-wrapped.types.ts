// Gedeelde types voor Samu Wrapped (server -> client, alles serialiseerbaar)

export interface WrappedNamedCount {
    name: string;
    count: number;
}

export interface WrappedStickerHighlight {
    place: string;
    distanceKm: number;
}

export interface WrappedPersona {
    title: string;
    description: string;
    emoji: string;
}

export interface WrappedBadge {
    id: string;
    emoji: string;
    title: string;
    description: string;
}

export interface SamuWrappedStats {
    year: number;
    firstName: string;

    activities: {
        total: number;
        checkedIn: number;
        /** Aantal unieke activiteiten waarvoor je als goedgekeurde fotograaf was toegewezen */
        photographerCount: number;
        topCommittee: WrappedNamedCount | null;
        busiestMonth: WrappedNamedCount | null;
        favoriteWeekday: WrappedNamedCount | null;
        /** Langste reeks opeenvolgende activiteiten (in de agenda) waarvoor je je aanmeldde */
        longestSignupRun: { count: number; events: string[] };
        /** Snelste aanmelding na publicatie (in seconden) */
        fastestSignup: { name: string; seconds: number } | null;
        /** Unieke fysieke aanwezigheidsdatums (YYYY-MM-DD) voor de jaar-heatmap: activiteiten (incl. meerdaags), reizen, kroegentochten en Intro */
        dates: string[];
    };

    /** Cijfers van de hele vereniging over het jaar (geen persoonsgegevens) */
    samu: {
        events: number;
        signups: number;
        participants: number;
        stickers: number;
        trips: number;
        borrelbarClaims: number;
        introParticipants: number;
    };

    pubCrawls: {
        total: number;
        tickets: number;
    };

    stickers: {
        total: number;
        allTime: number;
        cities: number;
        countries: number;
        farthest: WrappedStickerHighlight | null;
    };

    trips: string[];

    merch: {
        items: number;
    };

    borrelbar: {
        claimed: boolean;
    };

    intro: {
        participated: boolean;
        isLeader: boolean;
        groupName: string | null;
    };

    committees: {
        names: string[];
        leaderOf: number;
    };

    membership: {
        memberSince: string | null; // YYYY-MM-DD
        /** Aantal dagen echt lid; periodes zonder lidmaatschap tellen niet mee */
        daysMember: number | null;
        /** true als er periodes tussen zaten waarin iemand geen lid was */
        hadBreak: boolean;
        /** true als het lidmaatschap op of vóór het begin van onze digitale logging startte */
        olderThanLogging: boolean;
    };

    totalSpent: number;

    /**
     * "Je hoort bij de top X%": samengestelde score over alle stats van het jaar
     * binnen het ledencohort van targetYear (actieve leden met score > 0).
     * null bij te weinig deelnemers of een score van 0.
     */
    topPercent: number | null;

    badges: {
        /** De zeldzaamste verdiende badge — staat op de deelkaart. */
        featured: WrappedBadge;
        /** true als er geen echte badge verdiend is en we een Samu-type tonen */
        isFallback: boolean;
        /** Overige verdiende badges, zeldzaamste eerst */
        others: WrappedBadge[];
    };
}

export type SamuWrappedResult =
    | { status: 'ok'; stats: SamuWrappedStats }
    | { status: 'membership_expired'; year: number; wasMemberInYear: boolean }
    | { status: 'not_member' }
    | { status: 'unavailable' }
    | { status: 'error' };
