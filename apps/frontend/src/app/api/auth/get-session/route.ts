import { safeConsoleError } from '@/server/utils/logger';
import { getEnrichedSession } from "@/server/auth/auth-utils";

export async function GET(_request: Request) {
    try {
        const session = await getEnrichedSession();

        return Response.json(session);
    } catch (error) {
        safeConsoleError(`[route.ts][GET] [GetSession API] CRITICAL ERROR: ${error instanceof Error ? error.stack : error}`, {});
        return Response.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
