'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { type AzureSyncField, type AzureSyncRunOptions } from '@salvemundi/validations';
import { triggerFullSyncAction, triggerUserSyncAction } from '@/server/actions/infrastructure/azure-sync/sync-tasks.actions';
import { getSyncStatusAction, stopSyncAction, resetSyncStatusAction } from '@/server/actions/infrastructure/azure-sync/sync-monitoring.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { safeConsoleError } from '@/server/utils/logger';
import {
    DEFAULT_SYNC_FIELDS,
    EMPTY_SYNC_STATUS,
    type SyncMode,
    type SyncResultFilter,
    type SyncStatus,
} from '@/shared/types/sync';

interface SyncContextType {
    status: SyncStatus;
    connectionError: string | null;
    isStartingSync: boolean;
    isStopping: boolean;
    isResetting: boolean;
    isUserSyncLoading: boolean;
    syncMode: SyncMode;
    setSyncMode: (mode: SyncMode) => void;
    entraId: string;
    setEntraId: (id: string) => void;
    lastUpdated: Date | null;
    selectedSyncFields: AzureSyncField[];
    setSelectedSyncFields: (fields: AzureSyncField[]) => void;
    selectAllFields: () => void;
    clearAllFields: () => void;
    forceLink: boolean;
    setForceLink: (val: boolean) => void;
    activeOnly: boolean;
    setActiveOnly: (val: boolean) => void;
    forceSyncPhotos: boolean;
    setForceSyncPhotos: (val: boolean) => void;
    sendExpiryEmails: boolean;
    setSendExpiryEmails: (val: boolean) => void;
    convertUpn: boolean;
    setConvertUpn: (val: boolean) => void;
    ignoreGracePeriod: boolean;
    setIgnoreGracePeriod: (val: boolean) => void;
    resultFilter: SyncResultFilter;
    setResultFilter: (filter: SyncResultFilter) => void;
    searchQuery: string;
    setSearchQuery: (query: string) => void;
    fetchStatus: () => Promise<void>;
    handleFullSync: () => Promise<void>;
    handleStopSync: () => Promise<void>;
    handleResetSync: () => Promise<void>;
    handleUserSync: (e: React.SyntheticEvent) => Promise<void>;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

interface SyncProviderProps {
    children: ReactNode;
    initialStatus: SyncStatus | null;
    initialError: string | null;
}

export function SyncProvider({ children, initialStatus, initialError }: SyncProviderProps) {
    const { showToast } = useBeheerToast();

    const [status, setStatus] = useState<SyncStatus>(initialStatus ?? EMPTY_SYNC_STATUS);
    const [connectionError, setConnectionError] = useState<string | null>(initialError);
    const [isStartingSync, setIsStartingSync] = useState(false);
    const [isStopping, setIsStopping] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    const [isUserSyncLoading, setIsUserSyncLoading] = useState(false);
    const [syncMode, setSyncMode] = useState<SyncMode>('full');
    const [entraId, setEntraId] = useState('');
    const [lastUpdated, setLastUpdated] = useState<Date | null>(initialStatus ? new Date() : null);

    const [selectedSyncFields, setSelectedSyncFields] = useState<AzureSyncField[]>(DEFAULT_SYNC_FIELDS);
    const [forceLink, setForceLink] = useState(false);
    const [activeOnly, setActiveOnly] = useState(false);
    const [forceSyncPhotos, setForceSyncPhotos] = useState(false);
    const [sendExpiryEmails, setSendExpiryEmails] = useState(false);
    const [convertUpn, setConvertUpn] = useState(true);
    const [ignoreGracePeriod, setIgnoreGracePeriod] = useState(false);
    const [resultFilter, setResultFilter] = useState<SyncResultFilter>('all');
    const [searchQuery, setSearchQuery] = useState('');

    const buildRunOptions = useCallback((): AzureSyncRunOptions => {
        const hasPhotoField = selectedSyncFields.includes('profile_photo');
        const hasLifecycleField =
            selectedSyncFields.includes('membership_status') ||
            selectedSyncFields.includes('membership_expiry');

        return {
            fields: selectedSyncFields,
            forceLink,
            activeOnly,
            forceSyncPhotos: hasPhotoField ? forceSyncPhotos : false,
            sendExpiryEmails: hasLifecycleField ? sendExpiryEmails : false,
            convertUpn,
            ignoreGracePeriod: hasLifecycleField ? ignoreGracePeriod : false,
        };
    }, [selectedSyncFields, forceLink, activeOnly, forceSyncPhotos, sendExpiryEmails, convertUpn, ignoreGracePeriod]);

    const fetchStatus = useCallback(async () => {
        try {
            const result = await getSyncStatusAction();
            if (result.success) {
                setStatus(result.status);
                setConnectionError(null);
                setLastUpdated(new Date());
            } else {
                setConnectionError(result.error);
            }
        } catch (error) {
            safeConsoleError('[SyncContext.tsx][fetchStatus]', error);
            setConnectionError('Kon geen verbinding maken met de sync service.');
        }
    }, []);

    useEffect(() => {
        if (!initialStatus && !initialError) {
            void fetchStatus();
        }
    }, [initialStatus, initialError, fetchStatus]);

    useEffect(() => {
        const isRunning = status.active || status.status === 'running' || status.status === 'starting';
        if (!isRunning && !isStartingSync) return;

        let timeout: ReturnType<typeof setTimeout> | undefined;
        const controller = new AbortController();

        const poll = async () => {
            await fetchStatus();
            if (!controller.signal.aborted) {
                timeout = setTimeout(() => { void poll(); }, 4000);
            }
        };

        timeout = setTimeout(() => { void poll(); }, 2000);

        return () => {
            controller.abort();
            if (timeout) clearTimeout(timeout);
        };
    }, [status.active, status.status, isStartingSync, fetchStatus]);

    const handleFullSync = async () => {
        if (selectedSyncFields.length === 0) {
            showToast('Selecteer minimaal één veld om te synchroniseren.', 'error');
            return;
        }
        const previousStatus = status;
        setIsStartingSync(true);
        setStatus({
            ...EMPTY_SYNC_STATUS,
            status: 'starting',
            active: true,
        });
        try {
            const result = await triggerFullSyncAction(buildRunOptions());
            if (!result.success) {
                showToast(result.error, 'error');
                setStatus(previousStatus);
                await fetchStatus();
            } else {
                showToast('Azure synchronisatie gestart.', 'success');
                await fetchStatus();
            }
        } catch (error) {
            safeConsoleError('[SyncContext.tsx][handleFullSync]', error);
            setStatus(previousStatus);
            showToast('Netwerkfout bij het starten van de synchronisatie.', 'error');
        } finally {
            setIsStartingSync(false);
        }
    };

    const handleStopSync = async () => {
        setIsStopping(true);
        try {
            const result = await stopSyncAction();
            if (!result.success) {
                showToast(result.error, 'error');
            } else {
                showToast('Afbreken van synchronisatie aangevraagd.', 'info');
                await fetchStatus();
            }
        } catch (error) {
            safeConsoleError('[SyncContext.tsx][handleStopSync]', error);
            showToast('Netwerkfout bij het stoppen van de synchronisatie.', 'error');
        } finally {
            setIsStopping(false);
        }
    };

    const handleResetSync = async () => {
        setIsResetting(true);
        try {
            const result = await resetSyncStatusAction();
            if (!result.success) {
                showToast(result.error, 'error');
            } else {
                showToast('Synchronisatiestatus gereset.', 'success');
                await fetchStatus();
            }
        } catch (error) {
            safeConsoleError('[SyncContext.tsx][handleResetSync]', error);
            showToast('Netwerkfout bij het resetten van de synchronisatie.', 'error');
        } finally {
            setIsResetting(false);
        }
    };

    const handleUserSync = async (e: React.SyntheticEvent) => {
        e.preventDefault();
        const trimmed = entraId.trim();
        if (!trimmed) return;
        if (selectedSyncFields.length === 0) {
            showToast('Selecteer minimaal één veld om te synchroniseren.', 'error');
            return;
        }
        setIsUserSyncLoading(true);
        try {
            const result = await triggerUserSyncAction(trimmed, buildRunOptions());
            if (!result.success) {
                showToast(result.error, 'error');
            } else {
                showToast(`Gebruiker ${trimmed} succesvol gesynchroniseerd.`, 'success');
                setEntraId('');
                await fetchStatus();
            }
        } catch (error) {
            safeConsoleError('[SyncContext.tsx][handleUserSync]', error);
            showToast('Netwerkfout bij het synchroniseren van de gebruiker.', 'error');
        } finally {
            setIsUserSyncLoading(false);
        }
    };

    const selectAllFields = () => setSelectedSyncFields(DEFAULT_SYNC_FIELDS);
    const clearAllFields = () => setSelectedSyncFields([]);

    return (
        <SyncContext.Provider value={{
            status,
            connectionError,
            isStartingSync,
            isStopping,
            isResetting,
            isUserSyncLoading,
            syncMode,
            setSyncMode,
            entraId,
            setEntraId,
            lastUpdated,
            selectedSyncFields,
            setSelectedSyncFields,
            selectAllFields,
            clearAllFields,
            forceLink,
            setForceLink,
            activeOnly,
            setActiveOnly,
            forceSyncPhotos,
            setForceSyncPhotos,
            sendExpiryEmails,
            setSendExpiryEmails,
            convertUpn,
            setConvertUpn,
            ignoreGracePeriod,
            setIgnoreGracePeriod,
            resultFilter,
            setResultFilter,
            searchQuery,
            setSearchQuery,
            fetchStatus,
            handleFullSync,
            handleStopSync,
            handleResetSync,
            handleUserSync,
        }}>
            {children}
        </SyncContext.Provider>
    );
}

export function useSync(): SyncContextType {
    const context = useContext(SyncContext);
    if (context === undefined) {
        throw new Error('useSync must be used within a SyncProvider');
    }
    return context;
}
