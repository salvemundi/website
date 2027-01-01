import { z } from 'zod';

export const MailRequestSchema = z.object({
    to: z.email(),
    templateId: z.string().trim().min(1),
    data: z.record(z.string(), z.unknown()).optional()
});

export const BulkMailRequestSchema = z.object({
    to: z.array(z.object({
        email: z.email(),
        name: z.string()
    })),
    subject: z.string(),
    template: z.string(),
    data: z.record(z.string(), z.unknown()).optional()
});

export type MailRequest = z.infer<typeof MailRequestSchema>;
