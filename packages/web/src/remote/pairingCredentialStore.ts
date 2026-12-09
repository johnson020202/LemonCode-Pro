const STORAGE_KEY = "lcode:remote-pairing:device:v1";
const LEGACY_KEYS = ["lcode:remote-pairing:device", "zcode:remote-pairing:device"] as const;
export interface StoredPairingCredential { roomId: string; deviceId: string; deviceCredential: string; grantedAt: number; }
function getStorage(kind: "localStorage" | "sessionStorage"): Storage | null {
  try {
    return window[kind] ?? null;
  } catch {
    return null;
  }
}
function read(storage: Storage | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function remove(storage: Storage | null, keys: readonly string[]): void {
  for (const key of keys) {
    try {
      storage?.removeItem(key);
    } catch {
    }
  }
}
function parse(raw: string): StoredPairingCredential | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const candidate = value as Record<string, unknown>;
    if (
      typeof candidate.roomId !== "string" ||
      !candidate.roomId.trim() ||
      typeof candidate.deviceId !== "string" ||
      !candidate.deviceId.trim() ||
      typeof candidate.deviceCredential !== "string" ||
      !candidate.deviceCredential.trim() ||
      typeof candidate.grantedAt !== "number" ||
      !Number.isFinite(candidate.grantedAt) ||
      candidate.grantedAt < 0
    )
      return null;
    return {
      roomId: candidate.roomId,
      deviceId: candidate.deviceId,
      deviceCredential: candidate.deviceCredential,
      grantedAt: candidate.grantedAt,
    };
  } catch {
    return null;
  }
}
export function loadStoredPairingCredential(): StoredPairingCredential | null {
  const session = getStorage("sessionStorage");
  const fallback = read(session, STORAGE_KEY);
  if (fallback !== null) return parse(fallback);
  const persisted = read(getStorage("localStorage"), STORAGE_KEY);
  if (persisted !== null) return parse(persisted);
  for (const key of LEGACY_KEYS) {
    const raw = read(session, key);
    if (raw === null) continue;
    const credential = parse(raw);
    if (credential) saveStoredPairingCredential(credential);
    return credential;
  }
  return null;
}
export function saveStoredPairingCredential(credential: StoredPairingCredential): void {
  const raw = JSON.stringify({ roomId: credential.roomId, deviceId: credential.deviceId, deviceCredential: credential.deviceCredential, grantedAt: credential.grantedAt, });
  const session = getStorage("sessionStorage");
  try {
    const persistent = getStorage("localStorage");
    if (!persistent) throw new Error("persistent storage unavailable");
    persistent.setItem(STORAGE_KEY, raw);
    remove(session, [STORAGE_KEY, ...LEGACY_KEYS]);
    return;
  } catch {
  }
  try {
    session?.setItem(STORAGE_KEY, raw);
    if (session) remove(session, LEGACY_KEYS);
  } catch {
  }
}
export function clearStoredPairingCredential(roomId?: string, deviceCredential?: string): void {
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    const storage = getStorage(kind);
    for (const key of [STORAGE_KEY, ...LEGACY_KEYS]) {
      if (roomId !== undefined || deviceCredential !== undefined) {
        const raw = read(storage, key);
        const current = raw === null ? null : parse(raw);
        if (roomId !== undefined && current?.roomId !== roomId) continue;
        if (deviceCredential !== undefined && current?.deviceCredential !== deviceCredential)
          continue;
      }
      remove(storage, [key]);
    }
  }
}
