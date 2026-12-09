import type { ILCodeAgentService } from "@lcode/services";
import { V4_WIRE_PROTOCOL_VERSION, helloMessageSchema, type HelloMessage } from "@lcode/shared/lcode-protocol-v4";
import { getV4ClientId } from "@/v4/commandFactory.js";
type AgentV4HandshakeService = Pick<ILCodeAgentService, "helloConversationV4" | "initializeConversationV4">;
let handshakes = new WeakMap<object, Promise<HelloMessage>>();
if (typeof window !== "undefined") {
    window.addEventListener("lcode:ws-reconnected", () => {
        handshakes = new WeakMap<object, Promise<HelloMessage>>();
    });
}
export function invalidateAgentV4ConnectionHandshake(service?: object | null): void {
    if (service) {
        handshakes.delete(service);
    }
    else {
        handshakes = new WeakMap<object, Promise<HelloMessage>>();
    }
}
export function isAgentV4HandshakeRequiredError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? "");
    return (message.includes("fault.connection.handshakeRequired") ||
        message.includes("fault.connection.helloRequired"));
}
export function ensureAgentV4ConnectionHandshake(service: AgentV4HandshakeService): Promise<HelloMessage> {
    const key = service as object;
    const existing = handshakes.get(key);
    if (existing)
        return existing;
    const handshake = (async () => {
        const hello = helloMessageSchema.parse(await service.helloConversationV4());
        await service.initializeConversationV4({
            kind: "clientHello",
            protocolVersion: V4_WIRE_PROTOCOL_VERSION,
            clientId: getV4ClientId(),
            clientKind: hello.clientMode === "desktop-continuous" ? "desktop" : "web",
            appVersion: "unknown",
            capabilities: { workspaceHookReviewUi: true },
        });
        return hello;
    })();
    handshakes.set(key, handshake);
    void handshake.catch(() => {
        if (handshakes.get(key) === handshake)
            handshakes.delete(key);
    });
    return handshake;
}
export async function withAgentV4HandshakeRetry<T>(service: AgentV4HandshakeService, operation: (hello: HelloMessage) => Promise<T>): Promise<T> {
    const hello = await ensureAgentV4ConnectionHandshake(service);
    try {
        return await operation(hello);
    }
    catch (error) {
        if (!isAgentV4HandshakeRequiredError(error)) {
            throw error;
        }
        invalidateAgentV4ConnectionHandshake(service as object);
        const refreshedHello = await ensureAgentV4ConnectionHandshake(service);
        return await operation(refreshedHello);
    }
}
