import Foundation

private let staleAfter: TimeInterval = 30
private let hour: TimeInterval = 3600
private let day: TimeInterval = 86_400

/// What the window shows at one moment, in words. Drawing it takes no decision.
public struct Screen: Equatable, Sendable {
    public let sections: [ScreenSection]
    /// How many sessions want the person, for the menu bar.
    public let badge: Int
    public let updated: String
    public let notice: String?
}

public struct ScreenSection: Equatable, Sendable, Identifiable {
    public enum Kind: Sendable {
        case waiting, followUp, busy, unknown, recent
    }

    public let kind: Kind
    public let title: String
    public let lines: [Line]
    public var id: Kind { kind }
}

public struct Line: Equatable, Sendable, Identifiable {
    public let row: Row
    public let state: String
    public let step: String?
    public let canFollow: Bool
    public let canExpand: Bool
    public var id: String { row.key }
}

public func ageText(_ seconds: TimeInterval, _ words: Words) -> String {
    switch seconds {
    case ..<60: words.justNow
    case ..<hour: words.minutesAgo(Int(seconds / 60))
    case ..<(2 * day): words.hoursAgo(Int(seconds / hour))
    default: words.daysAgo(Int(seconds / day))
    }
}

private func timeText(_ date: Date, now: Date, _ words: Words) -> String {
    let isToday = Calendar.current.isDate(date, inSameDayAs: now)
    let parts = Calendar.current.dateComponents([.month, .day, .hour, .minute], from: date)
    let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)

    return isToday ? time : "\(words.monthDay(parts.month ?? 1, parts.day ?? 1)) \(time)"
}

private func stepText(_ row: Row, _ words: Words) -> String? {
    if row.stepNumber > 0 {
        return words.stepOf(row.stepNumber, row.stepCount, row.step)
    }

    return row.stepCount > 0 ? words.stepsUnmarked(row.stepCount) : nil
}

/// One row with what the person did here since the plugin last looked, and with
/// how much the board can still be believed.
private struct Judged {
    let row: Row
    let kind: ScreenSection.Kind
    let state: String
    let at: Date
    let words: Words

    init(_ row: Row, followedAt: Date?, isStale: Bool, now: Date, words: Words) {
        self.row = row
        self.words = words
        if row.group == .followUp, let followedAt, followedAt >= row.at {
            (kind, state, at) = (.recent, "\(words.followedUp) · \(ageText(now.timeIntervalSince(followedAt), words))", followedAt)
            return
        }
        let age = ageText(now.timeIntervalSince(row.at), words)
        at = row.at
        switch row.group {
        case .busy where isStale: (kind, state) = (.unknown, words.stillRunning(age))
        case .busy: (kind, state) = (.busy, row.state)
        case .waiting: (kind, state) = (.waiting, "\(row.state) · \(age)")
        case .followUp: (kind, state) = (.followUp, "\(row.state) · \(age)")
        case .recent: (kind, state) = (.recent, "\(row.state) · \(age)")
        }
    }

    var line: Line {
        let hasDetail = [row.why, row.chain, row.answer].contains { $0 != "" }

        return Line(
            row: row,
            state: [row.folder, state].filter { $0 != "" }.joined(separator: " · "),
            step: stepText(row, words),
            canFollow: kind == .followUp,
            canExpand: hasDetail || kind == .followUp
        )
    }
}

private func sectionTitles(_ words: Words) -> [(ScreenSection.Kind, String)] {
    [
        (.waiting, words.waiting), (.followUp, words.followUp), (.busy, words.busy), (.unknown, words.unknown),
        (.recent, words.recent),
    ]
}

/// The newest first. A running session's time moves with every step it takes,
/// so those keep the order of their names and stay where the person aims.
private func isBefore(_ a: Judged, _ b: Judged) -> Bool {
    if a.kind == .busy || a.at == b.at {
        return (a.row.name, a.row.key) < (b.row.name, b.row.key)
    }

    return a.at > b.at
}

public func makeScreen(board: Board?, followed: [String: Date], now: Date, words: Words) -> Screen {
    guard let board else {
        return Screen(sections: [], badge: 0, updated: words.noData, notice: words.openAnySession)
    }
    let age = now.timeIntervalSince(board.updatedAt)
    let isStale = abs(age) > staleAfter
    let judged = board.rows.map { Judged($0, followedAt: followed[$0.key], isStale: isStale, now: now, words: words) }
    let sections = sectionTitles(words).compactMap { kind, title -> ScreenSection? in
        let own = judged.filter { $0.kind == kind }.sorted(by: isBefore)

        return own.isEmpty ? nil : ScreenSection(kind: kind, title: title, lines: own.map(\.line))
    }

    return Screen(
        sections: sections,
        badge: judged.count { $0.kind == .waiting || $0.kind == .followUp },
        updated: isStale ? "\(words.lastUpdated) \(timeText(board.updatedAt, now: now, words))" : words.justUpdated,
        notice: board.rows.isEmpty ? words.noSessions : nil
    )
}
