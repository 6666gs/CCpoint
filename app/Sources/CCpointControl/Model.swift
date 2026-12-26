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
    private(set) var language: Language
    private var fileError: String?
    private var isHotKeyTaken = false
    private(set) var expanded: Set<String> = []
    var isPinned: Bool {
        didSet { onPin(isPinned) }
    }

    @ObservationIgnored var onPin: (Bool) -> Void = { _ in }
    @ObservationIgnored var onBadge: (Int) -> Void = { _ in }
    @ObservationIgnored var onLanguage: (Words) -> Void = { _ in }
    @ObservationIgnored private let files: Files
    @ObservationIgnored private var board: Board?
    @ObservationIgnored private var window: WindowFile
    @ObservationIgnored private var messageUntil = Date.distantPast
    @ObservationIgnored private var timer: Timer?

    init(files: Files, isPinned: Bool) {
        self.files = files
        self.isPinned = isPinned
        window = files.readWindow()
        board = files.readBoard()
        let language = Self.spoken(files)
        self.language = language
        screen = makeScreen(board: board, followed: window.followed, now: Date(), words: .of(language))
    }

    var words: Words { .of(language) }

    /// Something that stays wrong until it is put right.
    var warning: String? {
        if let fileError {
            return words.cannotWrite + fileError
        }

        return isHotKeyTaken ? words.hotKeyTaken(HotKey.name) : nil
    }

    private static func spoken(_ files: Files) -> Language {
        files.readLanguage() ?? .among(Locale.preferredLanguages)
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
        speak(Self.spoken(files))
        if message != nil, now >= messageUntil {
            message = nil
        }
        redraw(now)
    }

    private func redraw(_ now: Date = Date()) {
        let next = makeScreen(board: board, followed: window.followed, now: now, words: words)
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
            note(fileError: nil)
        } catch {
            note(fileError: error.localizedDescription)
        }
    }

    private func note(fileError next: String?) {
        if next != fileError {
            fileError = next
        }
    }

    func hotKeyIsTaken() {
        isHotKeyTaken = true
    }

    private func speak(_ next: Language) {
        guard next != language else { return }
        language = next
        onLanguage(words)
    }

    /// The plugin reads the same file, and follows within seconds.
    func choose(_ next: Language) {
        do {
            try files.write(next)
            speak(next)
            redraw()
        } catch {
            say(words.languageNotSaved + error.localizedDescription)
        }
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
            say(words.noKey)
            return
        }
        Task {
            do {
                _ = try await NSWorkspace.shared.open(url, configuration: NSWorkspace.OpenConfiguration())
            } catch {
                say(words.notJumped)
            }
        }
    }
}
