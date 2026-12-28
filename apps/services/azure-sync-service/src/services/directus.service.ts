import { safeConsoleError } from '../utils/logger.js';
import { DbService } from './db.service.js';

interface DirectusFileUploadResponse {
    data?: { id?: string } | Array<{ id?: string }>;
}

export class DirectusService {
    static async uploadUserAvatar(
        userId: string,
        buffer: Buffer,
        filename: string,
        contentType: string
    ): Promise<string> {
        const baseUrl = process.env.DIRECTUS_SERVICE_URL || process.env.DIRECTUS_URL;
        const token = process.env.DIRECTUS_STATIC_TOKEN;

        if (!baseUrl || !token) {
            throw new Error('Missing DIRECTUS_SERVICE_URL / DIRECTUS_URL or DIRECTUS_STATIC_TOKEN in environment variables');
        }

        const formData = new FormData();
        const blob = new Blob([new Uint8Array(buffer)], { type: contentType });
        formData.append('file', blob, filename);

        try {
            const uploadUrl = `${baseUrl.replace(/\/+$/, '')}/files`;
            const response = await fetch(uploadUrl, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                },
                body: formData,
            });

            if (!response.ok) {
                const bodyText = await response.text().catch(() => '');
                throw new Error(`Directus file upload failed (${response.status}): ${bodyText || response.statusText}`);
            }

            const json = (await response.json()) as DirectusFileUploadResponse;
            const fileId = Array.isArray(json.data) ? json.data[0]?.id : json.data?.id;

            if (!fileId) {
                throw new Error('Directus file upload response did not include a file ID');
            }

            await DbService.updateUser(userId, { avatar: fileId });
            return fileId;
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            safeConsoleError(`[directus.service.ts][uploadUserAvatar] Failed to upload avatar for user ${userId}:`, message);
            throw error;
        }
    }
}
