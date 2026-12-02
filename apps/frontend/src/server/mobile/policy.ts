// Shared fail-closed policy, kept independent from Next.js for automated verification.

// Environments where the native app backend may run, with their fixed public origin.
// - acc:  pilot. Shares production member data, so only allowlisted test accounts may sign in.
// - prod: open to every active account (the same accounts that can sign in on the website).
const MOBILE_ENVIRONMENTS: Record<string, string> = {
    acc: 'https://acc.salvemundi.nl',
    prod: 'https://salvemundi.nl',
};

export function mobileEnvironmentName(): string | null {
    const name = process.env.ENV_NAME || '';
    return Object.prototype.hasOwnProperty.call(MOBILE_ENVIRONMENTS, name) ? name : null;
}

export function mobileEnabled(): boolean {
    return mobileEnvironmentName() !== null && process.env.MOBILE_API_ENABLED === 'true';
}

/** Public origin for links the API returns (website, images, payment return). Fixed per environment, never taken from request headers. */
export function mobilePublicOrigin(): string {
    return MOBILE_ENVIRONMENTS[mobileEnvironmentName() || 'acc'];
}

/** Login origins the mobile auth flow accepts: the environment's own origin, or a local http development server outside production. */
export function mobileAllowedAuthOrigin(origin: string): boolean {
    const env = mobileEnvironmentName();
    if (env === null) return false;
    if (origin === mobilePublicOrigin()) return true;
    if (env !== 'prod') {
        try {
            const url = new URL(origin);
            if (url.origin === origin && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return true;
        } catch {
            return false;
        }
    }
    return false;
}

// Push notifications only run as the acceptance pilot (tables, worker and setup are acc-scoped).
export function mobileNotificationsAvailable(): boolean {
    return mobileEnabled() && mobileEnvironmentName() === 'acc';
}

export function mobileAssociationID(): string | null {
    const teamID = process.env.MOBILE_APPLE_TEAM_ID || '';
    return mobileEnabled() && /^[A-Z0-9]{10}$/.test(teamID) ? `${teamID}.nl.salvemundi.ios` : null;
}

// Pilot gate (everywhere except production): acceptance shares production member data, so only
// explicitly approved ICT test accounts (directus_users.id UUIDs) may hold a mobile session.
// Empty, wildcard or malformed lists allow nobody. Production has no pilot list.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mobilePilotRequired(): boolean {
    return mobileEnvironmentName() !== 'prod';
}
export function mobilePilotAllowedUserIDs(): string[] | null {
    const entries = (process.env.MOBILE_PILOT_ALLOWED_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!entries.length || !entries.every(id => UUID.test(id))) return null;
    return entries.map(id => id.toLowerCase());
}
export function mobilePilotUserAllowed(userID: string): boolean {
    if (typeof userID !== 'string' || !userID) return false;
    if (!mobilePilotRequired()) return true;
    const allowed = mobilePilotAllowedUserIDs();
    return !!allowed && allowed.includes(userID.toLowerCase());
}
