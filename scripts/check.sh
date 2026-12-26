#!/bin/sh
# Validates the plugin, runs every test suite and holds the logic to 90% coverage.
# With no argument it runs all three parts; name one (plugin, node, app) to run
# it alone, so that they can go side by side.
set -eu
cd "$(dirname "$0")/.."

oldest_first() { sort -t. -k1,1n -k2,2n -k3,3n; }

# The newest Claude Code on this computer, as "version<tab>path". The desktop
# app keeps its own in a folder that moves as the app updates, and the one on
# PATH can be older. CCPOINT_CLAUDE names one to use instead.
find_claude() {
  app="$HOME/Library/Application Support/Claude"
  for found in "${CCPOINT_CLAUDE:-}" \
    "$app"/claude-code-fixed/*/claude.app/Contents/MacOS/claude \
    "$app"/claude-code/*/claude.app/Contents/MacOS/claude \
    "$app"/claude-code/*/*/claude.app/Contents/MacOS/claude \
    "$(command -v claude || true)"; do
    if [ -x "$found" ]; then
      printf '%s\t%s\n' "$("$found" --version 2>/dev/null | cut -d' ' -f1)" "$found"
    fi
    if [ -n "${CCPOINT_CLAUDE:-}" ]; then break; fi
  done | oldest_first | tail -n 1
}

check_plugin() {
  if [ -n "${CCPOINT_CLAUDE:-}" ] && [ ! -x "$CCPOINT_CLAUDE" ]; then
    echo "CCPOINT_CLAUDE 指定的文件不存在或不能运行 / No such program: $CCPOINT_CLAUDE" >&2
    exit 1
  fi
  found=$(find_claude)
  CLAUDE=$(printf '%s' "$found" | cut -f2)
  version=$(printf '%s' "$found" | cut -f1)
  [ -n "$CLAUDE" ] || { echo '找不到 Claude Code：请安装 Claude 桌面版，或用 CCPOINT_CLAUDE 指定它的路径 / Claude Code not found: install the desktop app, or name it in CCPOINT_CLAUDE' >&2; exit 1; }
  needed=$(sed -n 's/.*"claude-code": *">=\([0-9.]*\)".*/\1/p' plugin/.claude-plugin/plugin.json)
  if [ "$(printf '%s\n%s\n' "$needed" "$version" | oldest_first | head -n 1)" != "$needed" ]; then
    echo "Claude Code $version 太旧，需要 $needed 或更新的版本 / is too old, $needed or later is needed: $CLAUDE" >&2
    exit 1
  fi
  echo "== 用 Claude Code $version"

  echo '== 检查插件格式和类型'
  for part in . plugin; do
    report=$("$CLAUDE" plugin validate --strict "$part" 2>&1) || { echo "$report"; exit 1; }
    if echo "$report" | grep -E 'error TS[0-9]+'; then exit 1; fi
  done

  echo '== 插件测试'
  "$CLAUDE" plugin test plugin
}

check_node() {
  # Older ones cannot run TypeScript files as they are.
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)' 2>/dev/null ||
    { echo '需要 Node.js 22.18 或更新的版本 / Node.js 22.18 or later is needed' >&2; exit 1; }
  echo '== 纯函数测试'
  node --test --experimental-test-coverage --test-coverage-include='plugin/lib/**' --test-coverage-include='plugin/hooks/{storage,host}.ts' \
    --test-coverage-lines=90 --test-coverage-branches=90 --test-coverage-functions=90 \
    plugin/tests/*.node.mjs
}

check_app() {
  echo '== 总控窗口测试'
  swift test --package-path app --enable-code-coverage --quiet
  covered=$(node -e '
    const { files } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).data[0]
    const lines = files.filter(file => file.filename.includes("/Sources/ControlCore/")).map(file => file.summary.lines)
    const sum = name => lines.reduce((total, line) => total + line[name], 0)
    console.log(((100 * sum("covered")) / sum("count")).toFixed(1))
  ' "$(swift test --package-path app --show-codecov-path)")
  echo "ControlCore 行覆盖率 $covered%"
  awk -v covered="$covered" 'BEGIN { exit !(covered >= 90) }' || { echo '低于 90% / below 90%' >&2; exit 1; }
}

case "${1:-all}" in
  plugin) check_plugin ;;
  node) check_node ;;
  app) check_app ;;
  all) check_plugin; check_node; check_app ;;
  *) echo "用法 / Usage: scripts/check.sh [plugin|node|app]" >&2; exit 2 ;;
esac
