import Foundation

/// The app's own link to a session. The key comes out of a file, so nothing
/// that is not a session's id gets to be opened.
public func sessionURL(_ key: String) -> URL? {
    guard key.wholeMatch(of: /local_[0-9a-f\-]+/) != nil else {
        return nil
    }

    return URL(string: "claude://claude.ai/epitaxy/\(key)")
}
