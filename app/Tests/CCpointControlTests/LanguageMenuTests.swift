import AppKit
import ControlCore
import Testing
@testable import CCpointControl

private func scratch() -> URL { FileManager.default.temporaryDirectory.appending(path: "ccpoint-\(UUID().uuidString)") }

@Test("在窗口里换语言立刻变，在插件里换也跟着变，提示一起换") @MainActor
func choosesAndFollows() throws {
    let home = scratch()
    defer { try? FileManager.default.removeItem(at: home) }
    let files = Files(home: home)
    try files.write(Language.zh)
    let model = Model(files: files, isPinned: true)
    var named: [String] = []
    model.onLanguage = { named.append($0.appName) }
    #expect(model.words.title == "总控")
    model.hotKeyIsTaken()
    #expect(model.warning == "⌥⌘X 被别的软件占用了，请点菜单栏图标打开")
    model.choose(.en)
    #expect(model.screen.updated == "No data yet")
    #expect(model.warning == "Another app is using ⌥⌘X. Open this window from the menu bar icon")
    #expect(files.readLanguage() == .en)
    try files.write(Language.zh)
    model.start()
    #expect(model.words.title == "总控")
    #expect(named == ["CCpoint Control", "CCpoint 总控"])
}

@Test("右键菜单：语言用各自的文字写，当前的打勾，点了就换") @MainActor
func listsLanguages() throws {
    let home = scratch()
    defer { try? FileManager.default.removeItem(at: home) }
    setenv("CCPOINT_HOME", home.path, 1)
    try Files(home: home).write(Language.en)
    let delegate = AppDelegate()
    let menu = delegate.makeMenu()
    #expect(menu.items.map(\.title) == ["Open at login", "", "中文", "English", "", "Quit Control"])
    #expect(menu.items.map(\.state.rawValue) == [0, 0, 0, 1, 0, 0])
    let chinese = menu.items[2]
    NSApplication.shared.sendAction(try #require(chinese.action), to: chinese.target, from: chinese)
    #expect(delegate.makeMenu().items.map(\.title).last == "退出总控")
}
