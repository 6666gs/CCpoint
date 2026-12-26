# 参与开发

issue 和 PR 用中文或英文都可以。改动比较大时，先开 issue 说一下想法，免得白做。

## 准备

- macOS，和 Claude 桌面版（或 2.1.352 以上的 `claude` 命令）
- Node.js 22.18 或更新的版本
- Xcode 16 或更新的版本；只改插件的话不需要。单装命令行工具能构建总控窗口，但跑不了它的测试

没有第三方依赖，不用 `npm install`。

## 代码在哪

| 文件夹 | 内容 |
|---|---|
| `plugin/lib/` | 解析、判断和文件格式，都是纯函数，不碰插件接口 |
| `plugin/hooks/` | 界面，和读写文件、向桌面版查询 |
| `plugin/tests/` | `*.test.tsx` 用 `claude plugin test` 跑，`*.node.mjs` 用 `node --test` 跑 |
| `app/Sources/ControlCore/` | 总控窗口的逻辑，不依赖界面 |
| `app/Sources/CCpointControl/` | 总控窗口的界面 |
| `.claude-plugin/marketplace.json` | 让别人能从这个仓库安装插件 |

设计文档在 `docs/superpowers/`，做过的取舍在 `docs/notes/decisions.md`，桌面版的实际行为在 `docs/notes/probe-results.md`。改行为之前值得先看一眼。

## 界面文字

界面上的字都在两个文件里，每种语言一份：插件的在 `plugin/lib/words.ts`，总控窗口的在 `app/Sources/ControlCore/Words.swift`。写在别处的中文会让测试失败。加了一句却漏了某种语言，类型检查或编译通不过。

要加一种新语言，在这两个文件里各加一份，再改 `plugin/lib/language.ts` 和 `Language.swift` 里的判断规则（两边必须一致），以及 `plugin/lib/document.ts` 里的文件标题。**已有的文件标题不能改**，别人存下的文件靠它才读得出来。

## 在自己的 Claude 里试插件

把代码文件夹链接过去（在仓库里运行）。从 marketplace 装过的要先卸载（`claude plugin uninstall ccpoint@ccpoint`），否则只会加载那一份，你的改动不起作用：

```bash
mkdir -p ~/.claude/skills && ln -s "$PWD/plugin" ~/.claude/skills/ccpoint
```

新开的会话会加载它。之后只要插件文件一改，开着的会话就会在空闲时换上新版，**写了一半的代码也会**。所以平时请在单独的 git worktree 里改，检查通过后再合并：

```bash
git worktree add .worktrees/my-change -b my-change
```

不想用了就删掉链接，思维链文件不受影响：

```bash
rm ~/.claude/skills/ccpoint
```

## 看总控窗口的样子

调试版可以把窗口画成图片，不用录屏权限。`CCPOINT_HOME` 指向放着 `board.json` 的文件夹，默认是你自己的 `~/.claude/ccpoint`：

```bash
swift build --package-path app && CCPOINT_HOME="$PWD/app/Tests/Fixtures" app/.build/debug/CCpointControl --snapshot out.png
```

还可以加 `--dark`、`--height 700`、`--expand <会话编号>`。想看英文界面，在那个文件夹里放一个内容为 `{"language":"en"}` 的 `language.json`。

## 检查

```bash
scripts/check.sh
```

检查插件格式和类型，跑全部测试，要求逻辑覆盖率不低于 90%。可以只跑一部分：`scripts/check.sh plugin`、`node` 或 `app`。脚本会自动找到最新的 Claude Code，想指定就设 `CCPOINT_CLAUDE=<claude 的路径>`。

提交 PR 后，GitHub 会在干净的机器上再跑一遍，包括用最低支持版本的 Claude Code 跑。

## 提交

- 先写测试再改代码；修 bug 要有一个能重现它的测试。
- 提交信息用 `<类型>: <说明>`，类型是 feat、fix、refactor、docs、test、chore、perf、ci 之一。
- 自动记录的内容永远不写进用户的思维链文件（`chains/`），这条不能破。

## 发布新版本

改了插件就要提高 `plugin/.claude-plugin/plugin.json` 里的 `version`，并写进 `CHANGELOG.md`。**版本号不变，已经安装的人收不到更新。**

## Fork 之后

想让别人从你的 fork 安装，要改这些地方：

- `.claude-plugin/marketplace.json` 的 `name` 和 `owner`。`name` 和原版一样的话，装过原版的人加了你的之后，原版的更新来源会被换成你的。
- `plugin/.claude-plugin/plugin.json` 的 `author`、`homepage`、`repository`。
- README 和 `.github/ISSUE_TEMPLATE/config.yml` 里的 `6666gs/CCpoint`，包括顶部的 CI 标志；改了 marketplace 的 `name`，还有命令里的 `ccpoint@ccpoint`（`@` 后面是它）。
- 总控窗口想和原版同时装，还要改 `scripts/build-app.sh` 里的名称和 `CFBundleIdentifier`。

GitHub 默认不在 fork 里运行 Actions，需要的话到 Actions 页手动打开。
