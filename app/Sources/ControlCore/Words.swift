/// Every word the window shows, in each language it speaks. The states of the
/// sessions are not here: the plugin writes those, in the same language.
public struct Words: Sendable {
    // The groups, and what a line says.
    public let waiting, followUp, busy, unknown, recent: String
    public let followedUp, justNow: String
    public let minutesAgo, hoursAgo, daysAgo: @Sendable (Int) -> String
    public let stillRunning: @Sendable (String) -> String
    public let stepOf: @Sendable (Int, Int, String) -> String
    public let stepsUnmarked: @Sendable (Int) -> String

    // How fresh it all is.
    public let noData, openAnySession, justUpdated, noSessions: String
    public let lastUpdated: String
    public let monthDay: @Sendable (Int, Int) -> String

    // The window.
    public let appName, title: String
    public let unpin, pin, alwaysOnTop: String
    public let openSession, jumpHint: String
    public let hideDetails, showDetails: String
    public let why, steps, result: String
    public let markFollowedUp: String

    // The menu bar.
    public let waitingCount: @Sendable (Int) -> String
    public let openAtLogin, quit: String

    // What went wrong; the cause follows right after.
    public let cannotWrite, loginNotChanged, languageNotSaved: String
    public let hotKeyTaken: @Sendable (String) -> String
    public let noKey, notJumped: String

    public static func of(_ language: Language) -> Words {
        switch language {
        case .zh: zh
        case .en: en
        }
    }
}

public extension Language {
    /// In the language itself, for whoever cannot read the one spoken now.
    var name: String {
        switch self {
        case .zh: "中文"
        case .en: "English"
        }
    }
}

public extension Words {
    static let zh = Words(
        waiting: "等你处理", followUp: "待跟进", busy: "运行中", unknown: "状态未知", recent: "最近",
        followedUp: "已跟进", justNow: "刚刚",
        minutesAgo: { "\($0) 分钟前" }, hoursAgo: { "\($0) 小时前" }, daysAgo: { "\($0) 天前" },
        stillRunning: { "\($0)还在运行" },
        stepOf: { "第 \($0) 步，共 \($1) 步：\($2)" },
        stepsUnmarked: { "共 \($0) 步，没有标当前步骤" },
        noData: "还没有数据", openAnySession: "在 Claude 里打开任意一个会话，这里就会开始更新",
        justUpdated: "刚刚更新", noSessions: "最近 3 天没有会话",
        lastUpdated: "上次更新", monthDay: { "\($0)月\($1)日" },
        appName: "CCpoint 总控", title: "总控",
        unpin: "窗口始终在最前面，点一下取消", pin: "点一下让窗口始终在最前面", alwaysOnTop: "始终置顶",
        openSession: "打开会话", jumpHint: "跳到 Claude 里的这个会话",
        hideDetails: "收起详情", showDetails: "展开详情",
        why: "为什么做", steps: "思维链", result: "这轮结果",
        markFollowedUp: "标为已跟进",
        waitingCount: { $0 == 0 ? "没有会话在等你" : "\($0) 个会话在等你" },
        openAtLogin: "开机启动", quit: "退出总控",
        cannotWrite: "写不进数据文件夹，内容不会更新：", loginNotChanged: "没能更改开机启动：",
        languageNotSaved: "没能切换语言：",
        hotKeyTaken: { "\($0) 被别的软件占用了，请点菜单栏图标打开" },
        noKey: "这个会话没有可用的编号，请在 Claude 侧边栏里打开",
        notJumped: "没能跳过去，请在 Claude 侧边栏里打开"
    )

    static let en = Words(
        waiting: "Needs you", followUp: "To follow up", busy: "Running", unknown: "State unknown", recent: "Recent",
        followedUp: "Followed up", justNow: "just now",
        minutesAgo: { "\($0) min ago" }, hoursAgo: { "\(plural($0, "hour")) ago" }, daysAgo: { "\(plural($0, "day")) ago" },
        stillRunning: { "Was running \($0)" },
        stepOf: { "Step \($0) of \($1): \($2)" },
        stepsUnmarked: { "\(plural($0, "step")), none marked as current" },
        noData: "No data yet", openAnySession: "Open any session in Claude and this will start to fill in",
        justUpdated: "Just updated", noSessions: "No sessions in the last 3 days",
        lastUpdated: "Last updated", monthDay: { "\(months[($0 - 1) % 12]) \($1)," },
        appName: "CCpoint Control", title: "Control",
        unpin: "This window stays on top. Click to stop that", pin: "Click to keep this window on top",
        alwaysOnTop: "Always on top",
        openSession: "Open session", jumpHint: "Jumps to this session in Claude",
        hideDetails: "Hide details", showDetails: "Show details",
        why: "Why", steps: "Steps", result: "Latest result",
        markFollowedUp: "Mark followed up",
        waitingCount: { $0 == 0 ? "No session needs you" : $0 == 1 ? "1 session needs you" : "\($0) sessions need you" },
        openAtLogin: "Open at login", quit: "Quit Control",
        cannotWrite: "Cannot write to the data folder, so nothing here will update: ",
        loginNotChanged: "Open at login was not changed: ",
        languageNotSaved: "The language was not changed: ",
        hotKeyTaken: { "Another app is using \($0). Open this window from the menu bar icon" },
        noKey: "This session has no usable id. Please open it from the sidebar in Claude",
        notJumped: "Could not jump there. Please open the session from the sidebar in Claude"
    )
}

private let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

private func plural(_ count: Int, _ one: String) -> String {
    "\(count) \(one)\(count == 1 ? "" : "s")"
}
