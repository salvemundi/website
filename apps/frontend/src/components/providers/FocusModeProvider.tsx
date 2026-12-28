'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react';

interface FocusModeContextValue {
    isFocusMode: boolean;
    enterFocusMode: () => () => void;
}

const FocusModeContext = createContext<FocusModeContextValue | null>(null);

export function FocusModeProvider({ children }: { children: ReactNode }) {
    const [activeScopes, setActiveScopes] = useState(0);

    const enterFocusMode = useCallback(() => {
        setActiveScopes((prev) => prev + 1);
        let released = false;
        return () => {
            if (released) return;
            released = true;
            setActiveScopes((prev) => Math.max(0, prev - 1));
        };
    }, []);

    const value = useMemo<FocusModeContextValue>(
        () => ({
            isFocusMode: activeScopes > 0,
            enterFocusMode,
        }),
        [activeScopes, enterFocusMode]
    );

    return (
        <FocusModeContext.Provider value={value}>
            {children}
        </FocusModeContext.Provider>
    );
}

export function FocusModeScope({ children }: { children: ReactNode }) {
    const context = useContext(FocusModeContext);
    const enterFocusMode = context?.enterFocusMode;

    useEffect(() => {
        if (!enterFocusMode) return undefined;
        return enterFocusMode();
    }, [enterFocusMode]);

    return <>{children}</>;
}

export function useIsFocusMode(): boolean {
    const context = useContext(FocusModeContext);
    return context?.isFocusMode ?? false;
}
