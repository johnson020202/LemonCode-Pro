export function createGitRefreshScheduler<T>(options: { read: (extended: boolean) => Promise<T>; onStart: () => void; onResult: (result: T) => void; onError: (error: unknown) => void; }) {
  let disposed = false;
  let running = false;
  let pending: boolean | null = null;
  const drain = async () => {
    if (running || disposed) return;
    running = true;
    try {
      while (pending !== null && !disposed) {
        const extended = pending;
        pending = null;
        options.onStart();
        try {
          const result = await options.read(extended);
          if (!disposed) options.onResult(result);
        } catch (error) {
          if (!disposed) options.onError(error);
        }
      }
    } finally {
      running = false;
    }
  };
  return {
    request(extended: boolean) {
      if (disposed) return;
      pending = (pending ?? false) || extended;
      void drain();
    },
    dispose() {
      disposed = true;
      pending = null;
    },
  };
}
