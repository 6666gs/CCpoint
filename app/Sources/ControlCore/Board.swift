import Foundation

/// The board as the plugin writes it to `board.json`: every session, already
/// judged. See `plugin/lib/board.ts`, whose field names these are.
public struct Board: Equatable, Sendable {
    public let updatedAt: Date
    public let rows: [Row]

    public init(updatedAt: Date, rows: [Row]) {
        self.updatedAt = updatedAt
        self.rows = rows
    }
}

public enum RowGroup: String, Sendable {
    case waiting, followUp, busy, recent
}

public struct Row: Equatable, Sendable {
    public let key: String
    public let name: String
    public let folder: String
    public let group: RowGroup
    public let state: String
    public let at: Date
    public let hasChain: Bool
    public let why: String
    public let chain: String
    public let step: String
    public let stepNumber: Int
    public let stepCount: Int
    public let answer: String

    public init(
        key: String, name: String, folder: String, group: RowGroup, state: String, at: Date, hasChain: Bool,
        why: String, chain: String, step: String, stepNumber: Int, stepCount: Int, answer: String
    ) {
        self.key = key
        self.name = name
        self.folder = folder
        self.group = group
        self.state = state
        self.at = at
        self.hasChain = hasChain
        self.why = why
        self.chain = chain
        self.step = step
        self.stepNumber = stepNumber
        self.stepCount = stepCount
        self.answer = answer
    }
}

private let boardVersion = 1

private struct VersionOnly: Decodable {
    let version: Int
}

extension Board: Decodable {
    private enum Keys: String, CodingKey {
        case updatedAt, rows
    }

    public init(from decoder: any Decoder) throws {
        let fields = try decoder.container(keyedBy: Keys.self)
        self.init(
            updatedAt: Date(milliseconds: try fields.decode(Double.self, forKey: .updatedAt)),
            rows: try fields.decode([Row].self, forKey: .rows)
        )
    }
}

extension Row: Decodable {
    private enum Keys: String, CodingKey {
        case key, name, folder, group, state, at, hasChain, why, chain, step, stepNumber, stepCount, answer
    }

    public init(from decoder: any Decoder) throws {
        let fields = try decoder.container(keyedBy: Keys.self)
        func text(_ key: Keys) throws -> String { try fields.decode(String.self, forKey: key) }
        self.init(
            key: try text(.key), name: try text(.name), folder: try text(.folder),
            group: RowGroup(rawValue: try text(.group)) ?? .recent,
            state: try text(.state),
            at: Date(milliseconds: try fields.decode(Double.self, forKey: .at)),
            hasChain: try fields.decode(Bool.self, forKey: .hasChain),
            why: try text(.why), chain: try text(.chain), step: try text(.step),
            stepNumber: try fields.decode(Int.self, forKey: .stepNumber),
            stepCount: try fields.decode(Int.self, forKey: .stepCount),
            answer: try text(.answer)
        )
    }
}

/// Nil for anything but a whole board: one caught half written is read again a
/// moment later, and the last good one stands until then.
public func decodeBoard(_ data: Data) -> Board? {
    let decoder = JSONDecoder()
    guard let found = try? decoder.decode(VersionOnly.self, from: data), found.version == boardVersion else {
        return nil
    }

    return try? decoder.decode(Board.self, from: data)
}

extension Date {
    init(milliseconds: Double) {
        self.init(timeIntervalSince1970: milliseconds / 1000)
    }

    var milliseconds: Int {
        Int((timeIntervalSince1970 * 1000).rounded())
    }
}
