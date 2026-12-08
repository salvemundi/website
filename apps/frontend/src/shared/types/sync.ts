import { AZURE_SYNC_FIELDS, type AzureSyncField } from '@salvemundi/validations';

export interface SyncChange {
    field: string;
    old: unknown;
    new: unknown;
}

export interface SyncErrorLog {
    email: string;
    message: string;
    timestamp: string;
    stack?: string;
}

export interface SyncWarningLog {
    email: string;
    message: string;
}

export interface SyncMissingDataLog {
    email: string;
    reason: string;
}

export interface SyncUserLog {
    email: string;
    changes?: SyncChange[];
}

export interface SyncExcludedLog {
    email: string;
}

export interface SyncMovedUser {
    email: string;
    name?: string;
}

export type SyncRunState = 'idle' | 'starting' | 'running' | 'completed' | 'failed' | 'aborted';

export interface SyncStatus {
    jobId?: string;
    active: boolean;
    status: SyncRunState;
    total: number;
    processed: number;
    errorCount: number;
    warningCount: number;
    missingDataCount: number;
    successCount: number;
    excludedCount: number;
    createdCount: number;
    movedActiveCount?: number;
    movedExpiredCount?: number;
    movedActiveUsers?: SyncMovedUser[];
    movedExpiredUsers?: SyncMovedUser[];
    errors: SyncErrorLog[];
    warnings: SyncWarningLog[];
    missingData: SyncMissingDataLog[];
    successfulUsers: SyncUserLog[];
    excludedUsers: SyncExcludedLog[];
    createdUsers: SyncUserLog[];
    startTime?: string;
    endTime?: string;
    lastHeartbeat?: string;
    abortRequested?: boolean;
    fatalError?: { message: string; stack?: string };
}

export type SyncResultFilter = 'all' | 'success' | 'created' | 'warnings' | 'missing' | 'errors' | 'excluded';

export type SyncMode = 'full' | 'single';

export type GetSyncStatusResult =
    | { success: true; status: SyncStatus }
    | { success: false; error: string };

export type SyncActionResult =
    | { success: true; message?: string }
    | { success: false; error: string };

export interface SyncFieldOption {
    id: AzureSyncField;
    label: string;
}

export const SYNC_FIELD_OPTIONS: readonly SyncFieldOption[] = [
    { id: 'status', label: 'Accountstatus' },
    { id: 'membership_status', label: 'Lidmaatschap & Groepen' },
    { id: 'membership_expiry', label: 'Verloopdatum' },
    { id: 'originele_betaaldatum', label: 'Originele betaaldatum' },
    { id: 'geboortedatum', label: 'Geboortedatum' },
    { id: 'phone_number', label: 'Telefoonnummer' },
    { id: 'committees', label: 'Commissies' },
    { id: 'profile_photo', label: 'Profielfoto' },
];

export const DEFAULT_SYNC_FIELDS: AzureSyncField[] = [...AZURE_SYNC_FIELDS];

export const EMPTY_SYNC_STATUS: SyncStatus = {
    active: false,
    status: 'idle',
    total: 0,
    processed: 0,
    errorCount: 0,
    warningCount: 0,
    missingDataCount: 0,
    successCount: 0,
    excludedCount: 0,
    createdCount: 0,
    movedActiveCount: 0,
    movedExpiredCount: 0,
    movedActiveUsers: [],
    movedExpiredUsers: [],
    errors: [],
    warnings: [],
    missingData: [],
    successfulUsers: [],
    excludedUsers: [],
    createdUsers: [],
    abortRequested: false,
};

export function getSyncStateLabel(state?: SyncRunState): string {
    switch (state) {
        case 'starting':
            return 'Starten...';
        case 'running':
            return 'Bezig';
        case 'completed':
            return 'Voltooid';
        case 'failed':
            return 'Mislukt';
        case 'aborted':
            return 'Afgebroken';
        case 'idle':
        default:
            return 'Inactief';
    }
}

export function getSyncStateColor(state?: SyncRunState): 'brand' | 'success' | 'accent' | 'error' | undefined {
    switch (state) {
        case 'starting':
        case 'running':
            return 'brand';
        case 'completed':
            return 'success';
        case 'aborted':
            return 'accent';
        case 'failed':
            return 'error';
        case 'idle':
        default:
            return undefined;
    }
}
