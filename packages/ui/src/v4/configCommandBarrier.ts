interface ConfigCommandBarrier { enqueue<T>(command: () => Promise<T>): Promise<T>; wait(): Promise<void>; }
export function createConfigCommandBarrier(): ConfigCommandBarrier {
    let pending: Promise<void> = Promise.resolve();
    return {
        enqueue<T>(command: () => Promise<T>): Promise<T> {
            const result = pending.then(command, command);
            pending = result.then(() => undefined, () => undefined);
            return result;
        },
        wait(): Promise<void> {
            return pending;
        },
    };
}
