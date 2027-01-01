import { type FastifyInstance } from 'fastify';
import { getMollieClient } from '../services/mollie.service.js';
import crypto from 'node:crypto';
import { verifyInternalToken } from '../middleware/auth.js';
import { withCorrelationHeader } from '@salvemundi/logging';
import { getFinanceLogger } from '../utils/logger.js';
import { schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import type { TripPaymentEventType } from '@salvemundi/validations';

interface TripPaymentRequest {
    signupId?: number;
    tripId?: number;
    paymentType?: 'deposit' | 'final';
    isConfirmedByUser?: boolean;
}

interface TripActivityOptionInput {
    id?: string | null;
    price?: string | number | null;
}

export interface TripSignupActivityPriceRow {
    selected_options: unknown;
    trip_activity_id: {
        price?: string | number | null;
        options?: unknown;
    } | null;
}

export interface TripPaymentCalculationResult {
    totalPrice: number;
    depositAmount: number;
    amount: number;
    resolvedPaymentType: TripPaymentEventType;
    paymentLabel: string;
    description: string;
}

export function roundNonNegativeCents(value: number): number {
    if (!Number.isFinite(value) || value <= 0) {
        return 0;
    }
    const rounded = Math.round(value * 100) / 100;
    return rounded <= 0 ? 0 : rounded;
}

export function calculateTripPaymentAmount(params: {
    tripName: string;
    basePrice: string | number | null | undefined;
    crewDiscount: string | number | null | undefined;
    depositAmount: string | number | null | undefined;
    role: string | null | undefined;
    depositPaid: boolean | null | undefined;
    paymentType: 'deposit' | 'final';
    signupActivities: readonly TripSignupActivityPriceRow[];
}): TripPaymentCalculationResult {
    const basePrice = Number(params.basePrice || 0);
    const crewDiscount = params.role === 'crew' ? Number(params.crewDiscount || 0) : 0;

    const activitiesPrice = params.signupActivities.reduce((sum, sa) => {
        const activity = sa.trip_activity_id;
        let price = Number(activity?.price || 0);

        const rawSelected = sa.selected_options;
        const selectedMap =
            rawSelected && typeof rawSelected === 'object'
                ? new Map(Object.entries(rawSelected as Record<string, unknown>))
                : new Map<string, unknown>();
        const availableOpts = activity?.options;

        if (Array.isArray(availableOpts)) {
            for (const rawOpt of availableOpts) {
                const opt = rawOpt as TripActivityOptionInput;
                if (opt.id && selectedMap.get(opt.id)) {
                    price += Number(opt.price || 0);
                }
            }
        }

        return sum + price;
    }, 0);

    const totalPrice = roundNonNegativeCents(basePrice - crewDiscount + activitiesPrice);
    const depositAmount = roundNonNegativeCents(Number(params.depositAmount || 0));

    if (params.paymentType === 'deposit') {
        return {
            totalPrice,
            depositAmount,
            amount: depositAmount,
            resolvedPaymentType: 'deposit',
            paymentLabel: 'Aanbetaling',
            description: `Aanbetaling: ${params.tripName}`,
        };
    }

    if (params.depositPaid) {
        return {
            totalPrice,
            depositAmount,
            amount: roundNonNegativeCents(totalPrice - depositAmount),
            resolvedPaymentType: 'final',
            paymentLabel: 'Restbetaling',
            description: `Restbetaling: ${params.tripName}`,
        };
    }

    return {
        totalPrice,
        depositAmount,
        amount: totalPrice,
        resolvedPaymentType: 'full',
        paymentLabel: 'Volledige betaling (incl. aanbetaling)',
        description: `Volledige betaling (incl. aanbetaling): ${params.tripName}`,
    };
}

export default async function tripRoutes(fastify: FastifyInstance) {
    await Promise.resolve();

    fastify.post('/trip-payment-request', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { signupId, tripId, paymentType, isConfirmedByUser } = request.body as TripPaymentRequest;

        if (!signupId || !tripId || (paymentType !== 'deposit' && paymentType !== 'final')) {
            return reply.status(400).send({ error: 'Onjuiste velden' });
        }

        const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '').trim();
        if (!publicUrl) {
            return reply.status(500).send({ error: 'Betaalservice is niet volledig geconfigureerd (PUBLIC_URL).' });
        }

        try {
            const tripsResult = await fastify.db
                .select()
                .from(schema.trips)
                .where(eq(schema.trips.id, tripId))
                .limit(1);

            if (tripsResult.length === 0) {
                return reply.status(404).send({ error: 'Reis niet gevonden' });
            }
            const trip = tripsResult[0];

            const signupsResult = await fastify.db
                .select()
                .from(schema.trip_signups)
                .where(eq(schema.trip_signups.id, signupId))
                .limit(1);

            if (signupsResult.length === 0) {
                return reply.status(404).send({ error: 'Inschrijving niet gevonden.' });
            }
            const signup = signupsResult[0];

            if (signup.trip_id !== tripId) {
                return reply.status(400).send({ error: 'Inschrijving hoort niet bij deze reis.' });
            }

            if (signup.status === 'cancelled') {
                return reply.status(403).send({ error: 'Geannuleerde aanmeldingen kunnen niet worden betaald.' });
            }

            if (paymentType === 'deposit' && signup.deposit_paid) {
                return reply.status(400).send({ error: 'Aanbetaling is al voldaan.' });
            }
            if (paymentType === 'deposit' && !trip.allow_deposit_payments && signup.role !== 'crew') {
                return reply.status(403).send({ error: 'Aanbetalingen zijn nog niet geopend voor deze reis.' });
            }
            if (paymentType === 'final' && signup.full_payment_paid) {
                return reply.status(400).send({ error: 'Restbetaling is al voldaan.' });
            }
            if (paymentType === 'final' && !trip.allow_final_payments && signup.role !== 'crew') {
                return reply.status(403).send({ error: 'Restbetalingen zijn nog niet geopend voor deze reis.' });
            }

            if (signup.status !== 'confirmed' && signup.role !== 'crew') {
                return reply.status(403).send({
                    error: 'Je staat nog op de wachtlijst of je aanmelding is nog niet goedgekeurd. Je kunt pas betalen als je status op "bevestigd" staat.',
                });
            }

            const signupActivities = await fastify.db
                .select({
                    id: schema.trip_signup_activities.id,
                    selected_options: schema.trip_signup_activities.selected_options,
                    trip_activity_id: {
                        id: schema.trip_activities.id,
                        price: schema.trip_activities.price,
                        name: schema.trip_activities.name,
                        options: schema.trip_activities.options,
                    },
                })
                .from(schema.trip_signup_activities)
                .leftJoin(
                    schema.trip_activities,
                    eq(schema.trip_signup_activities.trip_activity_id, schema.trip_activities.id)
                )
                .where(eq(schema.trip_signup_activities.trip_signup_id, signupId));

            const { amount, resolvedPaymentType, paymentLabel, description } = calculateTripPaymentAmount({
                tripName: trip.name || `Reis #${tripId}`,
                basePrice: trip.base_price,
                crewDiscount: trip.crew_discount,
                depositAmount: trip.deposit_amount,
                role: signup.role,
                depositPaid: signup.deposit_paid,
                paymentType,
                signupActivities,
            });

            let accessToken = signup.access_token?.trim() || null;
            if (!accessToken) {
                accessToken = crypto.randomUUID();
                await fastify.db
                    .update(schema.trip_signups)
                    .set({ access_token: accessToken })
                    .where(eq(schema.trip_signups.id, signupId));
            }

            if (!isConfirmedByUser) {
                const mailServiceUrl = process.env.MAIL_SERVICE_URL?.replace(/\/$/, '').trim();
                const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
                if (!mailServiceUrl || !internalToken) {
                    return reply.status(500).send({ error: 'Mailservice is niet geconfigureerd.' });
                }

                const paymentPath = paymentType === 'final' ? 'restbetaling' : 'aanbetaling';
                const enrichmentUrl = `${publicUrl}/reis/betalen/${paymentPath}?id=${signupId}&t=${encodeURIComponent(accessToken)}`;

                try {
                    const mailPayload = {
                        templateId: 'trip-payment-request',
                        to: signup.email,
                        data: {
                            firstName: signup.first_name || 'Reiziger',
                            tripName: trip.name || `Reis #${tripId}`,
                            paymentType: paymentLabel,
                            amount: amount.toFixed(2),
                            checkoutUrl: enrichmentUrl,
                            description,
                        },
                    };

                    const mailResponse = await fetch(`${mailServiceUrl}/api/mail/send`, {
                        method: 'POST',
                        headers: withCorrelationHeader({
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${internalToken}`,
                        }),
                        body: JSON.stringify(mailPayload),
                    });

                    if (!mailResponse.ok) {
                        throw new Error(`Mail service returned HTTP ${mailResponse.status}`);
                    }

                    const fieldToUpdate = paymentType === 'deposit' ? 'deposit_email_sent' : 'final_email_sent';
                    await fastify.db
                        .update(schema.trip_signups)
                        .set({ [fieldToUpdate]: true })
                        .where(eq(schema.trip_signups.id, signupId));
                } catch (error: unknown) {
                    request.log.error({ err: error, signupId, tripId }, '[trip.routes.ts][tripRoutes] Betalingsherinnering e-mail mislukt');
                    await getFinanceLogger(fastify.db).error('finance.payment.failed', error, {
                        resourceType: 'trip_signup',
                        resourceId: String(signupId),
                        metadata: {
                            trip_id: tripId,
                            payment_type: resolvedPaymentType,
                            stage: 'send_trip_payment_reminder',
                        },
                    });
                    return reply.status(502).send({ error: 'Betalingsherinnering e-mail mislukt' });
                }

                return { success: true, message: 'Betalingsherinnering is verzonden naar de reiziger' };
            }

            if (amount <= 0) {
                return reply.status(400).send({
                    error: 'Het te betalen bedrag is 0 of negatief. Neem contact op met de reiscommissie.',
                });
            }

            const webhookUrl = !publicUrl.includes('localhost')
                ? `${publicUrl}/api/finance/webhook/mollie`
                : undefined;

            const transactionToken = crypto.randomUUID();
            const confirmationUrl = `${publicUrl}/reis/bevestiging?id=${signupId}&t=${encodeURIComponent(accessToken)}&tr=${transactionToken}`;
            const mollie = getMollieClient();
            const payment = await mollie.payments.create({
                amount: { currency: 'EUR', value: amount.toFixed(2) },
                description,
                redirectUrl: confirmationUrl,
                ...(webhookUrl ? { webhookUrl } : {}),
                metadata: {
                    registrationId: signupId,
                    registrationType: 'trip_signup',
                    paymentType: resolvedPaymentType,
                    tripId,
                    email: signup.email,
                },
            });

            await fastify.db.insert(schema.transactions).values({
                mollie_id: payment.id,
                transaction_id: payment.id,
                amount,
                payment_status: 'open',
                product_name: description,
                product_type: 'Reis',
                user_id: signup.directus_relations ? String(signup.directus_relations) : null,
                email: signup.email,
                first_name: signup.first_name || '',
                last_name: signup.last_name || '',
                access_token: transactionToken,
                trip_signup: signupId,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            });

            return { success: true, checkoutUrl: payment._links.checkout?.href };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);

            request.log.error(
                {
                    message,
                    signupId,
                    tripId,
                },
                '[trip.routes.ts][tripRoutes] Error in payment'
            );

            await getFinanceLogger(fastify.db).error('finance.payment.failed', error, {
                resourceType: 'trip_signup',
                resourceId: String(signupId),
                metadata: {
                    trip_id: tripId,
                    payment_type: paymentType,
                    stage: 'create_trip_payment',
                },
            });

            return reply.status(500).send({
                error: 'Interne serverfout bij het verwerken van de betaling.',
                message: 'Er is een fout opgetreden bij de betaalservice.',
            });
        }
    });
}
