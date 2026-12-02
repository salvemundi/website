import { randomUUID } from 'node:crypto';
import { safeConsoleError } from '../../utils/logger.js';
import { type WhitelistOp } from './mc-whitelist-plan.js';

export function getWhitelistWebhookConfig(): { url: string; token: string } | null {
    const url = process.env.MC_WHITELIST_WEBHOOK_URL;
    const token = process.env.MC_WHITELIST_WEBHOOK_TOKEN?.replace(/^"|"$/g, '').trim();
    return url && token ? { url, token } : null;
}

/** Same payload as the frontend's sendWhitelistWebhook. Returns whether the webhook accepted the call. */
export async function sendWhitelistWebhook(
    config: { url: string; token: string },
    userId: string,
    op: WhitelistOp
): Promise<boolean> {
    try {
        const res = await fetch(config.url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${config.token}`,
                'Content-Type': 'application/json',
                'X-Webhook-Id': `evt-${randomUUID()}`
            },
            body: JSON.stringify({ action: op.action, userId, username: op.name }),
            signal: AbortSignal.timeout(5000)
        });

        if (!res.ok) {
            const bodyText = await res.text().catch(() => '');
            safeConsoleError('[mc-whitelist-webhook.ts][sendWhitelistWebhook] ', `Webhook (${op.action}) failed with status ${res.status}: ${bodyText}`);
            return false;
        }
        return true;
    } catch (error: unknown) {
        safeConsoleError('[mc-whitelist-webhook.ts][sendWhitelistWebhook] ', error);
        return false;
    }
}
