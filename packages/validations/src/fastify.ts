import { type z } from 'zod';

export interface FastifyValidationIssue {
    path: string;
    message: string;
}

export interface FastifyValidationErrorBody {
    error: string;
    issues: FastifyValidationIssue[];
}

export interface FastifyReplyLike {
    status(statusCode: number): {
        send(payload: FastifyValidationErrorBody): unknown;
    };
}

export function parseOrReply400<TSchema extends z.ZodType>(
    schema: TSchema,
    input: unknown,
    reply: FastifyReplyLike
): z.output<TSchema> | null {
    const result = schema.safeParse(input ?? {});
    if (!result.success) {
        reply.status(400).send({
            error: 'Ongeldige invoer',
            issues: result.error.issues.map((issue) => ({
                path: issue.path.join('.'),
                message: issue.message,
            })),
        });
        return null;
    }

    return result.data;
}
