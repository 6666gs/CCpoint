#!/bin/sh
# Validates the plugin, runs both test suites and holds lib/ to 90% coverage.
# Uses the Claude Code inside the desktop app: the one on PATH can be older.
set -eu
cd "$(dirname "$0")/.."

CLAUDE="${CCPOINT_CLAUDE:-$HOME/Library/Application Support/Claude/claude-code-fixed/a/claude.app/Contents/MacOS/claude}"
[ -x "$CLAUDE" ] || { echo "找不到桌面版内置的 Claude Code：$CLAUDE" >&2; exit 1; }

echo '== 检查插件格式和类型'
report=$("$CLAUDE" plugin validate plugin 2>&1) || { echo "$report"; exit 1; }
if echo "$report" | grep -E 'error TS[0-9]+'; then exit 1; fi

echo '== 插件测试'
if ls plugin/tests/*.test.tsx >/dev/null 2>&1; then "$CLAUDE" plugin test plugin; else echo '（还没有）'; fi

echo '== 纯函数测试'
node --test --experimental-test-coverage --test-coverage-include='plugin/lib/**' --test-coverage-include='plugin/hooks/{storage,host}.ts' \
  --test-coverage-lines=90 --test-coverage-branches=90 --test-coverage-functions=90 \
  plugin/tests/*.node.mjs
