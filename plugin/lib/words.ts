import type { Language } from './language.ts'

// Every word the plugin shows, in each language it speaks. The Chinese table
// says what there is to translate, and the type holds the others to it: a text
// missing from one does not pass the check.

const zh = {
  // The names of things.
  chain: '思维链',
  why: '为什么做',
  steps: '思维链',
  overview: '总览',
  otherSessions: '其他会话',
  latestResult: '本轮结果',
  previousResult: '上一轮结果',
  groups: { waiting: '等你处理', followUp: '待跟进', busy: '运行中', other: '其他' },
  otherLanguage: 'English',

  // What state a session is in. The control window shows these too.
  state: {
    needsAnswer: '在等你批准或回答',
    failed: '运行失败',
    answering: '正在回答',
    background: '已答完，后台任务还在跑',
    unclear: '在运行或在等你，暂时分不清',
    unseen: '有新结果，还没看',
    followedUp: '已跟进',
    idle: '空闲',
    unknown: '状态未知',
    ended: '本轮已结束',
    interrupted: '被中断',
    error: '出错',
  },
  claudeWaits: 'Claude 在等你批准或回答',
  running: '正在运行',
  nothingSent: '还没发出第一条消息',
  noResult: '还没有结果',
  justNow: '刚刚',
  minutesAgo: (count: number) => `${count} 分钟前`,
  hoursAgo: (count: number) => `${count} 小时前`,
  daysAgo: (count: number) => `${count} 天前`,

  // The panel and the line above the prompt box.
  writeChain: '＋ 写思路',
  dontShowAgain: '不再显示',
  markFollowedUp: '标为已跟进',
  unsentDraft: '上次写好没发出去的：',
  useDraft: '拿过来用',
  whyHint: '为什么开这个会话？想要什么结果？',
  nextField: '下一栏',
  stepsHint: '第一步做什么\n拿到结果后\n  如果……就……\n  否则……',
  finishEditing: '完成编辑',
  editingHelp: '自动保存。一行一步，行首空格表示属于上一步',
  subItemsHidden: (count: number) => `▸ 展开 ${count} 条子条目`,
  hideSubItems: '▾ 收起子条目',
  emptyStep: '（空）',
  done: '完成',
  fillPrompt: '填进输入框',
  addStep: '＋ 加一步',
  edit: '编辑',
  nextStepHint: '下一步做什么？按 Enter 加上',
  cancel: '取消',
  notWritten: '（还没写）',
  stepOf: (step: number, count: number) => `第 ${step} 步，共 ${count} 步`,
  pickCurrent: '点一步，标记现在走到哪',
  showLess: '收起',
  showAll: '展开',
  notSaved: '没有保存成功，文字还在这里',
  retry: '重试',
  chainUnreadable: '读不出这个会话的思维链文件。文件没有被改动，请检查 ~/.claude/ccpoint 的权限。',
  onlyOnComputer: '思维链只在电脑上显示',

  // The overview.
  whyIs: '为什么：',
  followedUp: '已跟进',
  remove: '移出总览',
  thisSession: '当前会话',
  openSession: '打开会话',
  nothingYet: '还没有写过思维链。在任意会话里输入 /chain 开始。',
  unreadable: (count: number) => `有 ${count} 个会话的记录读不出来`,
  moreSessions: (count: number) => `总览（还有 ${count} 个）`,
  thisChainUnreadable: '（读不出这个会话的思维链文件）',

  // What the slash commands say they do.
  chainCommand: '打开这个会话的思维链',
  chainsCommand: '总览所有写过思维链的会话',

  // Passing messages.
  copied: '已复制，请粘贴到输入框',
  notFilled: '没能填进输入框，也没能复制',
  stillSaving: '思维链还有内容没存上，正在重试，先别退出 Claude',
  savingFailed: '思维链没有保存成功，会自动重试',
  outsideKept: '这个文件在别处被改过，那一份已另存',
  notJumped: '没能跳转过去，请从侧边栏打开这个会话',
  languageNotSaved: '没能切换语言：选择没有存上',

  // Parts of the names of files kept beside a chain.
  outsideCopy: '外部修改',
  previousCopy: '上一版',

  // What went wrong, for the transcript; the cause follows right after.
  log: {
    band: 'CCpoint 没能显示输入框上方的入口：',
    board: 'CCpoint 没能更新总控看板：',
    chain: 'CCpoint 读不出思维链：',
    focus: (field: string) => `CCpoint 没能把光标移到输入框（${field}）：`,
    lastMessage: 'CCpoint 读不到对话的最后一条：',
    others: 'CCpoint 没能列出其他会话：',
    pickUp: 'CCpoint 没能接上会话状态：',
    previousCopy: 'CCpoint 没能留下上一版：',
    reopen: 'CCpoint 没能恢复面板：',
    save: 'CCpoint 没有保存成功：',
    state: 'CCpoint 没记上会话状态：',
  },
  cause: {
    noHome: '没有设置 HOME，不知道把思维链存到哪里',
    noKey: '这个会话没有可用的编号',
    noSessions: '桌面版没有给出会话列表',
    noVersion: '读不到文件版本',
    outsideNotKept: '别处修改的那一份没能另存',
    chainKeepsChanging: (count: number) => `文件一直在变，试了 ${count} 次都没存上`,
    recordKeepsChanging: (count: number) => `会话记录一直在变，试了 ${count} 次都没写上`,
    recordNotMade: '会话记录没有建成',
  },
}

type Texts<T> = {
  readonly [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends (...values: infer V) => string
      ? (...values: V) => string
      : Texts<T[K]>
}
export type Words = Texts<typeof zh>

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`

const en: Words = {
  chain: 'Chain',
  why: 'Why',
  steps: 'Steps',
  overview: 'Overview',
  otherSessions: 'Other sessions',
  latestResult: 'Latest result',
  previousResult: 'Previous result',
  groups: { waiting: 'Needs you', followUp: 'To follow up', busy: 'Running', other: 'Other' },
  // In the language it leads to, for whoever cannot read this one.
  otherLanguage: '中文',

  state: {
    needsAnswer: 'Waiting for your approval or answer',
    failed: 'Failed',
    answering: 'Answering',
    background: 'Answered, background task still running',
    unclear: 'Running or waiting for you, unclear for now',
    unseen: 'New result, not seen yet',
    followedUp: 'Followed up',
    idle: 'Idle',
    unknown: 'State unknown',
    ended: 'Turn ended',
    interrupted: 'Interrupted',
    error: 'Ended with an error',
  },
  claudeWaits: 'Claude is waiting for your approval or answer',
  running: 'Working',
  nothingSent: 'First message not sent yet',
  noResult: 'No result yet',
  justNow: 'just now',
  minutesAgo: count => `${count} min ago`,
  hoursAgo: count => `${plural(count, 'hour')} ago`,
  daysAgo: count => `${plural(count, 'day')} ago`,

  writeChain: '+ Write a chain',
  dontShowAgain: 'Don’t show again',
  markFollowedUp: 'Mark followed up',
  unsentDraft: 'Written earlier, never sent: ',
  useDraft: 'Use it here',
  whyHint: 'Why this session? What should come out of it?',
  nextField: 'Next field',
  stepsHint: 'What to do first\nOnce the result is in\n  if … then …\n  otherwise …',
  finishEditing: 'Finish editing',
  editingHelp: 'Saved as you type. One step a line; start a line with a space to put it under the step above',
  subItemsHidden: count => `▸ Show ${plural(count, 'sub-item')}`,
  hideSubItems: '▾ Hide sub-items',
  emptyStep: '(empty)',
  done: 'Done',
  fillPrompt: 'Put in prompt box',
  addStep: '+ Add a step',
  edit: 'Edit',
  nextStepHint: 'What comes next? Press Enter to add it',
  cancel: 'Cancel',
  notWritten: '(nothing yet)',
  stepOf: (step, count) => `Step ${step} of ${count}`,
  pickCurrent: 'Click a step to mark where you are',
  showLess: 'Show less',
  showAll: 'Show all',
  notSaved: 'Not saved. Your text is still here',
  retry: 'Retry',
  chainUnreadable: 'This session’s chain file could not be read. It has not been changed. Check the permissions of ~/.claude/ccpoint.',
  onlyOnComputer: 'Chains are shown on the computer only',

  whyIs: 'Why: ',
  followedUp: 'Followed up',
  remove: 'Hide',
  thisSession: 'This session',
  openSession: 'Open session',
  nothingYet: 'No chains yet. Type /chain in any session to start one.',
  unreadable: count => (count === 1 ? 'The record of 1 session could not be read' : `The records of ${count} sessions could not be read`),
  moreSessions: count => `Overview (${count} more)`,
  thisChainUnreadable: '(this session’s chain file could not be read)',

  chainCommand: 'Open this session’s chain',
  chainsCommand: 'See every session that has a chain',

  copied: 'Copied. Paste it into the prompt box',
  notFilled: 'Could not fill the prompt box or copy the text',
  stillSaving: 'Part of your chain is not saved yet. Retrying; please keep Claude open',
  savingFailed: 'Your chain was not saved. It will be tried again',
  outsideKept: 'This file was changed elsewhere. That version was kept as a separate file',
  notJumped: 'Could not jump to the session. Please open it from the sidebar',
  languageNotSaved: 'The language was not changed: your choice could not be saved',

  outsideCopy: 'changed-elsewhere',
  previousCopy: 'previous',

  log: {
    band: 'CCpoint could not show its line above the prompt box: ',
    board: 'CCpoint could not update the board for the control window: ',
    chain: 'CCpoint could not read the chain: ',
    focus: field => `CCpoint could not move the cursor to the field (${field}): `,
    lastMessage: 'CCpoint could not read the last message: ',
    others: 'CCpoint could not list the other sessions: ',
    pickUp: 'CCpoint could not pick up the state of the session: ',
    previousCopy: 'CCpoint could not keep the previous version: ',
    reopen: 'CCpoint could not reopen its panel: ',
    save: 'CCpoint could not save: ',
    state: 'CCpoint could not note the state of the session: ',
  },
  cause: {
    noHome: 'HOME is not set, so there is nowhere to keep chains',
    noKey: 'this session has no usable id',
    noSessions: 'the desktop app gave no list of sessions',
    noVersion: 'the file has no version to go by',
    outsideNotKept: 'the version changed elsewhere could not be kept',
    chainKeepsChanging: count => `the file kept changing and was not saved after ${count} tries`,
    recordKeepsChanging: count => `the session record kept changing and was not written after ${count} tries`,
    recordNotMade: 'the session record was not made',
  },
}

export const WORDS: Readonly<Record<Language, Words>> = { zh, en }

// A state read back from an earlier board, said in the language spoken now.
export function inWordsOf(words: Words, state: string): string {
  for (const table of Object.values(WORDS)) {
    const key = (Object.keys(table.state) as (keyof Words['state'])[]).find(own => table.state[own] === state)
    if (key !== undefined) {
      return words.state[key]
    }
  }

  return state
}
