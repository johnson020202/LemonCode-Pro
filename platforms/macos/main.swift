import Cocoa
import WebKit

class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProcess: Process?
    var turboProcess: Process?
    let gatewayPort: Int = 31230
    let upstreamPort: Int = 31231

    func applicationDidFinishLaunching(_ notification: Notification) {
        startEngines()
        setupMenuBar()
        setupWindow()
        waitAndLoadUI()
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
        try? whichProc.run()
        whichProc.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return out.isEmpty ? nil : out
    }

    func startEngines() {
        let execURL = Bundle.main.executableURL!
        let macosDir = execURL.deletingLastPathComponent()
        let resourcesDir = Bundle.main.resourceURL ?? macosDir.deletingLastPathComponent().appendingPathComponent("Resources")
        let runtimeDir = resourcesDir.appendingPathComponent("runtime")
        let turboBin = macosDir.appendingPathComponent("lemoncode-turbo")

        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let proDataDir = "\(home)/.lemoncode-pro"
        let defaultWorkspaceDir = "\(proDataDir)/.lcode/workspace/default"
        try? FileManager.default.createDirectory(atPath: defaultWorkspaceDir, withIntermediateDirectories: true)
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

        if let nodeBin = resolveNodeBinary() {
            let entryMjs = runtimeDir.appendingPathComponent("entry-http.mjs")
            if FileManager.default.fileExists(atPath: entryMjs.path) {
                let sProc = Process()
                sProc.executableURL = URL(fileURLWithPath: nodeBin)
                sProc.arguments = [entryMjs.path]
                sProc.currentDirectoryURL = URL(fileURLWithPath: defaultWorkspaceDir)
                sProc.environment = env
                try? sProc.run()
                self.serverProcess = sProc
            }
        }

        if FileManager.default.isExecutableFile(atPath: turboBin.path) {
            let tProc = Process()
            tProc.executableURL = turboBin
            tProc.arguments = ["daemon", "--port", "\(gatewayPort)", "--upstream-port", "\(upstreamPort)"]
            tProc.environment = env
            try? tProc.run()
            self.turboProcess = tProc
        }
    }

    func setupWindow() {
        let cfg = WKWebViewConfiguration()
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")
        cfg.userContentController.add(self, name: "lemonDesktop")

        let bridgeJs = """
        window.__LCODE_TURBO_DESKTOP__ = true;
        document.documentElement && document.documentElement.classList.add('platform-mac-desktop');
        window.__lemonPickDirectory = () => new Promise((resolve) => {
          window.__lemonDirResolve = resolve;
          window.webkit.messageHandlers.lemonDesktop.postMessage({ action: 'pickDirectory' });
        });
        window.__lemonPickFile = () => new Promise((resolve) => {
          window.__lemonFileResolve = resolve;
          window.webkit.messageHandlers.lemonDesktop.postMessage({ action: 'pickFile' });
        });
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

    func waitAndLoadUI() {
        let upstreamInfo = URL(string: "http://127.0.0.1:\(upstreamPort)/api/server-info")!
        let uiURL = URL(string: "http://127.0.0.1:\(gatewayPort)/?desktop=1")!
        DispatchQueue.global(qos: .userInitiated).async {
            for _ in 0..<120 {
                if let data = try? Data(contentsOf: upstreamInfo), !data.isEmpty {
                    break
                }
                Thread.sleep(forTimeInterval: 0.03)
            }
            DispatchQueue.main.async {
                self.webView.load(URLRequest(url: uiURL))
            }
        }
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
        if action == "pickDirectory" {
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.allowsMultipleSelection = false
            panel.beginSheetModal(for: window) { resp in
                let path = resp == .OK ? (panel.url?.path ?? "") : ""
                let escaped = path.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
                let js = path.isEmpty ? "window.__lemonDirResolve && window.__lemonDirResolve(null)" : "window.__lemonDirResolve && window.__lemonDirResolve('\(escaped)')"
                self.webView.evaluateJavaScript(js, completionHandler: nil)
            }
        } else if action == "pickFile" {
            let panel = NSOpenPanel()
            panel.canChooseDirectories = false
            panel.canChooseFiles = true
            panel.allowsMultipleSelection = false
            panel.beginSheetModal(for: window) { resp in
                let path = resp == .OK ? (panel.url?.path ?? "") : ""
                let escaped = path.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
                let js = path.isEmpty ? "window.__lemonFileResolve && window.__lemonFileResolve(null)" : "window.__lemonFileResolve && window.__lemonFileResolve('\(escaped)')"
                self.webView.evaluateJavaScript(js, completionHandler: nil)
            }
        } else if action == "openCuaSettings" {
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
        turboProcess?.terminate()
        serverProcess?.terminate()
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
