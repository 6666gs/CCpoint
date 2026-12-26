import Foundation

private let marksKept: TimeInterval = 30 * 86_400

/// What this program tells the plugin through `window.json`: that it is open,
/// and which sessions the person marked as followed up here.
public struct WindowFile: Equatable, Sendable {
    public let seenAt: Date
    public let followed: [String: Date]

    public init(seenAt: Date = Date(timeIntervalSince1970: 0), followed: [String: Date] = [:]) {
        self.seenAt = seenAt
        self.followed = followed
    }

    public func seen(at now: Date) -> WindowFile {
        WindowFile(seenAt: now, followed: followed.filter { now.timeIntervalSince($0.value) < marksKept })
    }

    public func following(_ key: String, at now: Date) -> WindowFile {
        WindowFile(seenAt: seenAt, followed: followed.merging([key: now]) { _, new in new })
    }
}

extension WindowFile: Codable {
    private enum Keys: String, CodingKey {
        case seenAt, followed
    }

    public init(from decoder: any Decoder) throws {
        let fields = try decoder.container(keyedBy: Keys.self)
        self.init(
            seenAt: Date(milliseconds: try fields.decode(Double.self, forKey: .seenAt)),
            followed: try fields.decode([String: Double].self, forKey: .followed).mapValues(Date.init(milliseconds:))
        )
    }

    public func encode(to encoder: any Encoder) throws {
        var fields = encoder.container(keyedBy: Keys.self)
        try fields.encode(seenAt.milliseconds, forKey: .seenAt)
        try fields.encode(followed.mapValues(\.milliseconds), forKey: .followed)
    }
}

private struct Choice: Codable {
    let language: Language
}

/// The folder shared with the plugin. The board is only ever read here, and
/// `window.json` only ever written here; `language.json` is written by whichever
/// side the person picks a language in.
public struct Files: Sendable {
    private let home: URL

    public init(home: URL) {
        self.home = home
    }

    public static func home(environment: [String: String]) -> URL {
        if let other = environment["CCPOINT_HOME"], other != "" {
            return URL(filePath: other, directoryHint: .isDirectory)
        }
        let own = environment["HOME"] ?? NSHomeDirectory()

        return URL(filePath: own, directoryHint: .isDirectory).appending(path: ".claude/ccpoint", directoryHint: .isDirectory)
    }

    public func readBoard() -> Board? {
        (try? Data(contentsOf: home.appending(path: "board.json"))).flatMap(decodeBoard)
    }

    public func readWindow() -> WindowFile {
        let data = try? Data(contentsOf: home.appending(path: "window.json"))

        return data.flatMap { try? JSONDecoder().decode(WindowFile.self, from: $0) } ?? WindowFile()
    }

    public func write(_ window: WindowFile) throws {
        try write(window, to: "window.json")
    }

    /// Nil until the person picks one, here or in the plugin.
    public func readLanguage() -> Language? {
        let data = try? Data(contentsOf: home.appending(path: "language.json"))

        return data.flatMap { try? JSONDecoder().decode(Choice.self, from: $0) }?.language
    }

    public func write(_ language: Language) throws {
        try write(Choice(language: language), to: "language.json")
    }

    private func write(_ value: some Encodable, to name: String) throws {
        try FileManager.default.createDirectory(
            at: home, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]
        )
        try JSONEncoder().encode(value).write(to: home.appending(path: name), options: .atomic)
    }
}
