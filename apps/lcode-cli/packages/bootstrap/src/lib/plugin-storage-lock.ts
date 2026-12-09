const chains = new Map<string, Promise<unknown>>();
export async function withPluginStorageLock<T>(storageRoot: string, operation: () => Promise<T>): Promise<T> {
    const previous = chains.get(storageRoot) ?? Promise.resolve();
    const gate = previous.then(() => undefined, () => undefined);
    const run = gate.then(() => operation());
    chains.set(storageRoot, run.then(() => undefined, () => undefined));
    return run;
}
