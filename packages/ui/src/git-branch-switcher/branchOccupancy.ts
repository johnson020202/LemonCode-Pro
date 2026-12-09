function comparableCheckoutPath(path: string): string {
    const normalized = path.trim().replaceAll("\\", "/").replace(/\/+$/u, "");
    return /^[a-z]:\//iu.test(normalized) || normalized.startsWith("//")
        ? normalized.toLowerCase()
        : normalized;
}
export function findBranchWorktree<T extends { branch: string; checkoutPath: string; }>(bindings: T[], branchName: string, checkedOutPath: string | null | undefined): T | undefined {
    if (!checkedOutPath)
        return undefined;
    const expected = comparableCheckoutPath(checkedOutPath);
    return bindings.find((binding) => binding.branch === branchName && comparableCheckoutPath(binding.checkoutPath) === expected);
}
