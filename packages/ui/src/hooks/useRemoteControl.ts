import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IPlatformService } from "@lcode/shared";
import { logger } from "@/logger.js";
import { resolveRemoteControlBridge, type RemoteControlConfig, type RemoteControlConfigPatch, type RemoteControlDevice, type RemoteControlTestResult, type RemotePairingPhase, type RemotePairingStartRequest, type RemotePairingStartResult, type RemotePairingStateEvent } from "@/settings/remoteControlBridge.js";
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function useRemoteControl(platform: IPlatformService) {
  const bridge = useMemo(() => resolveRemoteControlBridge(platform), [platform]);
  const [config, setConfig] = useState<RemoteControlConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(bridge !== null);
  const [configSaving, setConfigSaving] = useState(false);
  const [pairing, setPairing] = useState<RemotePairingStateEvent | null>(null);
  const [pairingUrl, setPairingUrl] = useState<string | null>(null);
  const [startingPairing, setStartingPairing] = useState(false);
  const [stoppingPairing, setStoppingPairing] = useState(false);
  const [devices, setDevices] = useState<RemoteControlDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(bridge !== null);
  const [deviceActionPendingId, setDeviceActionPendingId] = useState<string | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const pairingEventSeqRef = useRef(0);
  const loadConfig = useCallback(async () => {
    if (!bridge) return;
    const seqAtRequest = pairingEventSeqRef.current;
    try {
      const snapshot = await bridge.getRemoteControlConfig();
      setConfig(snapshot);
      if (pairingEventSeqRef.current === seqAtRequest) {
        setPairing(snapshot.pairing);
        setPairingUrl(snapshot.pairingUrl);
      }
    } catch (error) {
      logger.warn("[remote-control] 读取远程控制配置失败", { error: describeError(error), });
    } finally {
      setConfigLoading(false);
    }
  }, [bridge]);
  const refreshDevices = useCallback(async () => {
    if (!bridge) return;
    try {
      const result = await bridge.listRemoteDevices();
      setDevices(result.devices);
    } catch (error) {
      logger.warn("[remote-control] 读取已授权设备列表失败", { error: describeError(error), });
    } finally {
      setDevicesLoading(false);
    }
  }, [bridge]);
  useEffect(() => {
    if (!bridge) return;
    let disposed = false;
    let previousState: RemotePairingPhase | null = null;
    const dispose = bridge.onRemotePairingState((event) => {
      if (disposed) return;
      pairingEventSeqRef.current += 1;
      if (!event.multiDevice && previousState === "pairing") {
        setPairingUrl(null);
      }
      previousState = event.state;
      setPairing(event);
      if (event.multiDevice) void loadConfig();
      if (
        event.state === "stopped" ||
        event.state === "error" ||
        (!event.multiDevice && event.state === "reconnecting")
      ) {
        setPairingUrl(null);
      }
      if (event.state === "bridged") {
        void refreshDevices();
      }
      if (event.multiDevice && event.expiresAt && event.expiresAt <= Date.now())
        setPairingUrl(null);
    });
    return () => {
      disposed = true;
      dispose();
    };
  }, [bridge, refreshDevices, loadConfig]);
  useEffect(() => {
    if (!pairing?.multiDevice || !pairing.expiresAt || !pairingUrl) return;
    const timer = setTimeout(
      () => setPairingUrl(null),
      Math.max(0, pairing.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pairing?.multiDevice, pairing?.expiresAt, pairingUrl]);
  useEffect(() => {
    if (!bridge) return;
    void loadConfig();
    void refreshDevices();
  }, [bridge, loadConfig, refreshDevices]);
  const saveConfig = useCallback(
    async (patch: RemoteControlConfigPatch): Promise<{ success: boolean; error?: string }> => {
      if (!bridge) return { success: false, error: "capability_missing" };
      setConfigSaving(true);
      try {
        const result = await bridge.setRemoteControlConfig(patch);
        await loadConfig();
        return result.success
          ? { success: true }
          : { success: false, error: result.error ?? "rejected" };
      } catch (error) {
        const message = describeError(error);
        logger.warn("[remote-control] 保存远程控制配置失败", { fields: Object.keys(patch), error: message, });
        return { success: false, error: message };
      } finally {
        setConfigSaving(false);
      }
    },
    [bridge, loadConfig],
  );
  const startPairing = useCallback(
    async (request?: RemotePairingStartRequest): Promise<RemotePairingStartResult | null> => {
      if (!bridge) return null;
      setStartingPairing(true);
      try {
        const result = await bridge.startRemotePairing(request);
        if (result.success) {
          await loadConfig();
        }
        return result;
      } catch (error) {
        return { success: false, error: describeError(error) };
      } finally {
        setStartingPairing(false);
      }
    },
    [bridge, loadConfig],
  );
  const stopPairing = useCallback(async (): Promise<void> => {
    if (!bridge) return;
    setStoppingPairing(true);
    try {
      await bridge.stopRemotePairing();
    } finally {
      setStoppingPairing(false);
    }
  }, [bridge]);
  const decidePairing = useCallback(
    async (requestId: string, accept: boolean): Promise<void> => {
      if (!bridge) return;
      await bridge.decideRemotePairing({ requestId, accept });
    },
    [bridge],
  );
  const revokeDevice = useCallback(
    async (deviceId: string): Promise<void> => {
      if (!bridge) return;
      setDeviceActionPendingId(deviceId);
      try {
        await bridge.revokeRemoteDevice(deviceId);
        await refreshDevices();
      } finally {
        setDeviceActionPendingId(null);
      }
    },
    [bridge, refreshDevices],
  );
  const testConnection = useCallback(async (): Promise<RemoteControlTestResult | null> => {
    if (!bridge?.testRemoteControlConnection) return null;
    setTestingConnection(true);
    try {
      return await bridge.testRemoteControlConnection();
    } catch (error) {
      return { success: false, error: describeError(error) };
    } finally {
      setTestingConnection(false);
    }
  }, [bridge]);
  return {
    bridge,
    config,
    configLoading,
    configSaving,
    pairing,
    pairingUrl,
    startingPairing,
    stoppingPairing,
    devices,
    devicesLoading,
    deviceActionPendingId,
    testingConnection,
    loadConfig,
    refreshDevices,
    saveConfig,
    startPairing,
    stopPairing,
    decidePairing,
    revokeDevice,
    testConnection,
  };
}
