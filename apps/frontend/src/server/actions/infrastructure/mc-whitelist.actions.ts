import 'server-only';

import { safeConsoleError } from '@/server/utils/logger';

const MC_WHITELIST_WEBHOOK_URL = process.env.MC_WHITELIST_WEBHOOK_URL;
const MC_WHITELIST_WEBHOOK_TOKEN = process.env.MC_WHITELIST_WEBHOOK_TOKEN?.replace(/^"|"$/g, '').trim();

export type WhitelistAction = 'add' | 'remove';

export async function sendWhitelistWebhook(action: WhitelistAction, userId: string, username: string): Promise<void> {
	if (!MC_WHITELIST_WEBHOOK_URL || !MC_WHITELIST_WEBHOOK_TOKEN) {
		safeConsoleError('[mc-whitelist.actions.ts][sendWhitelistWebhook] Missing webhook url or token env vars');
		return;
	}

	const webhookId = `evt-${Date.now()}`;

	try {
		const res = await fetch(MC_WHITELIST_WEBHOOK_URL, {
			method: 'POST',
			headers: {
				'Authorization': `Bearer ${MC_WHITELIST_WEBHOOK_TOKEN}`,
				'Content-Type': 'application/json',
				'X-Webhook-Id': webhookId
			},
			body: JSON.stringify({ action, userId, username }),
			signal: AbortSignal.timeout(5000)
		});

		if (!res.ok) {
			const bodyText = await res.text().catch(() => '');
			safeConsoleError(
				`[mc-whitelist.actions.ts][sendWhitelistWebhook] Webhook (${action}) failed with status ${res.status}`,
				bodyText
			);
		}
	} catch (error) {
		safeConsoleError(`[mc-whitelist.actions.ts][sendWhitelistWebhook] Request (${action}) failed`, error);
	}
}
