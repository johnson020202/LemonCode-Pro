import type { Logger } from "@lcode/contracts";
import { createMemorySampleWriteGate, memoryUsageToSampleFields, lcodeProtocolNotifications, type MemorySample, type LCodeProtocolNotification } from "@lcode/shared";
import { createLCodeProcessResourceSampler, type LCodeProcessResourceSampler } from "../process-resource-sampler.js";
import type { LCodeProtocolAgentServer } from "./server.js";
export function startProtocolResourceSampler(server: LCodeProtocolAgentServer, send: (message: LCodeProtocolNotification) => void, logger: Logger): LCodeProcessResourceSampler | undefined {
    try {
        const memoryDiagnosticsGate = createMemorySampleWriteGate();
        const sampler = createLCodeProcessResourceSampler({
            onSample: (sample, memoryUsage) => {
                send({ method: lcodeProtocolNotifications.processResourceSample, params: sample, });
                server.rebalanceResidentSessions();
                try {
                    server.pruneSessionEventStores();
                    server.pruneDetachedChildPublishers();
                }
                catch {
                }
                try {
                    const memorySample: MemorySample = {
                        role: "agent_node",
                        ...memoryUsageToSampleFields(memoryUsage),
                        counters: server.collectMemoryDiagnostics(),
                    };
                    const reason = memoryDiagnosticsGate.evaluate(memorySample, Date.now());
                    if (reason) {
                        const { role: _role, counters, ...memoryFields } = memorySample;
                        logger.info("Process memory sample", {
                            event: "lcode_protocol.process.memory_sample",
                            reason,
                            ...memoryFields,
                            counters,
                        });
                    }
                }
                catch {
                }
            },
        });
        sampler.start();
        return sampler;
    }
    catch {
        return undefined;
    }
}
