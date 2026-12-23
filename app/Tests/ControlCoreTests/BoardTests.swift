import Foundation
import Testing
@testable import ControlCore

private let sample = """
{"version":1,"updatedAt":1798000000000,"rows":[
 {"key":"local_1","name":"甲","folder":"夹","group":"followUp","state":"本轮已结束","at":1797999940000,"hasChain":true,
  "why":"理由","chain":"▶ 一","step":"一","stepNumber":1,"stepCount":3,"answer":"好了"},
 {"key":"local_2","name":"乙","folder":"夹","group":"新分组","state":"?","at":1797999940000,"hasChain":false,
  "why":"","chain":"","step":"","stepNumber":0,"stepCount":0,"answer":""}]}
"""

@Test("读出插件写的看板，没见过的分组放到最近")
func decodesBoard() throws {
    let board = try #require(decodeBoard(Data(sample.utf8)))
    #expect(board.updatedAt == now)
    #expect(board.rows.map(\.key) == ["local_1", "local_2"])
    #expect(board.rows[0].group == .followUp)
    #expect(board.rows[0].at == now - 60)
    #expect(board.rows[0].stepCount == 3)
    #expect(board.rows[1].group == .recent)
}

@Test("写了一半的、版本更新的、不相干的内容都不认", arguments: [
    "", "{\"version\":1,\"upda", "[]", "{\"version\":2,\"updatedAt\":1,\"rows\":[]}",
])
func refusesOtherContent(text: String) {
    #expect(decodeBoard(Data(text.utf8)) == nil)
}

@Test("只给合格的编号做链接")
func linksOnlyToSessions() {
    let key = "local_733cb01e-c332-4dfe-8493-cd82c886edca"
    #expect(sessionURL(key)?.absoluteString == "claude://claude.ai/epitaxy/\(key)")
    for bad in ["", "local_", "local_../x", "local_1?x=1", "cli-1", "local_1\n", "xlocal_1"] {
        #expect(sessionURL(bad) == nil)
    }
}

@Test("插件写出的样本读得懂，四个分组都在")
func readsWhatThePluginWrites() throws {
    let path = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../Fixtures/board.json")
    let board = try #require(decodeBoard(try Data(contentsOf: path)))
    #expect(board.rows.map(\.group) == [.followUp, .waiting, .busy, .recent])
    #expect(board.rows[0].step == "看效率")
    #expect(board.rows[0].answer == "跑好了")
}
