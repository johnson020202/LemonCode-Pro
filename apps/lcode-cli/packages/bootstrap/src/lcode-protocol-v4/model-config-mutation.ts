import type { LCodeApp } from "../app/types.js";
const modelConfigMutationTails = new WeakMap<LCodeApp, Promise<void>>();
export async function runSessionModelConfigMutation<T>(app: LCodeApp, operation: () => Promise<T>): Promise<T> {
    const previousTail = modelConfigMutationTails.get(app) ?? Promise.resolve();
    const currentOperation = previousTail.catch(() => undefined).then(operation);
    const currentTail = currentOperation.then(() => undefined, () => undefined);
    modelConfigMutationTails.set(app, currentTail);
    try {
        return await currentOperation;
    }
    finally {
        if (modelConfigMutationTails.get(app) === currentTail) {
            modelConfigMutationTails.delete(app);
        }
    }
}
