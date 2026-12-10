import { ConversationProjectionStore } from "@/v4/conversationProjectionStore.js";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import type { SessionOpenKind } from "@/lib/sessionOpenArmsTelemetry.js";
import { conversationTopic, type ConversationTransport } from "@/v4/transport.js";
import { logger } from "@/logger.js";
import { LiveOutputRateRegistry, observeLiveOutputRateStore } from "@/v4/composer/liveOutputRateRegistry.js";
import type { CommandsQueryParams, CommandsQueryResult, ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
export interface SessionLease {
    readonly sessionId: string;
    readonly store: ConversationProjectionStore;
    readonly openKind: SessionOpenKind;
    readonly startedAt: number;
    release(): void;
}
interface SessionDataLayerOptions { transport: ConversationTransport; keepWarmMs?: number; }
/**
 * 会话切走后保持内存订阅 30 分钟：切换对话框时立即可见（含期间增量），
 * 不再每次切回都冷启动 subscribe → 白屏、内容滞后。
 */
const SESSION_DATA_LAYER_KEEP_WARM_MS = 30 * 60 * 1000;
const E2E_SESSION_DATA_LAYER_KEEP_WARM_MS = 1000;
/** 同时保持暖订阅的会话上限；超出时淘汰最久未使用的（仍在显示或正在运行的绝不淘汰）。 */
const MAX_WARM_SESSIONS = 24;
/** 快照缓存上限：即使暖订阅被淘汰，切回时也能先画出上次内容再增量续传。 */
const SNAPSHOT_CACHE_LIMIT = 96;
function resolveSessionDataLayerKeepWarmMs(e2eStoreBridgeEnabled = shouldExposeE2EStoreBridge()): number {
    return e2eStoreBridgeEnabled
        ? E2E_SESSION_DATA_LAYER_KEEP_WARM_MS
        : SESSION_DATA_LAYER_KEEP_WARM_MS;
}
interface SessionEntry {
    store: ConversationProjectionStore;
    refCount: number;
    keepWarmTimer: ReturnType<typeof setTimeout> | null;
    keepWarmAt: number;
    stopRateObservation: () => void;
    stopSnapshotCache: () => void;
}
function monotonicNow(): number {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
}
export class SessionDataLayer {
    readonly liveOutputRates = new LiveOutputRateRegistry();
    private readonly transport: ConversationTransport;
    private readonly keepWarmMs: number;
    private readonly entries = new Map<string, SessionEntry>();
    private readonly snapshotCache = new Map<string, ConversationSnapshot>();
    private readonly offFrame: () => void;
    private disposed = false;
    constructor(options: SessionDataLayerOptions) {
        this.transport = options.transport;
        this.keepWarmMs = options.keepWarmMs ?? resolveSessionDataLayerKeepWarmMs();
        this.offFrame = this.transport.onFrame((frame, context) => {
            this.entries.get(frame.topic)?.store.handleFrame(frame, context);
        });
    }
    /** 同步窥视已暖订阅的 store：切换会话的首帧（Render 0）即可零白屏直出实时流。 */
    peekStore(sessionId: string): ConversationProjectionStore | null {
        if (this.disposed) return null;
        return this.entries.get(conversationTopic(sessionId))?.store ?? null;
    }
    /** 同步窥视最近快照：即使尚未建暖订阅，切换会话首帧也能立即可见历史内容。 */
    peekSnapshot(sessionId: string): ConversationSnapshot | null {
        const topic = conversationTopic(sessionId);
        return this.entries.get(topic)?.store.getState().snapshot ?? this.snapshotCache.get(topic) ?? null;
    }
    /** 后台静默预热会话订阅（用于侧边栏悬停与运行中多任务）：点击切入瞬间 0ms 命中暖缓存。 */
    prewarm(sessionId: string): void {
        if (this.disposed || !sessionId) return;
        const topic = conversationTopic(sessionId);
        const existing = this.entries.get(topic);
        if (existing) {
            existing.keepWarmAt = Date.now();
            return;
        }
        const startedAt = monotonicNow();
        const store = new ConversationProjectionStore(topic, this.transport, this.snapshotCache.get(topic) ?? null);
        const stopRateObservation = observeLiveOutputRateStore(store, this.liveOutputRates, sessionId);
        const stopSnapshotCache = store.subscribe(() => {
            const snapshot = store.getState().snapshot;
            if (!snapshot) return;
            this.snapshotCache.delete(topic);
            this.snapshotCache.set(topic, snapshot);
            while (this.snapshotCache.size > SNAPSHOT_CACHE_LIMIT) {
                const oldest = this.snapshotCache.keys().next().value;
                if (oldest === undefined) break;
                this.snapshotCache.delete(oldest);
            }
        });
        const entry: SessionEntry = {
            store,
            refCount: 0,
            keepWarmTimer: null,
            keepWarmAt: Date.now(),
            stopRateObservation,
            stopSnapshotCache,
        };
        entry.keepWarmTimer = setTimeout(() => {
            this.tryExpireEntry(topic, entry);
        }, this.keepWarmMs);
        this.entries.set(topic, entry);
        this.enforceWarmLimit(topic);
        void store.connect({ rendererPrepareStartedAt: startedAt });
    }
    private isEntryRunning(entry: SessionEntry): boolean {
        return entry.store.getState().snapshot?.control.phase === "running";
    }
    private tryExpireEntry(topic: string, entry: SessionEntry): void {
        if (this.disposed) return;
        if (entry.refCount > 0) return;
        // 多任务并行运行时，仍在输出中的后台会话绝不驱逐，自动续期等待完成后再计时。
        if (this.isEntryRunning(entry)) {
            entry.keepWarmTimer = setTimeout(() => {
                this.tryExpireEntry(topic, entry);
            }, this.keepWarmMs);
            entry.keepWarmAt = Date.now();
            return;
        }
        this.evictEntry(topic, entry);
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
            const store = new ConversationProjectionStore(topic, this.transport, this.snapshotCache.get(topic) ?? null);
            const stopRateObservation = observeLiveOutputRateStore(store, this.liveOutputRates, sessionId);
            const stopSnapshotCache = store.subscribe(() => {
                const snapshot = store.getState().snapshot;
                if (!snapshot) return;
                this.snapshotCache.delete(topic);
                this.snapshotCache.set(topic, snapshot);
                while (this.snapshotCache.size > SNAPSHOT_CACHE_LIMIT) {
                    const oldest = this.snapshotCache.keys().next().value;
                    if (oldest === undefined) break;
                    this.snapshotCache.delete(oldest);
                }
            });
            entry = { store, refCount: 1, keepWarmTimer: null, keepWarmAt: 0, stopRateObservation, stopSnapshotCache };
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
            this.tryExpireEntry(topic, entry);
        }, this.keepWarmMs);
        entry.keepWarmAt = Date.now();
        this.enforceWarmLimit(topic);
        logger.lifecycle.info("v4 session data lease released", {
            event: "v4.session_data.release",
            keepWarmMs: this.keepWarmMs,
            module: "ui.v4.session_data_layer",
            refCount: 0,
            status: "keep_warm",
            topic,
        });
    }
    private evictEntry(topic: string, entry: SessionEntry): void {
        if (entry.keepWarmTimer !== null) {
            clearTimeout(entry.keepWarmTimer);
            entry.keepWarmTimer = null;
        }
        if (this.entries.get(topic) === entry) {
            this.entries.delete(topic);
        }
        entry.stopRateObservation();
        entry.stopSnapshotCache();
        logger.lifecycle.info("v4 session data keep-warm expired", {
            event: "v4.session_data.keep_warm_expired",
            module: "ui.v4.session_data_layer",
            refCount: entry.refCount,
            status: "completed",
            topic,
        });
        void entry.store.close();
    }
    /** 暖订阅上限：只淘汰 refCount=0 且非 running 的最久未使用者，正在显示或运行中的会话永远保留。 */
    private enforceWarmLimit(exceptTopic: string): void {
        const warm = [...this.entries.entries()]
            .filter(([topic, entry]) => topic !== exceptTopic && entry.refCount <= 0 && !this.isEntryRunning(entry))
            .sort(([, a], [, b]) => a.keepWarmAt - b.keepWarmAt);
        let excess = this.entries.size - MAX_WARM_SESSIONS;
        for (const [topic, entry] of warm) {
            if (excess <= 0) break;
            this.evictEntry(topic, entry);
            excess -= 1;
        }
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
            entry.stopSnapshotCache();
            void entry.store.close();
        }
        this.entries.clear();
        this.liveOutputRates.clear();
        logger.lifecycle.info("v4 session data layer dispose completed", { event: "v4.session_data.dispose.completed", module: "ui.v4.session_data_layer", status: "completed", });
    }
}
