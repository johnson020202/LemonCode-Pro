import type { WorktreeContext } from "./ports.js";
export async function removeManagedCheckout(
  { store, git }: WorktreeContext,
  checkout: { id: string; checkoutPath: string; repositoryRoot: string },
) {
  await store.assertManagedPath(checkout.checkoutPath);
  if (checkout.checkoutPath !== store.checkout(checkout.id))
    throw new Error("Managed worktree record path does not match its ID");
  if (await git.registered(checkout.repositoryRoot, checkout.checkoutPath)) {
    try {
      await git.command(checkout.repositoryRoot, [ "worktree", "remove", "--force", checkout.checkoutPath, ]);
    } catch (error) {
      if (await git.registered(checkout.repositoryRoot, checkout.checkoutPath)) throw error;
    }
  }
  if (await git.registered(checkout.repositoryRoot, checkout.checkoutPath))
    throw new Error("Managed worktree registration still exists after removal");
  await store.removeCheckout(checkout.checkoutPath);
  if (await store.exists(checkout.checkoutPath))
    throw new Error("Managed worktree directory still exists after removal");
}
