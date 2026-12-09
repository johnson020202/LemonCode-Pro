import { ensureDeviceMid as ensureSharedDeviceMid } from "@lcode/services/node";
interface EnsureRemoteServerDeviceMidOptions { ensureDeviceMid?: () => Promise<string>; log: (...args: unknown[]) => void; }
export async function ensureRemoteServerDeviceMid(options: EnsureRemoteServerDeviceMidOptions): Promise<string | undefined> {
    const ensureDeviceMid = options.ensureDeviceMid ?? ensureSharedDeviceMid;
    try {
        return await ensureDeviceMid();
    }
    catch (error) {
        options.log("deviceMid \u521D\u59CB\u5316\u5931\u8D25\uFF0CLCode endpoint \u8BF7\u6C42\u5C06\u4E0D\u5E26 X-Device-Mid:", error instanceof Error ? error.message : String(error));
        return undefined;
    }
}
