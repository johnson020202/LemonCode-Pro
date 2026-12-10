import Cocoa
import WebKit

private final class StartupProbeDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        // 启动探测只访问本地网关，不跟随重定向。
        completionHandler(nil)
    }
}

class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProcess: Process?
    var turboProcess: Process?
    let gatewayPort: Int = 31230
    let upstreamPort: Int = 31231
    lazy var startupSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForResource = 1
        return URLSession(configuration: configuration, delegate: StartupProbeDelegate(), delegateQueue: nil)
    }()

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMenuBar()
        setupWindow()
        do {
            try startEngines()
            waitAndLoadUI(until: ProcessInfo.processInfo.systemUptime + 15)
        } catch {
            showStartupError(error.localizedDescription)
        }
    }

    func resolveNodeBinary() -> String? {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let candidates = [
            "\(home)/.local/bin/node",
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "\(home)/.nvm/current/bin/node",
            "\(home)/.volta/bin/node"
        ]
        for c in candidates {
            if FileManager.default.isExecutableFile(atPath: c) {
                return c
            }
        }
        let whichProc = Process()
        whichProc.executableURL = URL(fileURLWithPath: "/usr/bin/which")
        whichProc.arguments = ["node"]
        let pipe = Pipe()
        whichProc.standardOutput = pipe
        do {
            try whichProc.run()
        } catch {
            return nil
        }
        whichProc.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return out.isEmpty ? nil : out
    }

    func startupError(_ message: String) -> NSError {
        NSError(domain: "LemonCode.Startup", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }

    func startEngines() throws {
        let execURL = Bundle.main.executableURL!
        let macosDir = execURL.deletingLastPathComponent()
        let resourcesDir = Bundle.main.resourceURL ?? macosDir.deletingLastPathComponent().appendingPathComponent("Resources")
        let runtimeDir = resourcesDir.appendingPathComponent("runtime")
        let turboBin = macosDir.appendingPathComponent("lemoncode-turbo")

        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let proDataDir = "\(home)/.lemoncode-pro"
        let defaultWorkspaceDir = "\(proDataDir)/.lcode/workspace/default"
        try FileManager.default.createDirectory(atPath: defaultWorkspaceDir, withIntermediateDirectories: true)
        env["PATH"] = "\(home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:" + (env["PATH"] ?? "")
        env["LCODE_DATA_BASE_DIR"] = proDataDir
        env["LCODE_DESKTOP_HOME_DIR"] = proDataDir
        env["LCODE_SERVER_WORKSPACE"] = defaultWorkspaceDir
        env["LCODE_PERSONAL_PROVIDER_CONFIG_FILE"] = "\(proDataDir)/.lcode/v2/provider_config.json"
        env["LCODE_UPSTREAM_PROVIDER_CONFIG_FILE"] = "\(proDataDir)/.lcode/v2/provider_config.upstream.json"
        env["LCODE_TURBO_PORT"] = "\(gatewayPort)"
        env["LCODE_SERVER_PORT"] = "\(upstreamPort)"
        env["LCODE_ANDROID_RUNTIME_ROOT"] = runtimeDir.path
        env["LCODE_WEB_STATIC_ROOT"] = runtimeDir.appendingPathComponent("www").path
        env["LCODE_SERVICE_AUTHORITY_MODE"] = "desktop-local"
        let cuaInstallRoot = "\(proDataDir)/computer-use"
        env["LCODE_CUA_HELPER_INSTALL_ROOT"] = cuaInstallRoot
        let cuaHelperCandidates = [
            "\(cuaInstallRoot)/LCode Computer Use.app",
            resourcesDir.appendingPathComponent("cua-helper/LCode Computer Use.app").path,
            "/Applications/LCode.app/Contents/Resources/cua-helper/LCode Computer Use.app",
            "\(home)/.lcode/computer-use/LCode Computer Use.app"
        ]
        for candidate in cuaHelperCandidates {
            if FileManager.default.fileExists(atPath: candidate) {
                env["LCODE_CUA_BUNDLED_HELPER_APP_PATH"] = candidate
                break
            }
        }

        guard let nodeBin = resolveNodeBinary() else {
            throw startupError("找不到 Node.js，请安装后重试。")
        }
        let entryMjs = runtimeDir.appendingPathComponent("entry-http.mjs")
        guard FileManager.default.isReadableFile(atPath: entryMjs.path),
              FileManager.default.isExecutableFile(atPath: turboBin.path) else {
            throw startupError("安装包缺少运行时或 Turbo 引擎，请重新安装 LemonCode。")
        }

        let sProc = Process()
        sProc.executableURL = URL(fileURLWithPath: nodeBin)
        sProc.arguments = [entryMjs.path]
        sProc.currentDirectoryURL = URL(fileURLWithPath: defaultWorkspaceDir)
        sProc.environment = env
        try sProc.run()
        self.serverProcess = sProc

        let tProc = Process()
        tProc.executableURL = turboBin
        tProc.arguments = ["daemon", "--port", "\(gatewayPort)", "--upstream-port", "\(upstreamPort)"]
        tProc.environment = env
        try tProc.run()
        self.turboProcess = tProc
    }

    func setupWindow() {
        let cfg = WKWebViewConfiguration()
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")
        cfg.userContentController.add(self, name: "lemonDesktop")
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "lemonPicker")

        let bridgeJs = """
        window.__LCODE_TURBO_DESKTOP__ = true;
        document.documentElement && document.documentElement.classList.add('platform-mac-desktop');
        window.__lemonPickDirectory = () => window.webkit.messageHandlers.lemonPicker.postMessage('directory');
        window.__lemonPickFile = () => window.webkit.messageHandlers.lemonPicker.postMessage('file');
        window.__lemonOpenCuaSettings = (kind) => {
          window.webkit.messageHandlers.lemonDesktop.postMessage({ action: 'openCuaSettings', kind: kind || 'accessibility' });
        };
        """
        cfg.userContentController.addUserScript(WKUserScript(source: bridgeJs, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let frame = NSRect(x: 0, y: 0, width: 1440, height: 920)
        window = NSWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "LemonCode"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(calibratedRed: 0.075, green: 0.082, blue: 0.098, alpha: 1.0)
        window.center()

        webView = WKWebView(frame: frame, configuration: cfg)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func waitAndLoadUI(until deadline: TimeInterval) {
        let remaining = deadline - ProcessInfo.processInfo.systemUptime
        guard remaining > 0 else {
            startupSession.finishTasksAndInvalidate()
            showStartupError("未能打开本地首页，请确认运行时已正确安装且端口未被占用。")
            return
        }
        let uiURL = URL(string: "http://127.0.0.1:\(gatewayPort)/?desktop=1")!
        // 上游就绪不代表 Turbo 能转发首页；探测实际页面，避免加载空白窗口。
        let probe = URLRequest(url: uiURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: min(1, remaining))
        startupSession.dataTask(with: probe) { _, response, error in
            DispatchQueue.main.async {
                if ProcessInfo.processInfo.systemUptime < deadline,
                   error == nil, (response as? HTTPURLResponse)?.statusCode == 200,
                   response?.url == uiURL {
                    self.startupSession.finishTasksAndInvalidate()
                    self.webView.load(URLRequest(url: uiURL))
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        self.waitAndLoadUI(until: deadline)
                    }
                }
            }
        }.resume()
    }

    func showStartupError(_ message: String) {
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "LemonCode 启动失败"
        alert.informativeText = message
        alert.addButton(withTitle: "退出")
        alert.beginSheetModal(for: window) { _ in NSApp.terminate(nil) }
    }

    func setupMenuBar() {
        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 LemonCode", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "退出 LemonCode", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        NSApp.mainMenu = mainMenu
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let dict = message.body as? [String: Any], let action = dict["action"] as? String else { return }
        if action == "openCuaSettings" {
            let kind = (dict["kind"] as? String) ?? "accessibility"
            let home = FileManager.default.homeDirectoryForCurrentUser.path
            let persistentHelper = "\(home)/.lemoncode-pro/computer-use/LCode Computer Use.app"
            if FileManager.default.fileExists(atPath: persistentHelper) {
                let reqProc = Process()
                reqProc.executableURL = URL(fileURLWithPath: "/usr/bin/open")
                let reqSock = "/tmp/lcode-perm-\(UUID().uuidString.prefix(8)).sock"
                reqProc.arguments = ["-n", persistentHelper, "--args", "--socket", reqSock, "--permission-request", kind]
                try? reqProc.run()
            }
            let urlStr = kind == "screen_recording"
                ? "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
                : "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            if let url = URL(string: urlStr) {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let kind = message.body as? String, kind == "directory" || kind == "file",
              window.attachedSheet == nil else {
            replyHandler(NSNull(), nil)
            return
        }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = kind == "directory"
        panel.canChooseFiles = kind == "file"
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window) { response in
            // 使用 WebKit 为本次请求提供的回复，保留路径字符，不拼接 JavaScript。
            if response == .OK, let path = panel.url?.path {
                replyHandler(path, nil)
            } else {
                replyHandler(NSNull(), nil)
            }
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { resp in
            completionHandler(resp == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let turboProcess, turboProcess.isRunning { turboProcess.terminate() }
        if let serverProcess, serverProcess.isRunning { serverProcess.terminate() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
