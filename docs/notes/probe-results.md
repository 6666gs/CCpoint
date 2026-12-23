# 桌面版实测结果

环境：桌面版 19.56994.1，内置 Claude Code 2.1.355，macOS。

## 第一段（2026-12-22，只在一个会话里加载）

| 常量 | 取值 | 依据 |
|---|---|---|
| `SAVE_MODE` | `immediate` | 拼音输入时 `onInput` 只收到选定后的完整中文，没有半截拼音；每输入一次就重绘的文本框也没有丢字 |
| `FILL_MODE` | `prompt` | `$.prompt.fill` 返回 `isFilled: true`。返回的 `text` 是空的（插件读不到输入框内容），不能靠它判断。`isFilled: false` 时仍改为复制 |
| `JUMP_MODE` | `process-open` | `open claude://claude.ai/epitaxy/<编号>` 退出码 0，之后当前会话失去并重新获得焦点 |
| `TITLE_SOURCE` | `mcp` | `$.mcp.call('ccd_session_mgmt', 'get_session', { session_id })` 返回 JSON 文本，含 `title`、`state`、`link` |
| `CHILD_SOURCE` | `mcp` | 同一个工具：由其他会话开出来的会话带 `parentSessionId`；列表里是 `startedBy` |
| `USER_ORIGINS` | `composer`、`bridge` | 亲手发消息是 `composer`；`bridge` 是手机远程发送（按类型文件，未实测）；后台任务通知是 `task-notification` |
| `HAS_SESSION_STATE` | `true` | 收到 `busy` 和 `idle`；`waiting` 未实测 |

其他：

- 面板以 `dock` 方式停在对话旁边。
- `ccd_window` 的 `open_session_in`（`split`）也能用，会并排打开。暂不采用，因为从总览跳转时更适合直接切过去。
- `turn.complete` 能拿到回复原文。
