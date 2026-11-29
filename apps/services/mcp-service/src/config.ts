import { z } from 'zod';

const csv = z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean));

const FOLDER_SEGMENT = /^[\p{L}\p{N} _.-]{1,100}$/u;
/** "/Map" of "/Map/Submap" (max. 6 niveaus), zonder . of .. */
function isSafeFolderPath(v: string): boolean {
    const parts = v.split('/');
    return parts[0] === '' && parts.length >= 2 && parts.length <= 7 && parts.slice(1).every((x) => x !== '.' && x !== '..' && FOLDER_SEGMENT.test(x));
}

const schema = z.object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3005),
    APP_ENV: z.string().default('unknown'),
    MCP_PUBLIC_URL: z.url().refine((u) => {
        const url = new URL(u);
        return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
    }, 'MCP_PUBLIC_URL moet https zijn'),
    MCP_ENTRA_TENANT_ID: z.uuid(),
    // Identiteit van DEZE dienst (resource-app + OBO-client). Moet een eigen, alleen-lezen app zijn; zie README.
    MCP_ENTRA_CLIENT_ID: z.uuid(),
    MCP_ENTRA_CLIENT_SECRET: z.string().min(1),
    // Schrijven bestaat niet in deze dienst; een afwijkende waarde blokkeert het opstarten (fail-closed).
    BIJBEL_WRITE_ENABLED: z.string().default('false').refine((v) => v === 'false', 'BIJBEL_WRITE_ENABLED moet false zijn: deze dienst is alleen-lezen'),
    MCP_REQUIRED_SCOPE: z.string().min(1).default('bijbel.read'),
    MCP_SHAREPOINT_SITE_ID: z.string().regex(/^[A-Za-z0-9.,-]{3,200}$/, 'ongeldig site-ID'),
    // Met afsluitende '/': anders zou '/sites/bijbel' ook '/sites/bijbel-concept' toelaten.
    MCP_ALLOWED_PATH_PREFIX: z.string().regex(/^\/[A-Za-z0-9\-_./]*$/).refine((v) => v.endsWith('/'), 'MCP_ALLOWED_PATH_PREFIX moet eindigen op /').default('/'),
    MCP_ALLOWED_ORIGINS: csv,
    // Redirect-URI's die MCP-clients mogen registreren (exacte match; http-loopback is altijd toegestaan).
    MCP_ALLOWED_REDIRECT_URIS: z.string().default('https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback,https://chatgpt.com/connector_platform_oauth_redirect,https://platform.openai.com/apps-manage/oauth').transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    // Map in de standaard documentbibliotheek met de sjabloonbestanden (alleen lezen).
    MCP_FILES_PATH: z.string().max(400).refine(isSafeFolderPath, 'ongeldig mappad').default('/Sjablonen'),
    // Mappen waarvan zoek_in_bijbel de documenten meedoorzoekt (komma-gescheiden, bv. statuten en reglementen). Leeg = uit.
    MCP_SEARCH_FILE_PATHS: z
        .string()
        .max(2000)
        .default('')
        .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
        .refine((a) => a.length <= 10 && a.every(isSafeFolderPath), 'ongeldig mappad in MCP_SEARCH_FILE_PATHS (max. 10)'),
    // Hoeveel kandidaat-documenten (gekozen op naam, map, beschrijving en trefwoorden) per zoekopdracht op inhoud worden doorzocht.
    MCP_MAX_SEARCH_FILES: z.coerce.number().int().min(0).max(20).default(5),
    MCP_MAX_DOWNLOAD_BYTES: z.coerce.number().int().min(1024).max(1024 * 1024).default(256 * 1024),
    MCP_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(10 * 1024 * 1024).default(3 * 1024 * 1024),
    MCP_CACHE_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
    MCP_MAX_STALE_SECONDS: z.coerce.number().int().min(0).max(86400).default(3600),
    MCP_MAX_RESPONSE_CHARS: z.coerce.number().int().min(1000).max(50000).default(8000),
    MCP_MAX_SEARCH_PAGES: z.coerce.number().int().min(1).max(50).default(50),
    MCP_MAX_RESULTS: z.coerce.number().int().min(1).max(25).default(10),
    // Per aangemelde gebruiker (tid:oid) op /mcp. Claude/ChatGPT delen egress-IP's, dus per IP tellen zou alle leden samen begrenzen.
    MCP_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10000).default(60),
    // Ruime vangrail per client-IP op alle routes, vóór authenticatie (o.a. /register, /authorize, /token).
    MCP_IP_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(100000).default(1200),
    MCP_MAX_CONCURRENT: z.coerce.number().int().min(1).max(100).default(8),
    // Eén gebruiker kan niet alle plekken bezetten (bv. veel parallelle zoekopdrachten of trage pdf's). Ruim genoeg
    // voor clients die na initialize tools/prompts/resources tegelijk opvragen of parallelle toolcalls doen.
    MCP_MAX_CONCURRENT_PER_USER: z.coerce.number().int().min(1).max(100).default(6),
    // Zo lang wacht een verzoek boven de limiet op een vrije plek voordat het 503 krijgt.
    MCP_QUEUE_WAIT_MS: z.coerce.number().int().min(0).max(30000).default(8000),
    MCP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
});

/** Een OBO-token voor deze dienst heeft als audience de app-ID-URI of het client-ID van de eigen app. */
export const audienceOf = (c: Pick<Config, 'MCP_ENTRA_CLIENT_ID'>): string[] => [`api://${c.MCP_ENTRA_CLIENT_ID}`, c.MCP_ENTRA_CLIENT_ID];

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const parsed = schema.safeParse(env);
    if (!parsed.success) {
        // Alleen veldnamen/redenen, nooit waarden (secrets).
        const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`Ongeldige MCP-configuratie: ${issues}`);
    }
    return parsed.data;
}
