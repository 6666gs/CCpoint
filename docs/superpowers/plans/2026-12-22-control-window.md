# 总控窗口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一个常驻的 Mac 小窗口，不进会话就能看到所有 Claude 会话的真实情况，点一下跳过去。

**Architecture:** 插件把会话记录、思维链和桌面版报告的状态合成 `board.json`；Swift 程序只读它来显示，并把自己的心跳和“已跟进”写进 `window.json`。每个文件只有一方写。

**Tech Stack:** TypeScript 插件（Claude Code 2.1.355）；Swift 6 + SwiftUI/AppKit，SwiftPM，无第三方依赖。

**Spec:** `docs/superpowers/specs/2026-12-22-control-window-design.md`

## Global Constraints

- 数据目录 `~/.claude/ccpoint/`；程序用环境变量 `CCPOINT_HOME` 可改到别处（只供测试）。
- 看板 5 秒内更新过就跳过；`window.json` 的 `seenAt` 在 90 秒内才生成看板；窗口每 30 秒写一次 `seenAt`。
- 看板超过 30 秒算旧；“最近”只留 3 天内；`list_sessions` 的 `limit` 为 50。
- 跳转链接 `claude://claude.ai/epitaxy/<编号>`，编号须匹配 `^local_[0-9a-f-]+$`。
- 快捷键 `⌃⌥C`；默认置顶；开机启动默认关；不要求系统权限；不联网。
- 只在 `.worktrees/control-window` 里开发；提交信息 `<type>: <description>`，不加署名。
- 逻辑覆盖率 ≥90%（`plugin/lib/**`、`plugin/hooks/{storage,host}.ts`、`ControlCore`）。

## Review Focus

1. 桌面版不回应或返回看不懂的内容：看板不更新、不写坏，窗口显示为旧数据。
2. 多个会话同时写看板、窗口读到半个文件：窗口保留上一份。
3. 标“已跟进”后插件还没来得及合并：该条不能跳回“待跟进”；同一会话又跑完新的一轮，则必须重新出现。
4. 应用窗口关着时 `state` 缺失：退回到插件自己的记录，不能把在等你的会话漏掉。
5. 会话名、思维链里有很长的文字、换行、表情：不撑破窗口，不影响解析。

---

### Task 1: 看板的判断规则

**Files:** Create `plugin/lib/board.ts`; Modify `plugin/lib/record.ts`（导出 `TURN_WORDS` 已有）; Test `plugin/tests/board.node.mjs`

**Interfaces — Produces:**
```ts
type AppState = 'needs_input' | 'failed' | 'working' | 'unread' | 'idle'
type AppSession = { key: string; title: string; folder: string; state?: AppState; isRunning: boolean; lastActivityAt: number; isChild: boolean }
type BoardGroup = 'waiting' | 'followUp' | 'busy' | 'recent'
type BoardRow = { key; name; folder; group: BoardGroup; state: string; at: number; hasChain: boolean; why: string; chain: string; step: string; stepNumber: number; stepCount: number; answer: string }
type Board = { version: 1; updatedAt: number; rows: readonly BoardRow[] }
type WindowFile = { seenAt: number; followed: Readonly<Record<string, number>> }
parseSessions(text: string): readonly AppSession[] | undefined      // 数组或单个对象；看不懂返回 undefined
parseWindow(text: string): WindowFile | undefined
buildBoard(input: { sessions; records: readonly AutoRecord[]; docs: ReadonlyMap<string, ChainDocument>; followed; now }): Board
```

规则（按顺序）：`needs_input`/`failed` → waiting；`working` → busy；没有 `state` 时用记录的 `groupOf`，没有记录则看 `isRunning`；写过思维链的比较 `lastTurn.endedAt` 和 `max(followedUpAt, followed[key])`；没写过的看 `unread` 且 `lastActivityAt > followed[key]`；其余 3 天内 → recent。子会话只在 waiting 时保留。`isRemoved` 的记录当没写过。

状态文字：在等你批准或回答 / 运行失败 / 正在回答 / 已答完，后台任务还在跑（`working` 且非 `isRunning`）/ 本轮已结束、被中断、出错 / 有新结果，还没看 / 已跟进 / 空闲。

- [ ] Step 1: 写测试，每条规则和每句状态文字至少一个；另测：旧的“已跟进”不挡新一轮、归档不列、重复的会话只留一条、`answer` 截到 600 字
- [ ] Step 2: `node --test plugin/tests/board.node.mjs`，Expected: FAIL（模块不存在）
- [ ] Step 3: 实现
- [ ] Step 4: 同一命令，Expected: PASS
- [ ] Step 5: Commit `feat: work out the board of all sessions`

### Task 2: 定时写出看板

**Files:** Modify `plugin/hooks/storage.ts`, `plugin/hooks/host.ts`, `plugin/hooks/register.tsx`; Create `plugin/hooks/board.ts`; Test `plugin/tests/{storage,host}.node.mjs`, `plugin/tests/board.test.tsx`

**Interfaces — Consumes:** Task 1 全部。**Produces:**
```ts
// host.ts
appSessions($, here: string): Promise<readonly AppSession[] | undefined>   // list_sessions + get_session(自己)，任何一步失败返回 undefined
// storage.ts
loadShared($, name: 'board' | 'window'): Promise<{ text: string; version: number } | undefined>
saveBoard($, board: Board, version: number): Promise<boolean>
// board.ts
startBoard($: EngineInterface): void      // 每 5 秒一次；上一次没结束就跳过，超过 30 秒算它卡死
```

- [ ] Step 1: 写测试：窗口没开时不查询；90 秒内开过才生成；5 秒内已有就跳过；自己也在看板里；查询失败不改动旧看板；把 `followed` 并入记录且不倒退；一次查询卡住 30 秒后能恢复；热更新后不会有两个定时器
- [ ] Step 2: `scripts/check.sh`，Expected: 新测试 FAIL
- [ ] Step 3: 实现，并在 `register.tsx` 的 `session.start` 里调用
- [ ] Step 4: `scripts/check.sh`，Expected: 全部通过
- [ ] Step 5: Commit `feat: publish the board while the control window is open`

### Task 3: 窗口程序的逻辑库

**Files:** Create `app/Package.swift`, `app/Sources/ControlCore/{Board,WindowFile,Screen,Links}.swift`, `app/Tests/ControlCoreTests/*.swift`; Modify `scripts/check.sh`, `.gitignore`（`app/.build/`）

**Interfaces — Produces:**
```swift
public struct Board: Decodable, Equatable { public let updatedAt: Date; public let rows: [Row] }   // Row.id == key；未知分组归 recent
public func decodeBoard(_ data: Data) -> Board?
public struct WindowFile: Codable, Equatable { public var seenAt: Date; public var followed: [String: Date] }
  func seen(at:) -> WindowFile; func following(_ key: String, at: Date) -> WindowFile   // 丢掉 30 天前的
public struct Screen: Equatable { sections: [Section]; badge: Int; updated: String; notice: String? }
public func makeScreen(board: Board?, followed: [String: Date], now: Date) -> Screen
public func sessionURL(_ key: String) -> URL?
public struct Files { init(home: URL); func readBoard() -> Board?; func readWindow() -> WindowFile; func write(_ window: WindowFile) throws }
```

- [ ] Step 1: 写测试：分组顺序和数字；旧数据时运行中变“状态未知”、标题显示时刻；本地“已跟进”立即移到最近，新一轮再出现；半个文件返回 nil；恶意编号没有链接；原子写入
- [ ] Step 2: `swift test --package-path app`，Expected: FAIL
- [ ] Step 3: 实现
- [ ] Step 4: `swift test --package-path app --enable-code-coverage`，Expected: PASS，`ControlCore` 行覆盖率 ≥90%；接进 `scripts/check.sh`
- [ ] Step 5: Commit `feat: add the control window's logic`

### Task 4: 菜单栏、窗口、快捷键

**Files:** Create `app/Sources/CCpointControl/{main,AppDelegate,Model,ControlPanel,HotKey,Views}.swift`, `scripts/build-app.sh`

**Interfaces — Consumes:** Task 3 全部。**Produces:** `scripts/build-app.sh` 生成 `app/.build/CCpoint 总控.app`（`LSUIElement`，标识 `local.ccpoint.control`，临时签名）；`--snapshot <png> [--dark] [--expand <key>]` 把窗口画成图片后退出。

- 窗口是 `.nonactivatingPanel`，用 `orderFrontRegardless` 显示，不抢光标；出现在所有桌面；关闭只是收起。
- `Model` 每 2 秒读一次看板，每 30 秒写一次 `seenAt`；写失败时在窗口里说明。
- [ ] Step 1: 实现界面（按确认过的示意图）
- [ ] Step 2: `scripts/build-app.sh`，Expected: 编译无警告，`codesign --verify` 通过
- [ ] Step 3: 用示例数据画浅色、深色、空、旧数据、长文字五张图并逐张看
- [ ] Step 4: Commit `feat: add the control window app`

### Task 5: 说明、实测、换上

- [ ] README 加“总控窗口”一节（打开、分组、构建、安装、卸载）
- [ ] 独立审阅整个分支，修正 Critical/Important
- [ ] `scripts/check.sh` 全过后把分支快进合并到 `feat/ccpoint`，用真实会话核对看板
- [ ] 安装程序前问用户
