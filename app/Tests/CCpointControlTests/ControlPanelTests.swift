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
