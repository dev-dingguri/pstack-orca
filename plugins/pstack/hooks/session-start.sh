#!/bin/sh
set -eu

# Each runtime's hooks file passes its own name.
# Literal plugin paths, so a static reader of the hooks files can follow them.
case "${1:-}" in
  claude)
    sheet="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/pstack-models.md"
    # A sheet committed with the project replaces the user's in that project.
    # Claude Code may start in a subdirectory, so look at the repository root.
    if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
      root=$(git -C "$CLAUDE_PROJECT_DIR" rev-parse --show-toplevel 2>/dev/null) || root=$CLAUDE_PROJECT_DIR
      [ ! -f "$root/.claude/pstack-models.md" ] || sheet="$root/.claude/pstack-models.md"
    fi
    reader="${CLAUDE_PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    ;;
  codex)
    sheet="${CODEX_HOME:-$HOME/.codex}/pstack-models.md"
    # Codex expands ${CLAUDE_PLUGIN_ROOT} in the command string but may not
    # set it in the hook's environment, so fall back to this script's own
    # location. The root then serves the reader and the mandate below.
    : "${CLAUDE_PLUGIN_ROOT:=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)}"
    reader="${CLAUDE_PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    ;;
  *)
    echo "session-start.sh: unknown runtime '${1:-}' (expected claude or codex)" >&2
    exit 2
    ;;
esac

# A sheet that cannot be decoded counts as missing, so injection stays on.
if ! { [ -f "$sheet" ] && [ -r "$sheet" ] && normalized=$(sh "$reader" "$sheet"); }; then
  normalized=
fi
# PSTACK_SESSION_HOOK=off reaches sessions whose home starts empty, such as
# Claude Code cloud sessions, where no user sheet survives.
if [ "${PSTACK_SESSION_HOOK:-}" = off ] || printf '%s\n' "$normalized" | grep -qx 'session hook: off'; then
  exit 0
fi

cat "${CLAUDE_PLUGIN_ROOT}/hooks/session-start-context.md"

# Orca sets ORCA_TERMINAL_HANDLE in its terminals and ORCA_STRUCTURED_SESSION in
# its chat panel. Only there can an Orca worker report back to this session.
if [ "${1:-}" = claude ] && [ -n "${ORCA_TERMINAL_HANDLE:-}${ORCA_STRUCTURED_SESSION:-}" ] &&
  printf '%s\n' "$normalized" | grep -q '^orca seats:[[:space:]]*[^[:space:]]'; then
  printf '\nThis session runs in Orca. Use `%s` for every role, including `orca seats:`, even if CLAUDE.md imports another sheet. Before `arena` or `interrogate` fans out, read `%s`.\n' \
    "$sheet" "${CLAUDE_PLUGIN_ROOT}/skills/poteto-mode/references/orca-seats.md"
  # Claude Code sets sdk-cli for `claude -p`, which Orca cannot wake. The
  # variable is undocumented, so any other value keeps the reference's default.
  if [ "${CLAUDE_CODE_ENTRYPOINT:-}" = sdk-cli ] && [ -z "${ORCA_STRUCTURED_SESSION:-}" ]; then
    printf 'This is a `claude -p` session, so Orca cannot wake it. When a panel runs, stay in the turn as the seats reference says.\n'
  fi
fi
