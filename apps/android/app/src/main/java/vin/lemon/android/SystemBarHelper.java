package vin.lemon.android;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;

/**
 * 原生系统栏（状态栏与导航栏）、边距 Insets 以及机身圆角适配助手。
 *
 * <p>将系统栏沉浸式、亮暗色模式跟随以及屏幕真实圆角裁剪等纯 UI 窗口逻辑
 * 从 {@link MainActivity} 中抽离，降低主 Activity 复杂度。
 */
final class SystemBarHelper {
    /** 浅色主题背景（#F8F8F8），与 Web 侧 .theme-zai-light 的 --color-background 严格一致。 */
    static final int UI_BACKGROUND_LIGHT = 0xFFF8F8F8;
    /** 深色主题背景（OLED 纯黑 #000000），消除顶部状态栏灰色带，与 .theme-zai-dark 一致。 */
    static final int UI_BACKGROUND_DARK = 0xFF000000;

    private final Activity activity;
    private Boolean appThemeIsLight;

    SystemBarHelper(Activity activity) {
        this.activity = activity;
    }

    boolean isLightTheme() {
        return Boolean.TRUE.equals(appThemeIsLight);
    }

    /** 配置全屏 Edge-to-Edge 边距监听与系统对比度防护。 */
    void configureInsets(View root) {
        if (root == null) return;
        Window window = activity.getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if (Build.VERSION.SDK_INT >= 29) {
            root.setForceDarkAllowed(false);
            window.getDecorView().setForceDarkAllowed(false);
        }
        root.setBackgroundColor(isLightTheme() ? UI_BACKGROUND_LIGHT : UI_BACKGROUND_DARK);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
        }

        // 关掉系统给透明系统栏自动加的对比度蒙层。开着时系统会在状态栏/导航栏
        // 与内容之间画一条半透明灰色带子，皮肤上就是“割裂”。
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        // 只裁根视图：Web 容器位于状态栏安全区之下，再裁一次会切掉内容而非屏幕角。
        applyRoundedCorners(root);
        applySystemBarAppearance();
        root.requestApplyInsets();
    }

    /**
     * 把原生外壳（状态栏区域底色 + 系统图标明暗）对齐到**页面主题**。
     *
     * <p>此前只看系统 uiMode：App 内选浅色而系统是深色时，状态栏区域仍是黑底，
     * 图标又是浅色，于是看起来「状态栏消失」。页面每次应用主题都会发 {@code theme}，
     * 原生据此切换；未收到页面主题前退回系统偏好。
     */
    void applyPageTheme(boolean light, View root, View panel) {
        appThemeIsLight = light;
        int background = light ? UI_BACKGROUND_LIGHT : UI_BACKGROUND_DARK;
        if (root != null) root.setBackgroundColor(background);
        if (panel != null) panel.setBackgroundColor(background);
        applySystemBarAppearance();
    }

    /** 系统栏图标明暗：优先页面主题；未收到上报时按应用默认（纯黑深色）。 */
    @SuppressWarnings("deprecation")
    void applySystemBarAppearance() {
        Boolean configured = appThemeIsLight;
        boolean light = configured != null ? configured : false;
        int background = light ? UI_BACKGROUND_LIGHT : UI_BACKGROUND_DARK;
        Window window = activity.getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if (Build.VERSION.SDK_INT >= 28) {
            window.setNavigationBarDividerColor(Color.TRANSPARENT);
        }
        // 同时写入 WindowInsetsController 与旧版 systemUiVisibility，确保小米 MIUI/HyperOS
        // 状态栏不会回退到半透明灰底或反色图标。
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int appearance = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(light ? appearance : 0, appearance);
            }
        }
        if (Build.VERSION.SDK_INT >= 27) {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility(light ? (flags | lightFlags) : (flags & ~lightFlags));
            window.setStatusBarColor(background);
            window.setNavigationBarColor(background);
        } else {
            window.setStatusBarColor(background);
            window.setNavigationBarColor(Color.BLACK);
        }
    }

    /**
     * 让界面边界跟随机身圆角。
     *
     * <p>按设备实际圆角半径把视图裁成圆角。半径读系统资源；取不到或为 0（真直屏/平板）就保持原样。
     */
    void applyRoundedCorners(View view) {
        final int radius = resolveDeviceCornerRadius();
        if (radius <= 0 || view == null) return;
        view.setClipToOutline(true);
        view.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View target, Outline outline) {
                outline.setRoundRect(0, 0, target.getWidth(), target.getHeight(), radius);
            }
        });
    }

    /** 读取设备真实圆角半径。Android 12 起可用公开 API。 */
    private int resolveDeviceCornerRadius() {
        if (Build.VERSION.SDK_INT < 31) return 0;
        try {
            WindowInsets insets = activity.getWindowManager().getCurrentWindowMetrics().getWindowInsets();
            android.view.RoundedCorner topLeft =
                    insets.getRoundedCorner(android.view.RoundedCorner.POSITION_TOP_LEFT);
            if (topLeft != null && topLeft.getRadius() > 0) return topLeft.getRadius();
            android.view.RoundedCorner topRight =
                    insets.getRoundedCorner(android.view.RoundedCorner.POSITION_TOP_RIGHT);
            if (topRight != null && topRight.getRadius() > 0) return topRight.getRadius();
        } catch (RuntimeException ignored) {
            // 部分 ROM 不实现该 API：不裁剪即可，不影响其它布局。
        }
        return 0;
    }
}
