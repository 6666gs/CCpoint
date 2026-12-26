# CCpoint

[![CI](https://github.com/6666gs/CCpoint/actions/workflows/ci.yml/badge.svg)](https://github.com/6666gs/CCpoint/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[中文](README.md)

When Claude is working on several projects at once, CCpoint keeps track of why you started each session, how far it has got, and what to do next.

- **Plugin** for the Code tab of the Claude desktop app. Beside each session that matters is a chain of steps you can edit at any time, with the latest result under it. An overview follows them all.
- **Control window** (optional). A small Mac window that shows every session without opening any of them. Click one to jump to it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/control-en-dark.png">
  <img src="docs/images/control-en-light.png" width="380" alt="The control window: sessions grouped into Needs you, To follow up, Running and Recent, with one opened to show why it was started, its steps and the latest result">
</picture>

(Sample data.)

## Requirements

| | Plugin | Control window |
|---|---|---|
| System | macOS | macOS 14 or later (14.5 or later to build) |
| Claude | The desktop app, with a built-in Claude Code of 2.1.352 or later | The same, with the plugin installed |
| Other | None | Apple's Command Line Tools with Swift 6. The full Xcode is not needed |

- The interface speaks English and Chinese. It uses Chinese when Chinese is among the languages of your Mac, and English otherwise. See [Change the language](#change-the-language).
- **Windows and Linux are not supported.** The way data is stored and sessions are opened works on macOS only.
- The plugin also loads in Claude Code in the terminal, but only the desktop app is supported.
- The plugin relies on early desktop interfaces, so a Claude update may break it until it is fixed here. If something goes wrong, see [Troubleshooting](#troubleshooting) first.

## Install

### 1. The plugin

In the Claude desktop app:

1. Click **+** next to the prompt box, then **Plugins**, then **Add marketplace**, and enter `6666gs/CCpoint`.
2. Find **ccpoint** in the list and click **Add plugin**.
3. Open a new session and type `/chain`. If a panel opens beside the conversation, it works.

Or from a terminal, with the same result. If your `claude` is old, run `claude update` first.

```bash
claude plugin install ccpoint --marketplace 6666gs/CCpoint
```

### 2. The control window (optional)

If you have never installed Apple's Command Line Tools, run this and follow the prompts:

```bash
xcode-select --install
```

Then download the code and build it into your own Applications folder. The first build takes about a minute.

```bash
git clone https://github.com/6666gs/CCpoint.git
```

```bash
CCpoint/scripts/build-app.sh --install
```

```bash
open "$HOME/Applications/CCpoint 总控.app"
```

In Finder the app is called **CCpoint 总控** in either language. It is built on your own Mac, so macOS does not block it as software from an unknown developer.

### Update

The plugin (this and the other `claude` commands run in a terminal; here is [how to install it](https://code.claude.com/docs/en/setup)):

```bash
claude plugin marketplace update ccpoint && claude plugin update ccpoint@ccpoint
```

The control window: right-click its menu bar icon and quit it, then run this in the folder you downloaded:

```bash
git pull && scripts/build-app.sh --install
```

### Uninstall

The plugin. The chains you wrote are kept.

```bash
claude plugin uninstall ccpoint@ccpoint
```

The control window: right-click its menu bar icon, turn off **Open at login** and quit, then move the app to the Trash.

Your data stays in `~/.claude/ccpoint/` until you delete it.

## Use

| Type | To |
|---|---|
| `/chain` | open this session's chain. **+ Write a chain** above the prompt box does the same |
| `/chains` | open the overview of every session that has one |

The foot of the panel lists up to six other sessions and refreshes every ten seconds. Click a name to jump there.

You can write a chain before sending the first message. If you leave without sending one, Claude discards that session, but your chain is kept. Open the panel in another empty session and click **Use it here**.

### Write a chain

Write it like any other text. There are three rules:

1. A line that starts at the margin is a step.
2. An indented line belongs to the step above it. Use it for “if … then …”.
3. `✓` at the start of a line means done, `▶` means you are here, and no mark means not done yet.

```
✓ Sweep the parameters for the best point
▶ Look at the efficiency
  above target → work out tolerances
  below target → change the layout, back to step one
Turn it into a figure
```

- The first time you click **Finish editing**, the first step becomes the current one. After that, click a step to move there. Claude does not move it for you, because the next step often depends on the result.
- **Edit** opens the whole chain for changes, or for writing several steps at once.
- **+ Add a step** puts one more at the end. Press Enter to add it, or Shift+Enter and a space to write a sub-item.
- **Put in prompt box** copies the current step and its sub-items to the prompt box. You decide when to send it.
- **Hide sub-items** folds a step. It changes only what is shown.
- Text is saved as you type. If a save fails, you are told, and it is tried again.

### The four groups in the overview

- **Needs you**: Claude has stopped and is waiting for your approval or answer.
- **To follow up**: a turn has ended, and since then you have not changed the chain, sent a message or clicked **Followed up**. Just looking does not count.
- **Running**: Claude is working.
- **Other**: you have followed up.

“Turn ended” does not mean that everything is finished: a command may still be running in the background.

### The control window

- **Open or hide it** with the checklist icon in the menu bar, or with `⌥⌘X`. The number beside the icon counts the sessions that need you or are to be followed up.
- **Click a name** to jump to that session. The window stays where it is.
- **Click the arrow** to see why the session was started, its steps and the start of the latest result.
- **The pin** keeps the window on top of others.
- **Right-click the menu bar icon** to open it at login, change the language or quit.

It lists the sessions of the last three days, with or without a chain. A session without one shows only its name and state. When there are many, only the 50 most recently active are listed, but a session with a chain you have not followed up is listed however old it is. Sessions that Claude started by itself appear only when they need your approval or have failed. **Running** here also covers background tasks that go on after Claude has answered.

The plugin inside your sessions updates the window every five seconds, so at least one Claude session has to be alive. Sessions go to sleep after about half an hour without activity. When the data is more than 30 seconds old, the window says when it was last updated, and sessions that were running are listed under **State unknown**.

### Change the language

Click **中文** or **English** at the foot of the overview, or right-click the menu bar icon of the control window. The panel, the overview and the window all follow within about ten seconds, as long as at least one Claude session is awake. The descriptions of the two commands change in new sessions.

What you wrote stays as it is. The two headings in a chain's file change to the current language the next time it is saved.

## Data

Everything is stored in `~/.claude/ccpoint/` on your Mac. Nothing is sent over the network, and nothing goes to Claude unless you send it.

- `chains/`: what you wrote, one Markdown file per session. Any editor can open them.
- `auto/`: what the plugin notes by itself, including the full text of each session's latest reply.
- `board.json`, `window.json`, `turn.json` and `language.json`: small files the plugin and the window share.

Besides this folder, the plugin reads each reply, asks the desktop app for the names and states of sessions, reads the language list of your Mac, fills the prompt box when you ask it to (or copies the text if it cannot), and opens a session when you click its name.

Two kinds of copies may appear in `chains/`:

- `….changed-elsewhere-<date>.md`: the file was changed elsewhere while you were editing it in the panel.
- `….previous.md`: the text as it was before a single edit removed a lot of it. Only the latest one is kept.

## Troubleshooting

**`/chain` does nothing, or is not a command**

The plugin loads only in sessions opened after it was installed, so open a new one. If that does not help, update the Claude desktop app: the plugin does not load with a built-in Claude Code older than 2.1.352.

**Installing from the terminal fails, for example with `unknown option '--marketplace'`**

The `claude` in your terminal is old. It is not the one inside the desktop app. Run `claude update` and try again, or install from the desktop app.

**The control window stays empty, or says “Last updated”**

Its data comes from the plugin. Check that the plugin is installed, then open any session in Claude. It updates within seconds.

**`⌥⌘X` does nothing**

When another app is using the shortcut, the window says so at the top. The menu bar icon still works.

**Clicking a session does not jump to it**

Jumping uses a link that Claude does not document, so it may change. Open the session from the sidebar in Claude, and please [open an issue](https://github.com/6666gs/CCpoint/issues).

**`build-app.sh` says that Swift 6 is needed**

Update the Command Line Tools in System Settings → General → Software Update, or update Xcode to 16 or later.

## Contributing

Issues and pull requests are welcome in English or Chinese. [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md) and [SECURITY.md](SECURITY.md) are in Chinese. If anything in them is unclear, ask in an issue.

## License

[MIT](LICENSE). This is a personal project and is not affiliated with Anthropic.
