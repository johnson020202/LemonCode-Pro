import { VSBuffer } from "./buffer.js";
import { Emitter, DisposableStore } from "./foundation.js";
import { ChunkStream, HEADER_SIZE, ProtocolMessage, ProtocolMessageType, writeProtocolMessage, type ConnectionFlowControl, type IMessagePassingProtocol, type ISocket } from "./protocol.js";
export interface PersistentProtocolOptions {
    saturationHighWaterMarkBytes?: number;
    saturationLowWaterMarkBytes?: number;
    replayBufferMaxBytes?: number;
    replayBufferGraceMs?: number;
}
interface UnackEntry { msg: ProtocolMessage; queuedAt: number; }
export class PersistentProtocol implements IMessagePassingProtocol, ConnectionFlowControl {
    private readonly _onMessage = new Emitter<VSBuffer>();
    readonly onMessage = this._onMessage.event;
    private readonly _onClose = new Emitter<void>();
    readonly onClose = this._onClose.event;
    private readonly _onSocketClose = new Emitter<void>();
    readonly onSocketClose = this._onSocketClose.event;
    private readonly _onSaturated = new Emitter<void>();
    readonly onSaturated = this._onSaturated.event;
    private readonly _onDrained = new Emitter<void>();
    readonly onDrained = this._onDrained.event;
    private socket: ISocket;
    private chunkStream = new ChunkStream();
    private disposables = new DisposableStore();
    private outgoingMsgId = 0;
    private outgoingUnackMsg: UnackEntry[] = [];
    private incomingAckId = 0;
    private unackBytes = 0;
    private saturated = false;
    private overflowed = false;
    private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
    private readonly KEEP_ALIVE_INTERVAL = 5000;
    private ackCheckTimer: ReturnType<typeof setInterval> | null = null;
    private readonly ACK_TIMEOUT = 20000;
    private lastAckTime = Date.now();
    private readonly saturationHighWaterMarkBytes: number;
    private readonly saturationLowWaterMarkBytes: number;
    private readonly replayBufferMaxBytes: number;
    private readonly replayBufferGraceMs: number;
    constructor(socket: ISocket, options: PersistentProtocolOptions = {}) {
        this.saturationHighWaterMarkBytes = options.saturationHighWaterMarkBytes ?? 1024 * 1024;
        this.saturationLowWaterMarkBytes =
            options.saturationLowWaterMarkBytes ?? Math.floor(this.saturationHighWaterMarkBytes / 4);
        this.replayBufferMaxBytes = options.replayBufferMaxBytes ?? 8 * 1024 * 1024;
        this.replayBufferGraceMs = options.replayBufferGraceMs ?? 45000;
        this.socket = socket;
        this.bindSocket();
        this.startKeepAlive();
        this.startAckCheck();
    }
    get unacknowledgedBytes(): number {
        return this.unackBytes;
    }
    private bindSocket(): void {
        this.disposables.add(this.socket.onData((data) => {
            this.chunkStream.acceptChunk(data);
            this.readMessages();
        }));
        this.disposables.add(this.socket.onClose(() => {
            this._onSocketClose.fire();
        }));
    }
    send(buffer: VSBuffer): void {
        const msg = new ProtocolMessage(ProtocolMessageType.Regular, ++this.outgoingMsgId, this.incomingAckId, buffer);
        this.outgoingUnackMsg.push({ msg, queuedAt: Date.now() });
        this.unackBytes += buffer.byteLength;
        this.writeMessage(msg);
        if (this.unackBytes > this.replayBufferMaxBytes) {
            this.abandonSession();
            return;
        }
        if (!this.saturated && this.unackBytes > this.saturationHighWaterMarkBytes) {
            this.saturated = true;
            this._onSaturated.fire();
        }
    }
    replaceSocket(newSocket: ISocket): void {
        this.disposables.dispose();
        this.disposables = new DisposableStore();
        this.chunkStream = new ChunkStream();
        this.socket = newSocket;
        this.bindSocket();
        for (const entry of this.outgoingUnackMsg) {
            this.writeMessage(entry.msg);
        }
    }
    private writeMessage(msg: ProtocolMessage): void {
        this.socket.write(writeProtocolMessage(msg));
    }
    private readMessages(): void {
        while (true) {
            if (this.chunkStream.byteLength < HEADER_SIZE) {
                break;
            }
            const header = this.chunkStream.peek(HEADER_SIZE);
            if (!header) {
                break;
            }
            const type = header.readUInt8(0) as ProtocolMessageType;
            const id = header.readUInt32BE(1);
            const ack = header.readUInt32BE(5);
            const length = header.readUInt32BE(9);
            const totalFrameLength = HEADER_SIZE + length;
            if (this.chunkStream.byteLength < totalFrameLength) {
                break;
            }
            this.chunkStream.skip(HEADER_SIZE);
            let body = VSBuffer.alloc(0);
            if (length > 0) {
                const readBody = this.chunkStream.read(length);
                if (!readBody) {
                    throw new Error("PersistentProtocol \u8BFB\u53D6\u5230\u5B8C\u6574\u5E27\u957F\u5EA6\u540E body \u4E0D\u5E94\u4E3A\u7A7A");
                }
                body = readBody;
            }
            this.processAck(ack);
            switch (type) {
                case ProtocolMessageType.Regular:
                    this.incomingAckId = id;
                    this._onMessage.fire(body);
                    break;
                case ProtocolMessageType.Ack:
                    break;
                case ProtocolMessageType.KeepAlive:
                    break;
                case ProtocolMessageType.Disconnect:
                    this._onClose.fire();
                    break;
            }
            this.lastAckTime = Date.now();
        }
    }
    private processAck(ack: number): void {
        while (this.outgoingUnackMsg.length > 0 && this.outgoingUnackMsg[0].msg.id <= ack) {
            const entry = this.outgoingUnackMsg.shift()!;
            this.unackBytes -= entry.msg.data.byteLength;
        }
        if (this.saturated && this.unackBytes <= this.saturationLowWaterMarkBytes) {
            this.saturated = false;
            this._onDrained.fire();
        }
    }
    private abandonSession(): void {
        if (this.overflowed) {
            return;
        }
        this.overflowed = true;
        this.writeMessage(new ProtocolMessage(ProtocolMessageType.Disconnect, 0, this.incomingAckId, VSBuffer.alloc(0)));
        this._onClose.fire();
    }
    private startKeepAlive(): void {
        this.keepAliveTimer = setInterval(() => {
            this.writeMessage(new ProtocolMessage(ProtocolMessageType.KeepAlive, 0, this.incomingAckId, VSBuffer.alloc(0)));
        }, this.KEEP_ALIVE_INTERVAL);
    }
    private startAckCheck(): void {
        this.ackCheckTimer = setInterval(() => {
            if (this.outgoingUnackMsg.length > 0 && Date.now() - this.lastAckTime > this.ACK_TIMEOUT) {
                this._onSocketClose.fire();
            }
            const oldest = this.outgoingUnackMsg[0];
            if (oldest && Date.now() - oldest.queuedAt > this.replayBufferGraceMs) {
                this.abandonSession();
            }
        }, this.ACK_TIMEOUT);
    }
    async drain(): Promise<void> {
        return this.socket.drain();
    }
    dispose(): void {
        if (this.keepAliveTimer) {
            clearInterval(this.keepAliveTimer);
        }
        if (this.ackCheckTimer) {
            clearInterval(this.ackCheckTimer);
        }
        this.disposables.dispose();
        this._onMessage.dispose();
        this._onClose.dispose();
        this._onSocketClose.dispose();
        this._onSaturated.dispose();
        this._onDrained.dispose();
        this.socket.dispose();
    }
}
