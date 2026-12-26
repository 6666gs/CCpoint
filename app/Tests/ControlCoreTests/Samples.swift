import Foundation
@testable import ControlCore

let now = Date(timeIntervalSince1970: 1_798_000_000)
func minutes(_ count: Double) -> TimeInterval { count * 60 }

func row(
    _ key: String, _ group: RowGroup, state: String = "状态", ago: TimeInterval = 60, name: String? = nil,
    why: String = "", chain: String = "", step: String = "", stepNumber: Int = 0, stepCount: Int = 0, answer: String = ""
) -> Row {
    Row(
        key: key, name: name ?? "题\(key)", folder: "夹", group: group, state: state, at: now - ago,
        hasChain: chain != "", why: why, chain: chain, step: step, stepNumber: stepNumber, stepCount: stepCount,
        answer: answer
    )
}

func screen(_ rows: [Row], followed: [String: Date] = [:], updated ago: TimeInterval = 3, words: Words = .zh) -> Screen {
    makeScreen(board: Board(updatedAt: now - ago, rows: rows), followed: followed, now: now, words: words)
}
