import { type FastifyRequest, type FastifyReply } from 'fastify';
import { timingSafeCompare } from '@salvemundi/validations/security';

export async function verifyInternalToken(request: FastifyRequest, reply: FastifyReply) {
    const authHeader = request.headers.authorization;
    const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();

    if (!internalToken || !authHeader || !authHeader.startsWith('Bearer ')) {
        return reply.status(401).send({ error: 'Unauthorized: Internal Service Token required' });
    }

    const providedToken = authHeader.slice('Bearer '.length).trim();
    if (!timingSafeCompare(providedToken, internalToken)) {
        return reply.status(401).send({ error: 'Unauthorized: Internal Service Token required' });
    }
}