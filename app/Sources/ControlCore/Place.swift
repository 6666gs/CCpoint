import CoreGraphics

/// A screen: all of it, and the part the menu bar and the Dock leave free.
public struct Room: Equatable, Sendable {
    public let frame: CGRect
    public let usable: CGRect

    public init(frame: CGRect, usable: CGRect) {
        self.frame = frame
        self.usable = usable
    }
}

/// The window's own part of what macOS saves of it: its place and size, before
/// the free room its screen had then.
public func savedFrame(_ text: String) -> CGRect? {
    let numbers = text.split(separator: " ").prefix(4).compactMap { Double($0) }.filter(\.isFinite)
    guard numbers.count == 4, numbers[2] > 0, numbers[3] > 0 else { return nil }

    return CGRect(x: numbers[0], y: numbers[1], width: numbers[2], height: numbers[3])
}

/// Where a window left at `frame` belongs now: there, moved only as far as it
/// takes to be clear of the Dock and the menu bar, the title before all else.
/// Nil once its screen is gone.
public func placeKept(_ frame: CGRect, in rooms: [Room]) -> CGRect? {
    let middle = CGPoint(x: frame.midX, y: frame.midY)
    guard let usable = rooms.first(where: { $0.frame.contains(middle) })?.usable else { return nil }
    let x = max(min(frame.minX, usable.maxX - frame.width), usable.minX)
    let y = min(max(frame.minY, usable.minY), usable.maxY - frame.height)

    return CGRect(origin: CGPoint(x: x, y: y), size: frame.size)
}
