# 更新记录

版本号写在 `plugin/.claude-plugin/plugin.json`，插件和总控窗口共用。

## 0.4.2 — 2026-12-25

- 修复接了多块屏幕时，重新打开总控窗口可能会跑到另一块屏幕上：程序坞或菜单栏的位置变过就会这样。现在窗口会回到原处。

*English: with several screens, the control window no longer comes back on another one after the Dock or the menu bar has moved.*

## 0.4.1 — 2026-12-25

- 修复总控窗口的标题和左上角的按钮重叠。用不上的最小化和缩放按钮不再显示。
- `scripts/build-app.sh --install` 会自动退出旧版，装好后重新打开；构建失败时旧版照常运行。

*English: the title of the control window no longer overlaps the window buttons, and `--install` now quits the old version and opens the new one.*

## 0.4.0 — 2026-12-25

- 界面有了英文：Mac 的语言里有中文就用中文，否则用英文。总览页最下面和总控窗口的右键菜单都可以换，换一处两边都变。
- 英文界面写下的思维链文件用英文标题（`# Why`、`# Steps`）；两种标题的文件都能读，换语言不影响已经写好的内容。
- 脚本的提示同时写中文和英文。

*English: the interface now speaks English. It follows the languages of your Mac, and can be switched at the foot of the overview or in the menu of the control window.*

## 0.3.0 — 2026-12-25

第一个公开的版本。

- 可以从 GitHub 一键安装插件；`scripts/build-app.sh --install` 直接装好总控窗口。
- 思维链下面可以直接“＋ 加一步”；每一步的子条目可以收起。
- 总控窗口的快捷键改为 `⌥⌘X`，Mac 键盘和 Windows 布局的键盘都按得到。
- 面板里很长的步骤会换行。
- 开着很多会话时，只由其中一个去查询状态。
- 写明需要 Claude Code 2.1.352 或更新的版本。

## 0.2.0 — 2026-12-22

- 新增总控窗口：不进会话就能看到所有会话的情况。

## 0.1.0 — 2026-12-22

- 会话面板、本轮结果、输入框上方的入口和总览页。
