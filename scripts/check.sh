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

echo '== 总控窗口测试'
swift test --package-path app --enable-code-coverage --quiet
covered=$(node -e '
  const { files } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).data[0]
  const lines = files.filter(file => file.filename.includes("/Sources/ControlCore/")).map(file => file.summary.lines)
  const sum = name => lines.reduce((total, line) => total + line[name], 0)
  console.log(((100 * sum("covered")) / sum("count")).toFixed(1))
' "$(swift test --package-path app --show-codecov-path)")
echo "ControlCore 行覆盖率 $covered%"
awk -v covered="$covered" 'BEGIN { exit !(covered >= 90) }' || { echo '低于 90%' >&2; exit 1; }
