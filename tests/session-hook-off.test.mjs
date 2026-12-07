// Every runtime with a session hook, asked through sessionHookOffCases what
// `session hook: off` does, against the form its row declares. The Windows
// commands are asked in session-hook-windows.test.mjs.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { sessionHookOffIn } from "../tools/runtimes.mjs";
import { everyRoleSheet, sessionHookOffCases } from "./session-hook-off.mjs";
import { writeSheet } from "./session-hook-sheets.mjs";

const TESTS = "tests/session-hook-off.test.mjs";
const pluginRoot = fileURLToPath(new URL("../plugins/pstack", import.meta.url));
const read = (file) => readFileSync(join(pluginRoot, file), "utf8");
const mandate = read("hooks/session-start-context.md").trimEnd();
const sessionStart = (hooksFile) => JSON.parse(read(hooksFile)).hooks.SessionStart[0].hooks[0].command;

// Run a session-start.sh command as its runtime starts it, under a fresh HOME
// with `sheet` in `sheetDir`, and return its stdout.
function runSh({ command, sheetDir, env = {} }, sheet) {
  const home = mkdtempSync(join(tmpdir(), "pstack-hook-off-"));
  try {
    if (sheet !== null) {
      mkdirSync(join(home, sheetDir), { recursive: true });
      writeSheet(join(home, sheetDir, "pstack-models.md"), sheet);
    }
    const r = spawnSync("sh", ["-c", command], { cwd: pluginRoot, env: { PATH: process.env.PATH, HOME: home, CLAUDE_PLUGIN_ROOT: pluginRoot, ...env }, encoding: "utf8" });
    expect({ status: r.status, err: r.stderr }).toEqual({ status: 0, err: "" });
    return r.stdout;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const runtimes = {
  "Claude Code": {
    run: (sheet) => runSh({ command: sessionStart("hooks/hooks.json"), sheetDir: ".claude" }, sheet),
    mandate,
    sheet: everyRoleSheet("claude-opus-5"),
  },
  Codex: {
    run: (sheet) => runSh({ command: sessionStart(JSON.parse(read(".codex-plugin/plugin.json")).hooks), sheetDir: ".codex" }, sheet),
    mandate,
    sheet: everyRoleSheet("gpt-5.5"),
  },
};



describe("session hook: off", () => {
  test("every runtime that names this file has its cases here", () => {
    expect(Object.keys(runtimes).sort()).toEqual(sessionHookOffIn(TESTS).sort());
  });

  for (const [runtime, config] of Object.entries(runtimes)) sessionHookOffCases(runtime, TESTS, config);
});
