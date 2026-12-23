import AppKit
import ControlCore
import Observation

private let readEvery: TimeInterval = 2
private let tellEvery: TimeInterval = 30
private let messageLasts: TimeInterval = 8

/// Everything the window shows and everything it can do.
@MainActor @Observable
final class Model {
    private(set) var screen: Screen
    /// Something that went wrong with what the person just did.
    private(set) var message: String?
    /// Something that stays wrong until it is put right.
    private(set) var warning: String?
    private(set) var expanded: Set<String> = []
    var isPinned: Bool {
        didSet { onPin(isPinned) }
    }

    @ObservationIgnored var onPin: (Bool) -> Void = { _ in }
    @ObservationIgnored var onBadge: (Int) -> Void = { _ in }
    @ObservationIgnored private let files: Files
    @ObservationIgnored private var board: Board?
    @ObservationIgnored private var window: WindowFile
    @ObservationIgnored private var hotKeyWarning: String?
    @ObservationIgnored private var fileWarning: String?
    @ObservationIgnored private var messageUntil = Date.distantPast
    @ObservationIgnored private var timer: Timer?

    init(files: Files, isPinned: Bool) {
        self.files = files
        self.isPinned = isPinned
        window = files.readWindow()
        board = files.readBoard()
        screen = makeScreen(board: board, followed: window.followed, now: Date())
    }

    func start() {
        timer = Timer.scheduledTimer(withTimeInterval: readEvery, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        timer?.tolerance = readEvery / 4
        tick()
    }

    private func tick() {
        let now = Date()
        if now.timeIntervalSince(window.seenAt) >= tellEvery || now < window.seenAt {
            tell(window.seen(at: now))
        }
        board = files.readBoard() ?? board
        if message != nil, now >= messageUntil {
            message = nil
        }
        redraw(now)
    }

    private func redraw(_ now: Date = Date()) {
        let next = makeScreen(board: board, followed: window.followed, now: now)
        if next != screen {
            screen = next
        }
        onBadge(next.badge)
    }

    /// The plugin works only while it hears from this program, so a file that
    /// cannot be written leaves the window with old news, and it has to say why.
    private func tell(_ next: WindowFile) {
        window = next
        do {
            try files.write(next)
            fileWarning = nil
        } catch {
            fileWarning = "写不进数据文件夹，内容不会更新：\(error.localizedDescription)"
        }
        showWarning()
    }

    private func showWarning() {
        let next = fileWarning ?? hotKeyWarning
        if next != warning {
            warning = next
        }
    }

    func hotKeyIsTaken(_ name: String) {
        hotKeyWarning = "\(name) 被别的软件占用了，请点菜单栏图标打开"
        showWarning()
    }

    func say(_ text: String) {
        message = text
        messageUntil = Date() + messageLasts
    }

    func toggle(_ key: String) {
        expanded = expanded.symmetricDifference([key])
    }

    func follow(_ key: String) {
        tell(window.following(key, at: Date()).seen(at: Date()))
        redraw()
    }

    func jump(to key: String) {
        guard let url = sessionURL(key) else {
            say("这个会话没有可用的编号，请在 Claude 侧边栏里打开")
            return
        }
        Task {
            do {
                _ = try await NSWorkspace.shared.open(url, configuration: NSWorkspace.OpenConfiguration())
            } catch {
                say("没能跳过去，请在 Claude 侧边栏里打开")
            }
        }
    }
}
