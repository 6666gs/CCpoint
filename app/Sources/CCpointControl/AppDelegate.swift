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
        model.onLanguage = { [weak self] in self?.name($0) }
        hotKey = HotKey { [weak panel] in panel?.toggle() }
        if hotKey == nil {
            model.hotKeyIsTaken()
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
        item.button?.imagePosition = .imageLeading
        item.button?.target = self
        item.button?.action = #selector(clickStatusItem)
        item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
        statusItem = item
        name(model.words)
    }

    private func name(_ words: Words) {
        panel?.title = words.appName
        statusItem?.button?.image = NSImage(systemSymbolName: "checklist", accessibilityDescription: words.appName)
    }

    private func showBadge(_ count: Int) {
        let title = count == 0 ? "" : "\(count)"
        let toolTip = model.words.waitingCount(count)
        guard let button = statusItem?.button, button.title != title || button.toolTip != toolTip else { return }
        button.title = title
        button.toolTip = toolTip
    }

    @objc private func clickStatusItem() {
        let event = NSApp.currentEvent
        if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
            showMenu()
        } else {
            panel?.toggle()
        }
    }

    func makeMenu() -> NSMenu {
        let menu = NSMenu()
        let login = NSMenuItem(title: model.words.openAtLogin, action: #selector(toggleLogin), keyEquivalent: "")
        login.state = SMAppService.mainApp.status == .enabled ? .on : .off
        let quit = NSMenuItem(title: model.words.quit, action: #selector(quit), keyEquivalent: "")
        let languages = Language.allCases.map { language in
            let item = NSMenuItem(title: language.name, action: #selector(chooseLanguage), keyEquivalent: "")
            item.state = language == model.language ? .on : .off
            item.representedObject = language
            return item
        }
        for item in [login, .separator()] + languages + [.separator(), quit] {
            item.target = self
            menu.addItem(item)
        }

        return menu
    }

    private func showMenu() {
        guard let button = statusItem?.button else { return }
        makeMenu().popUp(positioning: nil, at: NSPoint(x: 0, y: button.bounds.maxY + 4), in: button)
    }

    @objc private func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled {
                try SMAppService.mainApp.unregister()
            } else {
                try SMAppService.mainApp.register()
            }
        } catch {
            model.say(model.words.loginNotChanged + error.localizedDescription)
            panel?.orderFrontRegardless()
        }
    }

    @objc private func chooseLanguage(_ item: NSMenuItem) {
        guard let language = item.representedObject as? Language else { return }
        model.choose(language)
    }

    @objc private func quit() {
        NSApp.terminate(nil)
    }
}
