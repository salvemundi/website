// Shared fail-closed policy, kept independent from Next.js for automated verification.

// Environments where the native app backend may run, with their fixed public origin.
// - acc:  pilot. Shares production member data, so only allowlisted test accounts may sign in.
// - dev:  isolated dev environment with its own database (also behind the pilot allowlist).
// - prod: open to every active account (the same accounts that can sign in on the website).
const MOBILE_ENVIRONMENTS: Record<string, string> = {
    acc: 'https://acc.salvemundi.nl',
    dev: 'https://dev.salvemundi.nl',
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

// Push notifications only run on acceptance (pilot) and the isolated dev environment (Android testing).
export function mobileNotificationsAvailable(): boolean {
    const env = mobileEnvironmentName();
    return mobileEnabled() && (env === 'acc' || env === 'dev');
}

export function mobileAssociationID(): string | null {
    const teamID = process.env.MOBILE_APPLE_TEAM_ID || '';
    return mobileEnabled() && /^[A-Z0-9]{10}$/.test(teamID) ? `${teamID}.nl.salvemundi.ios` : null;
}

export type MobilePlatform = 'ios' | 'android';
export const MOBILE_ANDROID_PACKAGE_NAME = 'nl.salvemundi.android';
// APNs device tokens are hex; FCM registration tokens are opaque URL-safe strings (case-sensitive).
export const APNS_TOKEN_PATTERN = /^[a-fA-F0-9]{64,200}$/;
export const FCM_TOKEN_PATTERN = /^[A-Za-z0-9_:-]{100,1024}$/;

// Closed allowlist; anything unknown or missing is treated as the original iOS client.
export function mobileClientPlatform(request: { headers: { get(name: string): string | null } }): MobilePlatform {
    return request.headers.get('x-client-platform')?.trim().toLowerCase() === 'android' ? 'android' : 'ios';
}

export function validDeviceToken(platform: MobilePlatform, token: string): boolean {
    return platform === 'android' ? FCM_TOKEN_PATTERN.test(token) : APNS_TOKEN_PATTERN.test(token);
}

// Android App Links: requires the same acceptance gate as the Apple association file
// plus explicitly configured signing-certificate fingerprints. No fingerprints: no file.
export function mobileAndroidAssociation(): { packageName: string; fingerprints: string[] } | null {
    if (!mobileEnabled()) return null;
    const fingerprints = (process.env.MOBILE_ANDROID_SHA256_CERT_FINGERPRINTS || '').split(',').map(value => value.trim().toUpperCase()).filter(Boolean);
    const validFingerprint = (value: string) => { const bytes = value.split(':'); return bytes.length === 32 && bytes.every(byte => /^[0-9A-F]{2}$/.test(byte)); };
    if (!fingerprints.length || !fingerprints.every(validFingerprint)) return null;
    const packageName = process.env.MOBILE_ANDROID_PACKAGE_NAME?.trim() || MOBILE_ANDROID_PACKAGE_NAME;
    const segments = packageName.split('.');
    if (packageName.length > 255 || segments.length < 2 || !segments.every(segment => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(segment))) return null;
    return { packageName, fingerprints: [...new Set(fingerprints)] };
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
