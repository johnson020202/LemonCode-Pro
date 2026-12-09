import { ConversationProjectionStore } from "@/v4/conversationProjectionStore.js";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import type { SessionOpenKind } from "@/lib/sessionOpenArmsTelemetry.js";
import { conversationTopic, type ConversationTransport } from "@/v4/transport.js";
import { logger } from "@/logger.js";
import { LiveOutputRateRegistry, observeLiveOutputRateStore } from "@/v4/composer/liveOutputRateRegistry.js";
import type { CommandsQueryParams, CommandsQueryResult } from "@lcode/shared/lcode-protocol-v4";
export interface SessionLease {
    readonly sessionId: string;
    readonly store: ConversationProjectionStore;
    readonly openKind: SessionOpenKind;
    readonly startedAt: number;
    release(): void;
}
interface SessionDataLayerOptions { transport: ConversationTransport; keepWarmMs?: number; }
const SESSION_DATA_LAYER_KEEP_WARM_MS = 30000;
const E2E_SESSION_DATA_LAYER_KEEP_WARM_MS = 1000;
function resolveSessionDataLayerKeepWarmMs(e2eStoreBridgeEnabled = shouldExposeE2EStoreBridge()): number {
    return e2eStoreBridgeEnabled
        ? E2E_SESSION_DATA_LAYER_KEEP_WARM_MS
        : SESSION_DATA_LAYER_KEEP_WARM_MS;
}
interface SessionEntry {
    store: ConversationProjectionStore;
    refCount: number;
    keepWarmTimer: ReturnType<typeof setTimeout> | null;
    stopRateObservation: () => void;
}
function monotonicNow(): number {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
}
export class SessionDataLayer {
    readonly liveOutputRates = new LiveOutputRateRegistry();
    private readonly transport: ConversationTransport;
    private readonly keepWarmMs: number;
    private readonly entries = new Map<string, SessionEntry>();
    private readonly offFrame: () => void;
    private disposed = false;
    constructor(options: SessionDataLayerOptions) {
        this.transport = options.transport;
        this.keepWarmMs = options.keepWarmMs ?? resolveSessionDataLayerKeepWarmMs();
        this.offFrame = this.transport.onFrame((frame, context) => {
            this.entries.get(frame.topic)?.store.handleFrame(frame, context);
        });
    }
    acquire(sessionId: string): SessionLease {
        if (this.disposed) {
            throw new Error("SessionDataLayer \u5DF2\u91CA\u653E\uFF0C\u4E0D\u80FD\u518D acquire");
        }
        const topic = conversationTopic(sessionId);
        const startedAt = monotonicNow();
        let entry = this.entries.get(topic);
        let openKind: SessionOpenKind;
        if (entry) {
            openKind = entry.keepWarmTimer !== null ? "keep_warm" : "warm";
            entry.refCount++;
            if (entry.keepWarmTimer !== null) {
                clearTimeout(entry.keepWarmTimer);
                entry.keepWarmTimer = null;
            }
        }
        else {
            const store = new ConversationProjectionStore(topic, this.transport);
            const stopRateObservation = observeLiveOutputRateStore(store, this.liveOutputRates, sessionId);
            entry = { store, refCount: 1, keepWarmTimer: null, stopRateObservation };
            this.entries.set(topic, entry);
            openKind = "cold";
            void store.connect({ rendererPrepareStartedAt: startedAt });
        }
        logger.lifecycle.info("v4 session data lease acquired", {
            event: "v4.session_data.acquire",
            keepWarm: entry.keepWarmTimer !== null,
            module: "ui.v4.session_data_layer",
            openKind,
            refCount: entry.refCount,
            sessionId,
            status: "completed",
            topic,
        });
        let released = false;
        return {
            sessionId,
            store: entry.store,
            openKind,
            startedAt,
            release: () => {
                if (released)
                    return;
                released = true;
                this.releaseEntry(topic);
            },
        };
    }
    get size(): number {
        return this.entries.size;
    }
    queryCommands(params: CommandsQueryParams): Promise<CommandsQueryResult> {
        return this.transport.queryCommands(params);
    }
    private releaseEntry(topic: string): void {
        const entry = this.entries.get(topic);
        if (!entry)
            return;
        entry.refCount--;
        if (entry.refCount > 0 || this.disposed) {
            logger.lifecycle.info("v4 session data lease released", {
                event: "v4.session_data.release",
                module: "ui.v4.session_data_layer",
                refCount: entry.refCount,
                status: "completed",
                topic,
            });
            return;
        }
        entry.keepWarmTimer = setTimeout(() => {
            this.entries.delete(topic);
            entry.stopRateObservation();
            logger.lifecycle.info("v4 session data keep-warm expired", {
                event: "v4.session_data.keep_warm_expired",
                module: "ui.v4.session_data_layer",
                refCount: 0,
                status: "completed",
                topic,
            });
            void entry.store.close();
        }, this.keepWarmMs);
        logger.lifecycle.info("v4 session data lease released", {
            event: "v4.session_data.release",
            keepWarmMs: this.keepWarmMs,
            module: "ui.v4.session_data_layer",
            refCount: 0,
            status: "keep_warm",
            topic,
        });
    }
    dispose(): void {
        if (this.disposed)
            return;
        logger.lifecycle.info("v4 session data layer dispose started", {
            entryCount: this.entries.size,
            event: "v4.session_data.dispose.started",
            module: "ui.v4.session_data_layer",
            status: "started",
        });
        this.disposed = true;
        this.offFrame();
        for (const entry of this.entries.values()) {
            if (entry.keepWarmTimer !== null) {
                clearTimeout(entry.keepWarmTimer);
            }
            entry.stopRateObservation();
            void entry.store.close();
        }
        this.entries.clear();
        this.liveOutputRates.clear();
        logger.lifecycle.info("v4 session data layer dispose completed", { event: "v4.session_data.dispose.completed", module: "ui.v4.session_data_layer", status: "completed", });
    }
}
