package vin.lemon.android;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Pattern;

/** 冷启动恢复记录：只保留可公开的页面形状，不保存 fragment、capability 或设备凭据。 */
public final class RestorablePage {
    private static final Pattern ROOM = Pattern.compile("[A-Za-z0-9_-]{8,64}");

    private RestorablePage() {}

    /** 返回持久化值；null 表示当前页面不应自动恢复。 */
    public static String capture(UrlPolicy.LocalOrigin origin, String value) {
        if (value == null) return null;
        if (origin != null && origin.allows(value)) return "local";
        if (UrlPolicy.localNavigation(origin, value) != UrlPolicy.Navigation.MIRROR) return null;
        try {
            URI uri = new URI(value);
            String path = uri.getRawPath();
            if (path == null || !path.startsWith("/p/")) return null;
            String room = path.substring(3).replaceAll("/+$", "");
            if (!ROOM.matcher(room).matches()) return null;
            String scheme = "http".equalsIgnoreCase(uri.getScheme()) ? "http" : "https";
            String safeQuery = sanitizeRoutingQuery(uri.getRawQuery());
            String base = new URI(scheme, null, uri.getHost(), uri.getPort(), "/p/" + room, null, null)
                    .toASCIIString();
            return safeQuery == null ? base : base + "?" + safeQuery;
        } catch (URISyntaxException exception) {
            return null;
        }
    }

    /** 仅保留无敏感信息的路由提示参数（ips / p / wan），支持跨 Wi-Fi 与 5G 冷启动漫游恢复。 */
    private static String sanitizeRoutingQuery(String rawQuery) {
        if (rawQuery == null || rawQuery.isEmpty()) return null;
        StringBuilder out = new StringBuilder();
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) continue;
            String key = pair.substring(0, eq);
            String val = pair.substring(eq + 1);
            if (("ips".equals(key) || "p".equals(key) || "wan".equals(key) || "relay".equals(key))
                    && !val.isEmpty() && val.length() <= 256
                    && val.matches("[A-Za-z0-9._,%:-]+")) {
                if (out.length() > 0) out.append('&');
                out.append(key).append('=').append(val);
            }
        }
        return out.length() == 0 ? null : out.toString();
    }

    /** local 绑定到实际本机端口；MIRROR 独立于本机运行时，可在启动时直接恢复。 */
    public static String restore(UrlPolicy.LocalOrigin origin, String record) {
        if (record == null) return null;
        if ("local".equals(record)) return origin == null ? null : origin.launchUrl();
        if (!record.startsWith("https://") && !record.startsWith("http://")) return null;
        return UrlPolicy.localNavigation(origin, record) == UrlPolicy.Navigation.MIRROR
                ? record : null;
    }
}
