export function batchGitPathspecs(paths: readonly string[]): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [],
    bytes = 0;
  for (const path of paths) {
    const cost = Buffer.byteLength(path, "utf8") * 2 + 3;
    if (batch.length && bytes + cost > 8_000) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(path);
    bytes += cost;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
