# CCpoint

[中文](README.md)

When Claude is working on several projects at once, CCpoint keeps track of why you started each session, how far it has got, and what to do next.

- **Plugin** for the Code tab of the Claude desktop app: an editable chain of steps and the latest result beside each session that matters, and an overview of them all.
- **Control window** (optional): a small Mac window that shows every session without opening any of them. Click one to jump to it.

**The interface is in Chinese only.** This page is a short version; the [Chinese README](README.md) covers everything.

<img src="docs/images/control-light.png" width="380" alt="The control window, with sessions grouped into waiting for you, to follow up, running and recent">

(Sample data.)

## Requirements

- macOS (for the control window, 14 or later to run and 14.5 or later to build). Windows and Linux are not supported.
- The Claude desktop app, with a built-in Claude Code of 2.1.352 or later. The plugin also loads in the terminal, but only the desktop app is supported.
- For the control window: Apple's Command Line Tools with Swift 6. The full Xcode is not needed.

The plugin relies on early desktop interfaces, so a Claude update may break it until it is fixed here.

## Install

**Plugin.** In the desktop app, click **+** next to the prompt box, then **Plugins**, then **Add marketplace**, and enter `6666gs/CCpoint`. Then choose **Add plugin** for **ccpoint**. Open a new session and type `/chain`.

Or from a terminal:

```bash
claude plugin install ccpoint --marketplace 6666gs/CCpoint
```

**Control window.** It is built on your own Mac, which takes about a minute the first time:

```bash
git clone https://github.com/6666gs/CCpoint.git
```

```bash
CCpoint/scripts/build-app.sh --install
```

```bash
open "$HOME/Applications/CCpoint 总控.app"
```

## Use

| Type | To |
|---|---|
| `/chain` | open this session's chain |
| `/chains` | see every session that has one |

In a chain, a line that starts at the margin is a step, an indented line belongs to the step above it, `✓` marks a step as done and `▶` marks the one you are on.

The control window opens from the checklist icon in the menu bar or with `⌥⌘X`.

## Data

Everything is stored in `~/.claude/ccpoint/` on your Mac. The plugin also reads the text of each reply, to show the latest result. Nothing is sent over the network, and nothing goes to Claude unless you send it.

## Contributing

Issues and pull requests are welcome in English or Chinese. See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [MIT](LICENSE). Not affiliated with Anthropic.
