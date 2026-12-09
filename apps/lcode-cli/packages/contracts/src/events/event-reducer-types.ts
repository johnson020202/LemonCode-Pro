import type { SessionProjection } from "../interfaces/session.port.js";
import type { SessionEvent } from "./session.events.js";
export type EventProjectionHandlers = Record<string, (projection: SessionProjection, event: SessionEvent) => SessionProjection>;
