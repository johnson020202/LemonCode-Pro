function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function normalizeErrorCode(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return undefined;
}
function getErrorCandidate(error: unknown): unknown {
  if (!isRecord(error) || !("error" in error) || !isRecord(error.error)) {
    return error;
  }
  if ("message" in error.error || "code" in error.error) {
    return error.error;
  }
  return error;
}
export interface NormalizedUnknownError { message: string; code?: string; }
export const LCODE_FILE_LOCK_TIMEOUT_ERROR_CODE = "LCODE_FILE_LOCK_TIMEOUT" as const;
export function stringifyUnknownValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null) {
    return "null";
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  try {
    const serialized = JSON.stringify(value);
    if (serialized !== undefined) {
      return serialized;
    }
  } catch {
  }
  return String(value);
}
export function normalizeUnknownError(error: unknown): NormalizedUnknownError {
  const candidate = getErrorCandidate(error);
  if (candidate instanceof Error) {
    const errorWithCode = candidate as Error & { code?: unknown };
    return { message: candidate.message || candidate.name || String(candidate), code: normalizeErrorCode(errorWithCode.code), };
  }
  if (isRecord(candidate)) {
    const code = "code" in candidate ? normalizeErrorCode(candidate.code) : undefined;
    const message =
      "message" in candidate
        ? stringifyUnknownValue(candidate.message)
        : stringifyUnknownValue(candidate);
    return { message: message !== "undefined" && message.length > 0 ? message : stringifyUnknownValue(candidate), code, };
  }
  return { message: stringifyUnknownValue(candidate), };
}
export function isLCodeFileLockTimeoutError(error: unknown): boolean {
  return normalizeUnknownError(error).code === LCODE_FILE_LOCK_TIMEOUT_ERROR_CODE;
}
