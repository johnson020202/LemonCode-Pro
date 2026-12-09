export interface PairingDeepLinkRoute { roomId: string | null; capability: string | null; }
export const MOBILE_PAIRING_PATH_PREFIX = "/p/";
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const PAIRING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
export function parsePairingDeepLink(pathname: string, hash: string): PairingDeepLinkRoute | null {
  if (pathname !== "/p" && !pathname.startsWith(MOBILE_PAIRING_PATH_PREFIX)) {
    return null;
  }
  const rawRoomId = pathname.slice(MOBILE_PAIRING_PATH_PREFIX.length).replace(/\/+$/u, "");
  const roomId = ROOM_ID_PATTERN.test(rawRoomId) ? rawRoomId : null;
  const hashParams = new URLSearchParams(hash.replace(/^#/u, ""));
  const rawCapability = hashParams.get("c")?.trim() ?? "";
  const capability = PAIRING_TOKEN_PATTERN.test(rawCapability) ? rawCapability : null;
  return { roomId, capability };
}
