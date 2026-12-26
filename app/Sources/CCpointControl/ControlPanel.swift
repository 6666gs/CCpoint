import AppKit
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

    init(model: Model) {
        super.init(
            contentRect: NSRect(origin: .zero, size: Self.size),
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered, defer: false
        )
        title = model.words.appName
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isMovableByWindowBackground = true
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        minSize = NSSize(width: 300, height: 240)
        contentView = FirstClickView(rootView: ControlView(model: model))
        placeAtFirst()
        setFrameAutosaveName("control")
        pin(model.isPinned)
    }

    /// Below the menu bar at the right, where its icon is, until the person
    /// moves it.
    private func placeAtFirst() {
        guard let area = NSScreen.main?.visibleFrame else { return }
        let margin: CGFloat = 16
        setFrameTopLeftPoint(NSPoint(x: area.maxX - Self.size.width - margin, y: area.maxY - margin))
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
