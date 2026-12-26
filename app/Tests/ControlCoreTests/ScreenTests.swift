import Foundation
import Testing
@testable import ControlCore

@Test("按处理顺序分组，数字是等你处理加待跟进")
func groupsInOrder() {
    let shown = screen([row("4", .recent), row("3", .busy), row("2", .followUp), row("1", .waiting), row("5", .followUp)])
    #expect(shown.sections.map(\.title) == ["等你处理", "待跟进", "运行中", "最近"])
    #expect(shown.sections.map(\.lines.count) == [1, 2, 1, 1])
    #expect(shown.badge == 3)
    #expect(shown.updated == "刚刚更新")
    #expect(shown.notice == nil)
}

@Test("组内最新的在前；运行中的按名称排，免得位置跳来跳去")
func sortsLines() {
    let waiting = screen([row("a", .waiting, ago: 500), row("b", .waiting, ago: 5)])
    #expect(waiting.sections[0].lines.map(\.id) == ["b", "a"])
    let busy = screen([row("a", .busy, ago: 5, name: "乙2"), row("b", .busy, ago: 500, name: "乙1")])
    #expect(busy.sections[0].lines.map(\.id) == ["b", "a"])
}

@Test("状态带上时间，正在运行的不带")
func describesState() {
    let shown = screen([row("1", .followUp, state: "本轮已结束", ago: minutes(12)), row("2", .busy, state: "正在回答")])
    #expect(shown.sections[0].lines[0].state == "夹 · 本轮已结束 · 12 分钟前")
    #expect(shown.sections[1].lines[0].state == "夹 · 正在回答")
}

@Test("没有文件夹名时不留空的分隔")
func omitsMissingFolder() {
    let bare = Row(
        key: "1", name: "甲", folder: "", group: .busy, state: "正在回答", at: now, hasChain: false,
        why: "", chain: "", step: "", stepNumber: 0, stepCount: 0, answer: ""
    )
    #expect(screen([bare]).sections[0].lines[0].state == "正在回答")
}

@Test("多久以前", arguments: [
    (-5.0, "刚刚"), (59, "刚刚"), (60, "1 分钟前"), (3599, "59 分钟前"), (3600, "1 小时前"),
    (47 * 3600, "47 小时前"), (48 * 3600, "2 天前"),
] as [(Double, String)])
func tellsAge(seconds: Double, words: String) {
    #expect(ageText(seconds, .zh) == words)
}

@Test("当前步骤")
func describesStep() {
    let shown = screen([
        row("1", .busy, name: "1", chain: "x", step: "看效率", stepNumber: 2, stepCount: 3),
        row("2", .busy, name: "2", chain: "x", stepCount: 3),
        row("3", .busy, name: "3"),
    ])
    #expect(shown.sections[0].lines.map(\.step) == ["第 2 步，共 3 步：看效率", "共 3 步，没有标当前步骤", nil])
}

@Test("在窗口里标了已跟进，立刻移到最近，数字减一")
func followsAtOnce() {
    let rows = [row("1", .followUp, ago: 600), row("2", .waiting)]
    let shown = screen(rows, followed: ["1": now - 30, "2": now])
    #expect(shown.sections.map(\.title) == ["等你处理", "最近"])
    #expect(shown.sections[1].lines[0].state == "夹 · 已跟进 · 刚刚")
    #expect(shown.badge == 1)
}

@Test("标过之后又跑完新的一轮，重新出现在待跟进")
func returnsAfterNewTurn() {
    let shown = screen([row("1", .followUp, ago: 60)], followed: ["1": now - 600])
    #expect(shown.sections.map(\.title) == ["待跟进"])
}

@Test("数据旧了：写明上次更新的时刻，运行中改成状态未知")
func admitsStaleness() {
    let shown = screen([row("1", .busy, state: "正在回答", ago: 300), row("2", .waiting)], updated: 31)
    #expect(shown.sections.map(\.title) == ["等你处理", "状态未知"])
    #expect(shown.sections[1].lines[0].state == "夹 · 5 分钟前还在运行")
    #expect(shown.updated.hasPrefix("上次更新 "))
    #expect(shown.updated.contains(/\d\d:\d\d$/))
    #expect(screen([row("1", .busy)], updated: 30).sections[0].title == "运行中")
}

@Test("隔天的旧数据带上日期")
func datesOldBoards() {
    #expect(screen([], updated: 3 * 86_400).updated.contains(/上次更新 \d+月\d+日 \d\d:\d\d/))
}

@Test("时钟往回调过，将来的看板不算新")
func distrustsFutureBoards() {
    #expect(screen([row("1", .busy)], updated: -600).sections[0].title == "状态未知")
}

@Test("从来没有数据，或者没有会话，都说明白")
func explainsEmptiness() {
    let never = makeScreen(board: nil, followed: [:], now: now, words: .zh)
    #expect(never.notice == "在 Claude 里打开任意一个会话，这里就会开始更新")
    #expect(never.updated == "还没有数据")
    #expect(never.sections.isEmpty && never.badge == 0)
    #expect(screen([]).notice == "最近 3 天没有会话")
}

@Test("能不能展开、能不能标已跟进")
func offersWhatApplies() {
    let shown = screen([
        row("1", .followUp), row("2", .recent), row("3", .recent, ago: 90, why: "理由"), row("4", .recent, ago: 99, answer: "好"),
    ])
    #expect(shown.sections[0].lines[0].canFollow)
    #expect(shown.sections[0].lines[0].canExpand)
    #expect(shown.sections[1].lines.map(\.canExpand) == [false, true, true])
    #expect(shown.sections[1].lines.allSatisfy { !$0.canFollow })
}
