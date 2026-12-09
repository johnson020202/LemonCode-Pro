export function withDeadline<T>(operation: Promise<T>, timeoutMs: number, createError: () => Error): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(createError());
        }, timeoutMs);
        operation.then((value) => {
            clearTimeout(timer);
            resolve(value);
        }, (error: unknown) => {
            clearTimeout(timer);
            reject(error);
        });
    });
}
