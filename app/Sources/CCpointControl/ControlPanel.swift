import AppKit
import ControlCore
import SwiftUI

/// Takes the click that lands on it while another app is in front, instead of
/// spending that click on coming forward.
private final class FirstClickView<Content: View>: NSHostingView<Content> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// The window. It never makes this program the active one, so the cursor stays
/// where the person is typing.
@MainActor
final class ControlPanel: NSPanel {
    static let size = NSSize(width: 380, height: 560)
    /// Where the title starts, past the close button at the left of its row.
    static let titleInset: CGFloat = 34
    static let savedAs = "control"

    init(model: Model) {
        super.init(
            contentRect: NSRect(origin: .zero, size: Self.size),
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered, defer: false
        )
        title = model.words.appName
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        // macOS draws these two even where they do nothing, over the title.
        standardWindowButton(.miniaturizeButton)?.isHidden = true
        standardWindowButton(.zoomButton)?.isHidden = true
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isMovableByWindowBackground = true
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        minSize = NSSize(width: 300, height: 240)
        contentView = FirstClickView(rootView: ControlView(model: model))
        placeAtFirst()
        placeWhereLeft()
        pin(model.isPinned)
    }

    /// Below the menu bar at the right, where its icon is, until the person
    /// moves it.
    private func placeAtFirst() {
        guard let area = NSScreen.main?.visibleFrame else { return }
        let margin: CGFloat = 16
        setFrameTopLeftPoint(NSPoint(x: area.maxX - Self.size.width - margin, y: area.maxY - margin))
    }

    /// macOS saves a window's place together with the free room of its screen,
    /// and knows the screen again by that alone. Once the Dock or the menu bar has
    /// come or gone there, macOS takes the screen for gone and puts the window on
    /// the main one; so where macOS moved the window, its place is looked up here.
    private func placeWhereLeft() {
        let left = UserDefaults.standard.string(forKey: "NSWindow Frame \(Self.savedAs)").flatMap(savedFrame)
        setFrameAutosaveName(Self.savedAs)
        let rooms = NSScreen.screens.map { Room(frame: $0.frame, usable: $0.visibleFrame) }
        guard let left, frame != left, let kept = placeKept(left, in: rooms) else { return }
        setFrame(kept, display: false)
    }

    func pin(_ isPinned: Bool) {
        level = isPinned ? .floating : .normal
    }

    /// Unpinned, it can be open and still out of sight: then this shows it.
    func toggle() {
        if isVisible, occlusionState.contains(.visible) {
            orderOut(nil)
        } else {
            orderFrontRegardless()
        }
    }
}
