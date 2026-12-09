import { randomUUID } from "node:crypto";
import { Emitter, VSBuffer, SocketProtocol, ChannelServer, type ISocket } from "@lcode/rpc";
import { ILCodeAgentService, IRuntimeEnvironmentService, createLCodeAgentConnectionScope, type ServiceCollection } from "@lcode/services";
import { createPublicRuntimeEnvironmentService } from "@lcode/services/node";
export function wrapStdio(): ISocket {
  const onData = new Emitter<VSBuffer>();
  const onClose = new Emitter<void>();
  const onEnd = new Emitter<void>();
  process.stdin.on("data", (chunk: Buffer) => {
    onData.fire(VSBuffer.wrap(new Uint8Array(chunk)));
  });
  process.stdin.on("end", () => {
    onClose.fire();
    onEnd.fire();
  });
  process.stdin.on("error", () => {
    onClose.fire();
    onEnd.fire();
  });
  return {
    onData: onData.event,
    onClose: onClose.event,
    onEnd: onEnd.event,
    write(buffer: VSBuffer) {
      process.stdout.write(Buffer.from(buffer.buffer));
    },
    end() {
      process.stdout.end();
    },
    drain() {
      return new Promise<void>((resolve) => {
        if (process.stdout.writableNeedDrain) {
          process.stdout.once("drain", resolve);
        } else {
          resolve();
        }
      });
    },
    dispose() {
      process.stdin.destroy();
    },
  };
}
export function createStdioServer(services: ServiceCollection) {
  const socket = wrapStdio();
  const protocol = new SocketProtocol(socket);
  const channelServer = new ChannelServer(protocol, "stdio");
  const agentService = services.getOptional(ILCodeAgentService);
  const connectionScope = agentService
    ? createLCodeAgentConnectionScope(agentService, { connectionId: `server-stdio-${randomUUID()}`, clientMode: "desktop-continuous", role: "trusted-host-relay", })
    : undefined;
  const overrides = new Map<string, unknown>();
  if (connectionScope) overrides.set(ILCodeAgentService.channelName, connectionScope.service);
  const runtimeEnvironmentService = services.getOptional(IRuntimeEnvironmentService);
  if (runtimeEnvironmentService) {
    overrides.set(
      IRuntimeEnvironmentService.channelName,
      createPublicRuntimeEnvironmentService(runtimeEnvironmentService),
    );
  }
  services.exposeOnChannelServer(channelServer, overrides);
  let stopPromise: Promise<void> | undefined;
  const stop = (): Promise<void> => {
    if (stopPromise) {
      return stopPromise;
    }
    channelServer.dispose();
    stopPromise = (async () => {
      try {
        await connectionScope?.dispose();
      } finally {
        socket.dispose();
      }
    })();
    return stopPromise;
  };
  socket.onClose(() => {
    void stop();
  });
  return { stop };
}
