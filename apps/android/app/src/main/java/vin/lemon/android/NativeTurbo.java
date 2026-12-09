package vin.lemon.android;

/**
 * JNI bridge to embedded Rust `liblcode_turbo.so`:
 * 1) Real Android Bionic POSIX `/dev/ptmx` interactive PTY terminal (`bash` / `sh` inside `xterm.js`)
 * 2) In-memory Trigram + SIMD `<1.5ms` workspace search & grep
 * 3) Happy-Eyeballs `<5ms` multi-path QR URL racer (LAN direct + USB `adb reverse` + Cloud Relay)
 */
public final class NativeTurbo {
    private static volatile boolean loaded;

    static {
        try {
            System.loadLibrary("lcode_turbo");
            loaded = true;
        } catch (UnsatisfiedLinkError ignored) {
            loaded = false;
        }
    }

    private NativeTurbo() {}

    public static native int startEngine(String runtimeRoot, int gatewayPort, int upstreamPort);

    public static native int getGatewayPort();

    public static native String raceQrUrl(String rawUrl);

    public static int startEngineSafe(String runtimeRoot, int gatewayPort, int upstreamPort) {
        if (!loaded) return 0;
        try {
            return startEngine(runtimeRoot, gatewayPort, upstreamPort);
        } catch (Throwable ignored) {
            return 0;
        }
    }

    public static String raceQrUrlSafe(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty() || !loaded) return rawUrl;
        try {
            String best = raceQrUrl(rawUrl);
            return (best != null && !best.trim().isEmpty()) ? best.trim() : rawUrl;
        } catch (Throwable ignored) {
            return rawUrl;
        }
    }
}
