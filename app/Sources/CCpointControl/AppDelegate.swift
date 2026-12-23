import AppKit
import ControlCore
import ServiceManagement

private let pinnedKey = "isPinned"

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let model: Model
    private var panel: ControlPanel?
    private var statusItem: NSStatusItem?
    private var hotKey: HotKey?

    override init() {
        UserDefaults.standard.register(defaults: [pinnedKey: true])
        let home = Files.home(environment: ProcessInfo.processInfo.environment)
        model = Model(files: Files(home: home), isPinned: UserDefaults.standard.bool(forKey: pinnedKey))
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let panel = ControlPanel(model: model)
        self.panel = panel
        addStatusItem()
        model.onPin = { [weak panel] isPinned in
            UserDefaults.standard.set(isPinned, forKey: pinnedKey)
            panel?.pin(isPinned)
        }
        model.onBadge = { [weak self] in self?.showBadge($0) }
        hotKey = HotKey { [weak panel] in panel?.toggle() }
        if hotKey == nil {
            model.hotKeyIsTaken(HotKey.name)
        }
        model.start()
        panel.orderFrontRegardless()
    }

    /// Opened again from Finder or Spotlight while it already runs.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        panel?.orderFrontRegardless()

        return false
    }

    private func addStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: "checklist", accessibilityDescription: "CCpoint 总控")
        item.button?.imagePosition = .imageLeading
        item.button?.target = self
        item.button?.action = #selector(clickStatusItem)
        item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
        statusItem = item
    }

    private func showBadge(_ count: Int) {
        let title = count == 0 ? "" : "\(count)"
        guard let button = statusItem?.button, button.title != title else { return }
        button.title = title
        button.toolTip = count == 0 ? "没有会话在等你" : "\(count) 个会话在等你"
    }

    @objc private func clickStatusItem() {
        let event = NSApp.currentEvent
        if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
            showMenu()
        } else {
            panel?.toggle()
        }
    }

    private func showMenu() {
        let menu = NSMenu()
        let login = NSMenuItem(title: "开机启动", action: #selector(toggleLogin), keyEquivalent: "")
        login.state = SMAppService.mainApp.status == .enabled ? .on : .off
        let quit = NSMenuItem(title: "退出总控", action: #selector(quit), keyEquivalent: "")
        for item in [login, .separator(), quit] {
            item.target = self
            menu.addItem(item)
        }
        guard let button = statusItem?.button else { return }
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: button.bounds.maxY + 4), in: button)
    }

    @objc private func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled {
                try SMAppService.mainApp.unregister()
            } else {
                try SMAppService.mainApp.register()
            }
        } catch {
            model.say("没能更改开机启动：\(error.localizedDescription)")
            panel?.orderFrontRegardless()
        }
    }

    @objc private func quit() {
        NSApp.terminate(nil)
    }
}
