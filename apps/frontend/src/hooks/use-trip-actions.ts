import { useState, useTransition, useOptimistic } from 'react';
import type { TripSignup } from '@salvemundi/validations';
import {
    updateSignupStatus,
    deleteTripSignup,
} from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { getStatusBadge } from '@/lib/reis/trip-beheer.utils';
import type { ToastType } from '@/hooks/use-beheer-toast';

type OptimisticAction =
    | { type: 'update_status'; id: number; status: TripSignup['status'] }
    | { type: 'delete'; id: number };

export function useTripActions(
    initialSignups: TripSignup[],
    showToast: (message: string, type: ToastType) => void
) {
    const [, startTransition] = useTransition();

    const [optimisticSignups, setOptimisticSignups] = useOptimistic<TripSignup[], OptimisticAction>(
        initialSignups,
        (state, action) => {
            switch (action.type) {
                case 'update_status':
                    return state.map((s) =>
                        s.id === action.id ? { ...s, status: action.status } : s
                    );
                case 'delete':
                    return state.filter((s) => s.id !== action.id);
                default:
                    return state;
            }
        }
    );

    const [actionStates, setActionStates] = useState({
        delete: new Set<number>(),
        status: new Set<number>(),
    });

    const handleStatusChange = (id: number, newStatus: string) => {
        const updatedStatus = newStatus as TripSignup['status'];
        const statusLabel = getStatusBadge(newStatus).label;

        startTransition(async () => {
            setOptimisticSignups({ type: 'update_status', id, status: updatedStatus });
            setActionStates((prev) => ({ ...prev, status: new Set(prev.status).add(id) }));

            try {
                const res = await updateSignupStatus(id, newStatus);
                if (res.success) {
                    showToast(`Status bijgewerkt naar ${statusLabel}`, 'success');
                } else {
                    showToast(res.error || 'Fout bij bijwerken status.', 'error');
                }
            } catch (error) {
                const msg = error instanceof Error ? error.message : 'Fout bij bijwerken status.';
                showToast(msg, 'error');
            } finally {
                setActionStates((prev) => {
                    const newSet = new Set(prev.status);
                    newSet.delete(id);
                    return { ...prev, status: newSet };
                });
            }
        });
    };

    const handleDelete = (id: number, onSuccess?: () => void) => {
        startTransition(async () => {
            setOptimisticSignups({ type: 'delete', id });
            setActionStates((prev) => ({ ...prev, delete: new Set(prev.delete).add(id) }));
            try {
                const res = await deleteTripSignup(id);
                if (res.success) {
                    showToast('Aanmelding succesvol verwijderd', 'success');
                    if (onSuccess) onSuccess();
                } else {
                    showToast(res.error || 'Fout bij verwijderen aanmelding.', 'error');
                }
            } catch (error) {
                const msg =
                    error instanceof Error ? error.message : 'Fout bij verwijderen aanmelding.';
                showToast(msg, 'error');
            } finally {
                setActionStates((prev) => {
                    const newSet = new Set(prev.delete);
                    newSet.delete(id);
                    return { ...prev, delete: newSet };
                });
            }
        });
    };

    return {
        signups: optimisticSignups,
        actionStates,
        handleStatusChange,
        handleDelete,
    };
}
