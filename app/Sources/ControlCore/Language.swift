import Foundation

/// Which language the window speaks: the one the person picked, or else one
/// they read. The plugin goes by the same rule and the same `language.json`, so
/// that the two always agree; see `plugin/lib/language.ts`.
public enum Language: String, Codable, CaseIterable, Sendable {
    case zh, en

    /// Anywhere among the languages the person reads, not only at the head: many
    /// who read Chinese keep their computer in English.
    public static func among(_ preferred: [String]) -> Language {
        preferred.contains { $0.contains(/^(zh|yue)(?![a-z])/) } ? .zh : .en
    }
}
