import { withCorrelationHeader } from '@salvemundi/logging';
import { type AzureUser, GraphService } from '../graph.service.js';
import crypto from 'crypto';
import { DirectusService } from '../directus.service.js';
import { DbService } from '../db.service.js';
import { type SyncContext } from './sync-types.js';
import { normalizeAzureTitle, parseAzureDate, sanitizeAzureDate, shouldExcludeUser } from './sync-helpers.js';
import { SyncLifecycle } from './sync-lifecycle.js';
import { logInfo, safeConsoleError } from '../../utils/logger.js';

const PHOTO_HASH_TTL_SECONDS = 86400 * 90;

export class SyncProcessor {
    static async syncUserOptimized(ctx: SyncContext & { membershipMap: Map<string, Map<number, boolean>> }, aUser: AzureUser) {
        const changes: { field: string; old: unknown; new: unknown }[] = [];
        const currentUpn = aUser.userPrincipalName.toLowerCase();
        let targetUpn = currentUpn;

        if (ctx.isUpnConversionEnabled && ctx.options.convertUpn && !shouldExcludeUser(currentUpn)) {
            const azureMemberships = ctx.membershipMap.get(aUser.id) || new Map<number, boolean>();
            const isInCommittee = Array.from(azureMemberships.keys()).some((committeeId) => {
                const committee = ctx.committeeByIdCache?.get(Number(committeeId));
                return Boolean(committee?.is_visible);
            });

            if (isInCommittee && currentUpn.endsWith('@lid.salvemundi.nl')) {
                targetUpn = currentUpn.replace('@lid.salvemundi.nl', '@salvemundi.nl');
            } else if (!isInCommittee && currentUpn.endsWith('@salvemundi.nl')) {
                targetUpn = currentUpn.replace('@salvemundi.nl', '@lid.salvemundi.nl');
            }

            const pendingKey = `v7:pending_upn_change:${aUser.id}`;
            const queueKey = 'v7:queue:upn_changes';

            if (targetUpn !== currentUpn) {
                const pendingTarget = await ctx.redis.get(pendingKey);
                if (pendingTarget !== targetUpn) {
                    logInfo(`[sync-processor.ts][syncUserOptimized] UPN change needed for ${aUser.id}: ${currentUpn} -> ${targetUpn}. Queueing change with 2-day delay...`);

                    const delayMs = (Number(process.env.UPN_CHANGE_DELAY_SECONDS) || 172800) * 1000;
                    const executionTime = Date.now() + delayMs;
                    const changeDateStr = new Date(executionTime).toLocaleDateString('nl-NL', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                    });

                    const task = {
                        entraId: aUser.id,
                        targetUpn,
                        oldUpn: currentUpn,
                        firstName: aUser.givenName || 'lid'
                    };

                    await ctx.redis.set(pendingKey, targetUpn);
                    await ctx.redis.zadd(queueKey, executionTime, JSON.stringify(task));

                    if (process.env.MAIL_SERVICE_URL) {
                        logInfo(`[sync-processor.ts][syncUserOptimized] Sending immediate UPN change warning email to ${aUser.mail || currentUpn}...`);
                        await fetch(`${process.env.MAIL_SERVICE_URL}/api/mail/send`, {
                            method: 'POST',
                            headers: withCorrelationHeader({
                                'Authorization': `Bearer ${process.env.INTERNAL_SERVICE_TOKEN}`,
                                'Content-Type': 'application/json'
                            }),
                            body: JSON.stringify({
                                to: aUser.mail || currentUpn,
                                templateId: 'upn_changed',
                                data: {
                                    firstName: aUser.givenName || 'lid',
                                    oldUpn: currentUpn,
                                    newUpn: targetUpn,
                                    changeDate: changeDateStr
                                }
                            })
                        }).catch((err: unknown) => {
                            safeConsoleError(`[sync-processor.ts][syncUserOptimized] Failed to send UPN changed email to ${aUser.mail || currentUpn}:`, err);
                        });
                    }

                    changes.push({ field: 'UPN-wijziging', old: currentUpn, new: `${targetUpn} (gepland op ${changeDateStr})` });
                }
            } else {
                const pendingTarget = await ctx.redis.get(pendingKey);
                if (pendingTarget) {
                    logInfo(`[sync-processor.ts][syncUserOptimized] User ${aUser.id} is in correct state now. Cancelling pending UPN change to ${pendingTarget}.`);
                    await ctx.redis.del(pendingKey);
                    changes.push({ field: 'UPN-wijziging', old: pendingTarget, new: 'Geannuleerd' });
                }
            }
        }

        const email = (aUser.mail || aUser.userPrincipalName).toLowerCase();
        const azureTitle = normalizeAzureTitle(aUser.jobTitle);
        let dUser = ctx.userCacheByEntra.get(aUser.id);
        let isNewUser = false;

        if (!dUser && ctx.options.forceLink) {
            const existingByEmail = ctx.userCacheByEmail
                ? ctx.userCacheByEmail.get(email)
                : await DbService.getUserByEmail(email);

            if (existingByEmail && !existingByEmail.entra_id) {
                logInfo(`[sync-processor.ts][syncUserOptimized] Linking existing user ${email} to Entra ID ${aUser.id}`);
                await DbService.updateUser(existingByEmail.id, {
                    entra_id: aUser.id,
                    provider: 'microsoft',
                    external_identifier: email
                });
                dUser = { ...existingByEmail, entra_id: aUser.id, provider: 'microsoft', external_identifier: email };
                ctx.userCacheByEntra.set(aUser.id, dUser);
                ctx.userCacheByEmail?.set(email, dUser);
                changes.push({ field: 'Entra-koppeling', old: 'Geen Entra ID', new: aUser.id });
            }
        }

        if (!dUser) {
            const csa = aUser.customSecurityAttributes?.SalveMundiLidmaatschap;
            const phone = aUser.mobilePhone || '';

            let dob: string | undefined;
            if (csa?.Geboortedatum) {
                dob = sanitizeAzureDate(csa.Geboortedatum.includes('-') ? csa.Geboortedatum : parseAzureDate(csa.Geboortedatum)) || undefined;
            } else if (aUser.birthday) {
                dob = sanitizeAzureDate(new Date(aUser.birthday).toISOString().split('T')[0]) || undefined;
            }

            let expiry: string | undefined;
            const date = csa?.VerloopdatumStr || csa?.Verloopdatum;
            if (date) {
                expiry = sanitizeAzureDate(parseAzureDate(date)) || undefined;
            }

            let paidDate: string | undefined;
            const pDate = csa?.OrigineleBetaalDatumStr || csa?.OrigineleBetaalDatum;
            if (pDate) {
                paidDate = sanitizeAzureDate(parseAzureDate(pDate)) || undefined;
            }

            try {
                dUser = await DbService.createUser({
                    id: crypto.randomUUID(),
                    first_name: aUser.givenName || '',
                    last_name: aUser.surname || '',
                    email,
                    title: azureTitle,
                    entra_id: aUser.id,
                    status: 'active',
                    text_direction: 'auto',
                    phone_number: phone,
                    date_of_birth: dob,
                    membership_expiry: expiry,
                    originele_betaaldatum: paidDate,
                    membership_status: 'none',
                    emailverified: true,
                    provider: 'microsoft',
                    external_identifier: email
                });
                ctx.userCacheByEntra.set(aUser.id, dUser);
                ctx.userCacheByEmail?.set(email, dUser);
                isNewUser = true;
                ctx.status.createdCount++;
                changes.push({ field: 'Account', old: 'Bestaat niet', new: 'Nieuw lid aangemaakt' });
            } catch (error) {
                safeConsoleError('[sync-processor.ts][syncUserOptimized] [createUser]', error);
                throw new Error(`Kon gebruiker ${email} niet aanmaken. Bestaat waarschijnlijk al zonder Entra ID. Gebruik 'Forceer Entra-koppeling' om te koppelen.`, { cause: error });
            }
        }

        const currentUser = dUser;
        const csa = aUser.customSecurityAttributes?.SalveMundiLidmaatschap;
        const updatePayload: Record<string, unknown> = {};
        const fields = ctx.options.fields || [];

        if (fields.includes('status') && currentUser.status !== 'active') {
            updatePayload.status = 'active';
            changes.push({ field: 'Accountstatus', old: currentUser.status || 'Leeg', new: 'active' });
        }

        if (fields.includes('membership_expiry')) {
            const date = csa?.VerloopdatumStr || csa?.Verloopdatum;
            const parsed = date ? sanitizeAzureDate(parseAzureDate(date)) : null;
            if (parsed && currentUser.membership_expiry !== parsed) {
                if (!currentUser.membership_expiry || new Date(parsed).getTime() >= new Date(currentUser.membership_expiry).getTime()) {
                    updatePayload.membership_expiry = parsed;
                    changes.push({ field: 'Verloopdatum', old: currentUser.membership_expiry || 'Leeg', new: parsed });
                }
            }
        }

        if (fields.includes('geboortedatum')) {
            let azureDob: string | null = null;
            if (csa?.Geboortedatum) {
                azureDob = sanitizeAzureDate(csa.Geboortedatum.includes('-') ? csa.Geboortedatum : parseAzureDate(csa.Geboortedatum));
            } else if (aUser.birthday) {
                azureDob = sanitizeAzureDate(new Date(aUser.birthday).toISOString().split('T')[0]);
            }
            if (azureDob && currentUser.date_of_birth !== azureDob) {
                updatePayload.date_of_birth = azureDob;
                changes.push({ field: 'Geboortedatum', old: currentUser.date_of_birth || 'Leeg', new: azureDob });
            }
        }

        if (fields.includes('originele_betaaldatum')) {
            const pDate = csa?.OrigineleBetaalDatumStr || csa?.OrigineleBetaalDatum;
            const parsed = pDate ? sanitizeAzureDate(parseAzureDate(pDate)) : null;
            if (parsed && currentUser.originele_betaaldatum !== parsed) {
                updatePayload.originele_betaaldatum = parsed;
                changes.push({ field: 'Originele betaaldatum', old: currentUser.originele_betaaldatum || 'Leeg', new: parsed });
            }
        }

        if (fields.includes('phone_number') && aUser.mobilePhone && currentUser.phone_number !== aUser.mobilePhone) {
            updatePayload.phone_number = aUser.mobilePhone;
            changes.push({ field: 'Telefoonnummer', old: currentUser.phone_number || 'Leeg', new: aUser.mobilePhone });
        }

        if (currentUser.provider !== 'microsoft') {
            updatePayload.provider = 'microsoft';
            changes.push({ field: 'Authenticatieprovider', old: currentUser.provider || 'Standaard', new: 'microsoft' });
        }

        if (currentUser.email !== email) {
            updatePayload.email = email;
            changes.push({ field: 'E-mailadres', old: currentUser.email || 'Leeg', new: email });
        }

        if (currentUser.external_identifier !== email) {
            updatePayload.external_identifier = email;
            changes.push({ field: 'Externe identifier', old: currentUser.external_identifier || 'Leeg', new: email });
        }

        if (!currentUser.emailverified) {
            updatePayload.emailverified = true;
            changes.push({ field: 'E-mail geverifieerd', old: 'Nee', new: 'Ja' });
        }

        const currentTitle = currentUser.title ?? null;
        if (currentTitle !== azureTitle) {
            updatePayload.title = azureTitle;
            changes.push({
                field: 'Functietitel',
                old: currentTitle || 'Leeg',
                new: azureTitle || 'Leeg'
            });
        }

        if (Object.keys(updatePayload).length > 0) {
            await DbService.updateUser(currentUser.id, updatePayload);
        }

        if (fields.includes('membership_status') || fields.includes('membership_expiry')) {
            const lifecycleChanges = await SyncLifecycle.handleLifecycle(ctx, aUser, currentUser, updatePayload.membership_expiry as string | null | undefined);
            changes.push(...lifecycleChanges);
        }

        if (fields.includes('committees')) {
            const currentMemberships = ctx.membershipCache.get(currentUser.id) || [];
            const azureMemberships = ctx.membershipMap.get(aUser.id) || new Map<number, boolean>();

            for (const [committeeId, isLeader] of azureMemberships) {
                const committee = ctx.committeeByIdCache?.get(Number(committeeId));
                const committeeName = committee?.name || `ID ${committeeId}`;
                const existing = currentMemberships.find((m) => m.committee_id === committeeId);

                if (!existing) {
                    await DbService.addMemberToCommittee(currentUser.id, committeeId, isLeader);
                    changes.push({ field: 'Commissie', old: 'Geen', new: `Toegevoegd aan ${committeeName}${isLeader ? ' (Leider)' : ''}` });
                } else if (Boolean(existing.is_leader) !== isLeader) {
                    await DbService.updateCommitteeMember(existing.id, { is_leader: isLeader });
                    changes.push({
                        field: `${committeeName} rol`,
                        old: existing.is_leader ? 'Leider' : 'Lid',
                        new: isLeader ? 'Leider' : 'Lid'
                    });
                }
            }

            for (const current of currentMemberships) {
                const committeeIdNum = current.committee_id;

                if (!azureMemberships.has(committeeIdNum)) {
                    const committee = ctx.committeeByIdCache?.get(committeeIdNum);
                    const committeeName = committee?.name || `ID ${committeeIdNum}`;

                    await DbService.removeMemberFromCommittee(current.id);
                    changes.push({ field: 'Commissie', old: committeeName, new: 'Verwijderd' });
                }
            }
        }

        if (fields.includes('profile_photo')) {
            let photo = ctx.photoCache?.get(aUser.id);

            if (photo === undefined) {
                photo = await GraphService.getUserPhoto(aUser.id);
            }

            if (photo) {
                const photoHash = crypto.createHash('sha256').update(photo.buffer).digest('hex');
                const photoHashKey = `v7:sync:photo_hash:${aUser.id}`;
                const cachedHash = await ctx.redis.get(photoHashKey);
                const shouldUpload = Boolean(ctx.options.forceSyncPhotos) || !currentUser.avatar || cachedHash !== photoHash;

                if (shouldUpload) {
                    await DirectusService.uploadUserAvatar(currentUser.id, photo.buffer, `avatar_${aUser.id}.jpg`, photo.contentType);
                    await ctx.redis.set(photoHashKey, photoHash, 'EX', PHOTO_HASH_TTL_SECONDS);
                    changes.push({ field: 'Profielfoto', old: currentUser.avatar ? 'Bestaand' : 'Geen', new: 'Bijgewerkt vanuit Azure' });
                }
            }
        }

        if (isNewUser) {
            ctx.status.createdUsers.push({
                email,
                changes
            });
        } else if (changes.length > 0) {
            if (!ctx.processedEmails) ctx.processedEmails = new Set<string>();
            if (!ctx.processedEmails.has(email)) {
                ctx.status.successCount++;
                ctx.processedEmails.add(email);
            }

            ctx.status.successfulUsers.push({
                email,
                changes
            });
        }
    }
}
