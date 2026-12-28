'use client';

import React from 'react';
import { useAuth, useAuthActions } from '@/features/auth/providers/auth-provider';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatActivityDateTime } from '@/shared/lib/activity-utils';
import { isActiveMember } from '@salvemundi/validations/client';
import { isDeadlinePassed } from '@/shared/lib/utils/date';
import {
    getActivitySocialProof,
    getMemberDiscountInfo,
    type SignupCounterThresholdType,
} from '@/shared/lib/conversion-ux';

import ActiviteitGridCard from './card/ActiviteitGridCard';
import ActiviteitListCard from './card/ActiviteitListCard';

interface ActiviteitCardProps {
    id?: number | string;
    description?: string;
    short_description?: string | null;
    description_logged_in?: string;
    image?: string | { id: string; type?: string | null } | null;
    date?: string;
    endDate?: string;
    startTime?: string | null;
    endTime?: string | null;
    location?: string | null;
    title?: string;
    price?: number | string;
    priceMembers?: number | string | null;
    priceNonMembers?: number | string | null;
    signupCount?: number | null;
    maxSignUps?: number | null;
    showSignupCounter?: boolean | null;
    thresholdType?: SignupCounterThresholdType | null;
    thresholdValue?: number | null;
    isPast?: boolean;
    onSignup?: (data: { title: string; date?: string; description: string; price: number }) => void;
    onShowDetails?: () => void;
    requiresLogin?: boolean;
    isSignedUp?: boolean;
    isFull?: boolean;
    variant?: 'grid' | 'list';
    committeeName?: string;
    registrationDeadline?: string;
    contact?: string;
    onlyMembers?: boolean;
    serverTime?: string;
}

const ActiviteitCard: React.FC<ActiviteitCardProps> = ({
    description = '',
    short_description = null,
    image,
    title = 'Activiteit',
    date,
    endDate,
    startTime,
    endTime,
    location,
    price,
    priceMembers,
    priceNonMembers,
    signupCount,
    maxSignUps,
    showSignupCounter = true,
    thresholdType = null,
    thresholdValue = null,
    isPast = false,
    onSignup,
    onShowDetails,
    requiresLogin = false,
    isSignedUp = false,
    isFull = false,
    variant = 'grid',
    committeeName,
    contact,
    registrationDeadline,
    onlyMembers = false,
    serverTime
}) => {
    const { showToast } = useBeheerToast();
    const { isAuthenticated, user } = useAuth();
    const { login: loginWithMicrosoft } = useAuthActions();

    const alreadySignedUp = Boolean(isSignedUp);
    const isFullActivity = Boolean(isFull);
    const isListVariant = variant === 'list';
    const now = serverTime ? new Date(serverTime) : new Date();
    const deadlinePassed = isDeadlinePassed(registrationDeadline, now);
    const cannotSignUp = alreadySignedUp || deadlinePassed || isFullActivity;

    const handleSignupClick = (e: React.MouseEvent) => {
        e.stopPropagation();

        if (onlyMembers && !isActiveMember(user)) {
            if (!isAuthenticated) {
                const returnTo = window.location.pathname + window.location.search;
                localStorage.setItem('auth_return_to', returnTo);
                void loginWithMicrosoft();
            } else {
                showToast('Deze activiteit is alleen voor leden.', 'error');
            }
            return;
        }

        if (requiresLogin && !isAuthenticated) {
            const returnTo = window.location.pathname + window.location.search;
            localStorage.setItem('auth_return_to', returnTo);
            void loginWithMicrosoft();
            return;
        }

        onSignup?.({ title, date, description, price: Number(price) || 0 });
    };

    const safePrice = (Number(price) || 0).toFixed(2);
    const isClosedOrPast = isPast || deadlinePassed;
    const isMember = isActiveMember(user);
    const socialProof = getActivitySocialProof(signupCount, maxSignUps, {
        showSignupCounter,
        thresholdType,
        thresholdValue,
        isPastOrClosed: isClosedOrPast,
    });
    const memberDiscount = getMemberDiscountInfo(priceMembers, priceNonMembers, onlyMembers, {
        isActiveMember: isMember,
        isPastOrClosed: isClosedOrPast,
    });

    const cleanCommitteeName = (name?: string) => {
        if (!name) return 'Algemene Activiteit';
        return name.replace(/\s*(\|\||[-–—])\s*SALVE MUNDI\s*$/gi, '').trim() || name;
    };

    const committeeLabel = cleanCommitteeName(committeeName);

    const { displayDate, timeRange } = formatActivityDateTime(
        {
            event_date: date || '',
            event_date_end: endDate,
            event_time: startTime,
            event_time_end: endTime
        },
        variant
    );

    return isListVariant ? (
        <ActiviteitListCard
            title={title}
            image={image ?? null}
            displayDate={displayDate}
            timeRange={timeRange}
            location={location ?? null}
            description={description}
            short_description={short_description}
            safePrice={safePrice}
            socialProof={socialProof}
            memberDiscountLabel={memberDiscount?.label ?? null}
            committeeLabel={committeeLabel}
            onlyMembers={onlyMembers}
            isPast={isPast}
            cannotSignUp={cannotSignUp}
            alreadySignedUp={alreadySignedUp}
            isDeadlinePassed={deadlinePassed}
            isFull={isFullActivity}
            contact={contact}
            handleSignupClick={handleSignupClick}
            onShowDetails={onShowDetails}
        />
    ) : (
        <ActiviteitGridCard
            title={title}
            image={image ?? null}
            displayDate={displayDate}
            timeRange={timeRange}
            description={description}
            short_description={short_description}
            safePrice={safePrice}
            socialProof={socialProof}
            memberDiscountLabel={memberDiscount?.label ?? null}
            committeeLabel={committeeLabel}
            onlyMembers={onlyMembers}
            isPast={isPast}
            cannotSignUp={cannotSignUp}
            alreadySignedUp={alreadySignedUp}
            isDeadlinePassed={deadlinePassed}
            isFull={isFullActivity}
            handleSignupClick={handleSignupClick}
            onShowDetails={onShowDetails}
        />
    );
};

export default ActiviteitCard;
