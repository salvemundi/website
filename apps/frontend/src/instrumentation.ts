import type { Instrumentation } from 'next';

export async function register(): Promise<void> {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        const { registerNodeInstrumentation } = await import('./instrumentation.node');
        await registerNodeInstrumentation();
    }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        const { handleNodeRequestError } = await import('./instrumentation.node');
        await handleNodeRequestError(err, request, context);
    }
};
