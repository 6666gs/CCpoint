import Foundation
import Testing
@testable import ControlCore

private func scratch() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "ccpoint-\(UUID().uuidString)", directoryHint: .isDirectory)
}

@Test("窗口的文件：写出毫秒，读回来一样；文件夹没有就建，只有本人能看")
func roundTripsWindowFile() throws {
    let home = scratch()
    defer { try? FileManager.default.removeItem(at: home) }
    let files = Files(home: home)
    let window = WindowFile().seen(at: now).following("local_1", at: now - 60)
    try files.write(window)
    let json = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: home.appending(path: "window.json"))) as? [String: Any])
    #expect(json["seenAt"] as? Int == 1_798_000_000_000)
    #expect((json["followed"] as? [String: Int]) == ["local_1": 1_797_999_940_000])
    #expect(files.readWindow() == window)
    let mode = try FileManager.default.attributesOfItem(atPath: home.path)[.posixPermissions] as? Int
    #expect(mode == 0o700)
    #expect(try FileManager.default.contentsOfDirectory(atPath: home.path) == ["window.json"])
}

@Test("窗口的文件没有或坏了，从空白开始")
func startsAfresh() throws {
    let home = scratch()
    defer { try? FileManager.default.removeItem(at: home) }
    let files = Files(home: home)
    #expect(files.readWindow() == WindowFile())
    try files.write(WindowFile())
    try Data("{\"seen".utf8).write(to: home.appending(path: "window.json"))
    #expect(files.readWindow() == WindowFile())
}

@Test("三十天前标的已跟进不再留着")
func forgetsOldMarks() {
    let old = WindowFile().following("local_1", at: now - 31 * 86_400).following("local_2", at: now - 86_400)
    #expect(old.seen(at: now).followed == ["local_2": now - 86_400])
}

@Test("读看板；没有就是没有")
func readsBoard() throws {
    let home = scratch()
    defer { try? FileManager.default.removeItem(at: home) }
    let files = Files(home: home)
    #expect(files.readBoard() == nil)
    try files.write(WindowFile())
    try Data("{\"version\":1,\"updatedAt\":1798000000000,\"rows\":[]}".utf8).write(to: home.appending(path: "board.json"))
    #expect(files.readBoard() == Board(updatedAt: now, rows: []))
}

@Test("写不进去时报错，不能装作写好了")
func reportsFailure() {
    #expect(throws: (any Error).self) { try Files(home: URL(filePath: "/dev/null/ccpoint")).write(WindowFile()) }
}

@Test("默认放在插件的数据文件夹，可以改到别处")
func choosesHome() {
    #expect(Files.home(environment: ["HOME": "/h"]).path == "/h/.claude/ccpoint")
    #expect(Files.home(environment: ["HOME": "/h", "CCPOINT_HOME": "/x"]).path == "/x")
}
