import type { IWorktreeService, CheckoutLease } from "../worktree/contract.js";
export function createWorktreeClientLeases(service: IWorktreeService, clientId: string) {
  const leases = new Map<string, CheckoutLease>();
  const pending = new Set<Promise<unknown>>();
  let exited = false;
  const owner = (id: string) => `${clientId}:${id}`;
  const scoped = Object.create(service) as IWorktreeService;
  scoped.acquireCheckout = async (params) => {
    if (exited) throw new Error("Agent process already exited");
    const operation = service
      .acquireCheckout({ ...params, ownerId: owner(params.ownerId) })
      .then(async (lease) => {
        leases.set(lease.token, lease);
        if (exited) {
          await service.releaseCheckout({ token: lease.token, ownerId: lease.ownerId });
          leases.delete(lease.token);
          throw new Error("Agent process exited before checkout grant");
        }
        return lease;
      });
    pending.add(operation);
    try {
      return await operation;
    } finally {
      pending.delete(operation);
    }
  };
  scoped.releaseCheckout = async (params) => {
    await service.releaseCheckout({ ...params, ownerId: owner(params.ownerId) });
    leases.delete(params.token);
  };
  return {
    service: scoped,
    async disposeAfterProcessExit() {
      exited = true;
      await Promise.allSettled(pending);
      for (const [token, lease] of leases) {
        await service.releaseCheckout({ token, ownerId: lease.ownerId });
        leases.delete(token);
      }
    },
  };
}
