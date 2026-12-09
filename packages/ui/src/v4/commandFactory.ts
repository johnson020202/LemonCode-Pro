import { COMMANDS_REQUIRING_BASE_REVISION, ROW_TARGETING_COMMANDS, type CommandEnvelope, type CommandPayloadMap, type CommandType } from "@lcode/shared/lcode-protocol-v4";
import { uuidv7 } from "@lcode/shared";
export { uuidv7 } from "@lcode/shared";
const CLIENT_ID_STORAGE_KEY = "lcode-v4-client-id:v1";
let cachedClientId: string | null = null;
export function getV4ClientId(): string {
  if (cachedClientId) return cachedClientId;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
  } catch {
  }
  const clientId = stored ?? `client-${uuidv7()}`;
  if (!stored) {
    try {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, clientId);
    } catch {
    }
  }
  cachedClientId = clientId;
  return clientId;
}
interface CreateCommandEnvelopeInput<T extends CommandType> {
  type: T;
  payload: CommandPayloadMap[T];
  sessionId: string | null;
  baseRevision?: number;
  baseLogEpoch?: string;
}
export function createCommandEnvelope<T extends CommandType>(
  input: CreateCommandEnvelopeInput<T>,
): CommandEnvelope {
  if (COMMANDS_REQUIRING_BASE_REVISION.has(input.type) && input.baseRevision === undefined) {
    throw new Error(`command ${input.type} 是 CAS 命令，必须携带 baseRevision`);
  }
  if (ROW_TARGETING_COMMANDS.has(input.type) && !input.baseLogEpoch) {
    throw new Error(`command ${input.type} 是 row target 命令，必须携带 baseLogEpoch`);
  }
  return {
    commandId: uuidv7(),
    clientId: getV4ClientId(),
    sessionId: input.sessionId,
    ...(input.baseRevision !== undefined ? { baseRevision: input.baseRevision } : {}),
    ...(input.baseLogEpoch ? { baseLogEpoch: input.baseLogEpoch } : {}),
    type: input.type,
    payload: input.payload,
    issuedAt: Date.now(),
  };
}
