'use client';

import React, { createContext, useContext } from 'react';

interface GuardAccessContextType {
    canToggleVisibility: boolean;
    canExport: boolean;
}

const GuardAccessContext = createContext<GuardAccessContextType>({
    canToggleVisibility: false,
    canExport: false,
});

export function GuardAccessClientProvider({
    children,
    canToggleVisibility,
    canExport,
}: {
    children: React.ReactNode;
    canToggleVisibility: boolean;
    canExport: boolean;
}) {
    return (
        <GuardAccessContext.Provider value={{ canToggleVisibility, canExport }}>
            {children}
        </GuardAccessContext.Provider>
    );
}

export function useGuardAccess() {
    return useContext(GuardAccessContext);
}