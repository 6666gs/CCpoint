import AppKit
import ControlCore
import Testing
@testable import CCpointControl

@Test("标题不和窗口左上角的按钮重叠；关闭按钮还在") @MainActor
func keepsTitleClearOfButtons() throws {
    let home = FileManager.default.temporaryDirectory.appending(path: "ccpoint-\(UUID().uuidString)")
    let panel = ControlPanel(model: Model(files: Files(home: home), isPinned: true))
    panel.layoutIfNeeded()
    let kinds: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
    let shown = kinds.compactMap { panel.standardWindowButton($0) }.filter { !$0.isHidden }
    let ends = shown.map { $0.convert($0.bounds, to: nil).maxX }
    #expect(panel.standardWindowButton(.closeButton)?.isHidden == false)
    #expect(try #require(ends.max()) < ControlPanel.titleInset)
}

// Saved with more room than the screen has now, as it is once the Dock moves
// there: macOS alone would then put the window somewhere else.
@Test("程序坞或菜单栏变过，重新打开时窗口还在原处") @MainActor
func staysWhereItWasLeft() throws {
    let key = "NSWindow Frame \(ControlPanel.savedAs)"
    let before = UserDefaults.standard.string(forKey: key)
    defer { UserDefaults.standard.set(before, forKey: key) }
    let room = try #require(NSScreen.main).visibleFrame
    let left = NSRect(x: room.minX + 120, y: room.minY + 40, width: 380, height: 500)
    let numbers = [left.minX, left.minY, left.width, left.height, room.minX, room.minY, room.width + 57, room.height]
    UserDefaults.standard.set(numbers.map { "\(Int($0))" }.joined(separator: " ") + " ", forKey: key)
    let home = FileManager.default.temporaryDirectory.appending(path: "ccpoint-\(UUID().uuidString)")
    let panel = ControlPanel(model: Model(files: Files(home: home), isPinned: true))
    #expect(panel.frame == left)
}
