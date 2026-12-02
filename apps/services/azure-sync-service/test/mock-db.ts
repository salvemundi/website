import { mock } from 'bun:test';
import * as drizzleOrm from 'drizzle-orm';
import * as realSchema from '@salvemundi/db/schema';

export interface MockDbDelegate {
    select?: (...args: unknown[]) => unknown;
    insert?: (...args: unknown[]) => unknown;
    update?: (...args: unknown[]) => unknown;
    delete?: (...args: unknown[]) => unknown;
}

let activeDelegate: MockDbDelegate = {};

export function setMockDb(delegate: MockDbDelegate): void {
    activeDelegate = delegate;
}

const mockDb = {
    select: (...args: unknown[]) => {
        if (!activeDelegate.select) throw new Error('mockDb.select not configured');
        return activeDelegate.select(...args);
    },
    insert: (...args: unknown[]) => {
        if (!activeDelegate.insert) throw new Error('mockDb.insert not configured');
        return activeDelegate.insert(...args);
    },
    update: (...args: unknown[]) => {
        if (!activeDelegate.update) throw new Error('mockDb.update not configured');
        return activeDelegate.update(...args);
    },
    delete: (...args: unknown[]) => {
        if (!activeDelegate.delete) throw new Error('mockDb.delete not configured');
        return activeDelegate.delete(...args);
    },
};

await mock.module('@salvemundi/db', () => ({
    ...drizzleOrm,
    db: mockDb,
    client: { end: mock() },
    schema: realSchema,
}));
