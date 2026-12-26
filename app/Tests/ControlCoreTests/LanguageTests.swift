import Foundation
import Testing
@testable import ControlCore

private func hasHan(_ text: String) -> Bool { text.contains(/\p{Script=Han}/) }

/// Every text of a table, with the functions called on plain numbers.
private func texts(_ words: Words) -> [String] {
    let plain = Mirror(reflecting: words).children.compactMap { $0.value as? String }
    let counted = [1, 2].flatMap { count in
        [
            words.minutesAgo(count), words.hoursAgo(count), words.daysAgo(count), words.stepOf(count, 3, "x"),
            words.stepsUnmarked(count), words.waitingCount(count), words.monthDay(count, 5), words.stillRunning("x"),
            words.hotKeyTaken("X"),
        ]
    }

    return plain + counted
}

@Test("系统语言里有中文就用中文，排第几都行；没有就用英文", arguments: [
    (["zh-Hans-CN"], Language.zh), (["en-US", "zh-Hans-US"], .zh), (["en-US", "yue-Hant-HK"], .zh), (["zh"], .zh),
    (["en-US", "fr-FR"], .en), ([], .en),
] as [([String], Language)])
func followsTheSystem(preferred: [String], expected: Language) {
    #expect(Language.among(preferred) == expected)
}

@Test("英文里没有漏翻的中文，也没有空的；两份词表不是同一份")
func translatesEverything() {
    let english = texts(.en)
    #expect(english.count > 40)
    #expect(english.filter(hasHan).isEmpty)
    #expect(english.allSatisfy { !$0.isEmpty })
    #expect(texts(.zh).filter { !hasHan($0) }.isEmpty)
}

@Test("英文界面：分组、时间、步骤和单复数")
func speaksEnglish() {
    let shown = screen([
        row("1", .waiting, state: "Failed", ago: minutes(12)), row("2", .followUp, ago: 3 * 3600), row("3", .busy, step: "measure", stepNumber: 2, stepCount: 3),
        row("4", .recent, ago: 3 * 86_400, stepCount: 1),
    ], words: .en)
    #expect(shown.sections.map(\.title) == ["Needs you", "To follow up", "Running", "Recent"])
    #expect(shown.sections[0].lines[0].state == "夹 · Failed · 12 min ago")
    #expect(shown.sections[1].lines[0].state == "夹 · 状态 · 3 hours ago")
    #expect(shown.sections[2].lines[0].step == "Step 2 of 3: measure")
    #expect(shown.sections[3].lines[0].step == "1 step, none marked as current")
    #expect(shown.updated == "Just updated")
    #expect(Words.en.waitingCount(0) == "No session needs you")
    #expect(Words.en.waitingCount(1) == "1 session needs you")
    #expect(Words.en.waitingCount(2) == "2 sessions need you")
}

@Test("英文界面：数据旧了、隔天的日期、标了已跟进")
func speaksEnglishWhenStale() {
    let stale = screen([row("1", .busy, ago: 300)], updated: 3 * 86_400, words: .en)
    #expect(stale.sections[0].title == "State unknown")
    #expect(stale.sections[0].lines[0].state == "夹 · Was running 5 min ago")
    #expect(stale.updated.contains(/^Last updated [A-Z][a-z]{2} \d+, \d\d:\d\d$/))
    let followed = screen([row("1", .followUp, ago: 600)], followed: ["1": now], words: .en)
    #expect(followed.sections[0].lines[0].state == "夹 · Followed up · just now")
    #expect(makeScreen(board: nil, followed: [:], now: now, words: .en).updated == "No data yet")
}

@Test("选过的语言：存下再读回；没选过、写坏了都当作没选")
func keepsTheLanguage() throws {
    let home = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: home) }
    let files = Files(home: home)
    #expect(files.readLanguage() == nil)
    for language in Language.allCases {
        try files.write(language)
        #expect(files.readLanguage() == language)
    }
    // The very text the plugin writes and reads; see plugin/lib/language.ts.
    #expect(try String(contentsOf: home.appending(path: "language.json"), encoding: .utf8) == #"{"language":"en"}"#)
    for bad in [#"{"language":"fr"}"#, "{", ""] {
        try Data(bad.utf8).write(to: home.appending(path: "language.json"))
        #expect(files.readLanguage() == nil)
    }
}

// Words left in the code would show up in Chinese whatever the language.
@Test("界面文字都在 Words.swift 里，没有写死在别处的")
func keepsWordsInOnePlace() throws {
    let sources = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../Sources").standardized
    let found = FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
    let swift = found.filter { $0.pathExtension == "swift" && $0.lastPathComponent != "Words.swift" }
    #expect(swift.count > 8)
    for file in swift {
        let lines = try String(contentsOf: file, encoding: .utf8).split(separator: "\n", omittingEmptySubsequences: false)
        let left = lines.enumerated().filter { hasHan(String($0.element).replacing(/\/\/.*$/, with: "")) }.map { $0.offset + 1 }
        #expect(left.isEmpty, "\(file.lastPathComponent): \(left)")
    }
}
