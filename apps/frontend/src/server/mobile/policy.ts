// Shared fail-closed policy, kept independent from Next.js for automated verification.
export function mobileEnabled(): boolean {
    return process.env.ENV_NAME === 'acc' && process.env.MOBILE_API_ENABLED === 'true';
}

export function mobileAssociationID(): string | null {
    const teamID = process.env.MOBILE_APPLE_TEAM_ID || '';
    return mobileEnabled() && /^[A-Z0-9]{10}$/.test(teamID) ? `${teamID}.nl.salvemundi.ios` : null;
}

// Pilot gate: acceptance shares production member data, so only explicitly approved
// ICT test accounts (directus_users.id UUIDs) may hold a mobile session. Empty,
// wildcard or malformed lists allow nobody.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mobilePilotAllowedUserIDs(): string[] | null {
    const entries = (process.env.MOBILE_PILOT_ALLOWED_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!entries.length || !entries.every(id => UUID.test(id))) return null;
    return entries.map(id => id.toLowerCase());
}
export function mobilePilotUserAllowed(userID: string): boolean {
    const allowed = mobilePilotAllowedUserIDs();
    return !!allowed && typeof userID === 'string' && allowed.includes(userID.toLowerCase());
}
