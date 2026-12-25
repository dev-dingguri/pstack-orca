import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { WINDOWS_COMMAND_FORMS, windowsSessionStart } from "../tools/harnesses/obligations.mjs";
import { RUNTIMES, sessionHookOffIn, sheetReadersIn } from "../tools/runtimes.mjs";
import { sessionHookOffCases } from "./session-hook-off.mjs";
import { expectedText, offCase, pluginCopy, pluginRoot, textOf } from "./session-hook-commands.mjs";
import { sessionHookValues, sheetCasesFor, writeSheet } from "./session-hook-sheets.mjs";

const TESTS = "tests/session-hook-windows.test.mjs";
const rowsWithWindowsCommand = RUNTIMES.filter((row) => WINDOWS_COMMAND_FORMS.includes(row.windowsHook.form));

// The SessionStart command a row's declared Windows form runs, through the
// same reader the obligation check in generate.mjs uses.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const windowsCommand = (name) =>
  windowsSessionStart(
    RUNTIMES.find((row) => row.name === name),
    (file) => readFileSync(join(repoRoot, file), "utf8"),
  );

function windowsHookEnv(fixture, profile) {
  const env = {
    SystemRoot: process.env.SystemRoot,
    PATH: join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0"),
    PATHEXT: process.env.PATHEXT,
    USERPROFILE: profile,
    HOME: join(fixture, "other home"),
    PSExecutionPolicyPreference: "Restricted",
  };
  for (const name of ["TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "ProgramData", "PSModulePath"]) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return env;
}

// Run `start` against a plugin copy at a path with spaces, under a fresh user
// profile with `sheet` in its `sheetDir`. `change` gets the plugin root after
// the copy. CI runs this file with --concurrent, where scratch() throws.
function inFixture({ sheet, sheetDir, sessionHook, change }, start) {
  const fixture = mkdtempSync(join(tmpdir(), "pstack windows hook "));
  try {
    const plugin = pluginCopy(join(fixture, "plugin with spaces"));
    const profile = join(fixture, "user profile");
    const sheetRoot = join(profile, sheetDir);
    change?.(plugin);
    if (sheet !== undefined && sheet !== null) {
      mkdirSync(sheetRoot, { recursive: true });
      writeSheet(join(sheetRoot, "pstack-models.md"), sheet);
    }
    const env = windowsHookEnv(fixture, profile);
    if (sessionHook !== undefined) env.PSTACK_SESSION_HOOK = sessionHook;
    const result = start({ fixture, plugin, profile, sheetRoot, env });
    if (result.error) throw result.error;
    return { status: result.status, out: result.stdout, err: result.stderr };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

const system32 = join(process.env.SystemRoot ?? "", "System32");
const cmdExe = process.env.ComSpec ?? join(system32, "cmd.exe");
const encoded = (command) => ["-NoProfile", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")];
const without = (file) => (plugin) => rmSync(join(plugin, "hooks", file));
const holding = (file, text) => (plugin) => writeFileSync(join(plugin, "hooks", file), text);

function runHook({ codexHome, homeSheet, host = "cmd", ...options } = {}) {
  return inFixture({ sheetDir: codexHome ? join("..", "codex home") : ".codex", ...options }, ({ plugin, profile, sheetRoot, env }) => {
    if (homeSheet !== undefined) {
      mkdirSync(join(profile, ".codex"), { recursive: true });
      writeSheet(join(profile, ".codex", "pstack-models.md"), homeSheet);
    }
    const command = windowsCommand("Codex").replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);
    env.CLAUDE_PLUGIN_ROOT = plugin;
    if (codexHome !== undefined) env.CODEX_HOME = codexHome ? sheetRoot : "";
    if (host === "powershell") return spawnSync("powershell.exe", encoded(command), { env, encoding: "utf8" });
    return spawnSync(cmdExe, ["/d", "/s", "/c", command], { env, encoding: "utf8", windowsVerbatimArguments: true });
  });
}

// CI's Windows job sets this, so a platform check that misfires fails there
// instead of skipping every test.
const required = process.env.PSTACK_REQUIRE_WINDOWS_HOOK === "1";

describe.skipIf(process.platform !== "win32" && !required)("Windows Codex SessionStart hook", () => {
  const mandate = expectedText("Codex");

  test("injects the shared context without a sheet or Bash", () => {
    expect(runHook()).toEqual({ status: 0, out: mandate, err: "" });
    const result = runHook({ host: "powershell" });
    expect({ ...result, out: result.out.replaceAll("\r\n", "\n") }).toEqual({ status: 0, out: mandate.replaceAll("\r\n", "\n"), err: "" });
  });

  test("reads USERPROFILE when CODEX_HOME is absent or empty", () => {
    for (const codexHome of [undefined, false]) {
      expect(runHook({ codexHome, sheet: "session hook: off\n" })).toEqual({ status: 0, out: "", err: "" });
    }
  });

  test("CODEX_HOME takes precedence over USERPROFILE", () => {
    expect(runHook({ codexHome: true, sheet: "session hook: off\r\n", homeSheet: "session hook: on\n" })).toEqual({
      status: 0, out: "", err: "",
    });
    expect(runHook({ codexHome: true, sheet: "session hook: on\n", homeSheet: "session hook: off\n" })).toEqual({
      status: 0, out: mandate, err: "",
    });
  });

  for (const [label, value, off] of sessionHookValues) {
    test(`${off ? "injects nothing" : "injects the context"} when PSTACK_SESSION_HOOK is ${label} and no sheet exists`, () => {
      expect(runHook({ sessionHook: value })).toEqual({ status: 0, out: off ? "" : mandate, err: "" });
    });
  }

  for (const [value, sheet] of [["off", "session hook: on\n"], ["on", "session hook: off\n"]]) {
    test(`injects nothing when PSTACK_SESSION_HOOK is "${value}" and the sheet has "${sheet.trim()}"`, () => {
      expect(runHook({ sheet, sessionHook: value })).toEqual({ status: 0, out: "", err: "" });
    });
  }

  test("writes UTF-8 context without an added newline", () => {
    const context = "Routing context: 中文 café 🚀";
    expect(runHook({ change: holding("session-start-context.md", context) })).toEqual({ status: 0, out: context, err: "" });
  });

  test("fails when the context cannot be read", () => {
    const result = runHook({ change: without("session-start-context.md") });
    expect(result.status).not.toBe(0);
    expect(result.out).toBe("");
    expect(result.err).not.toBe("");
  });

  for (const arg of ["cursor", ""]) {
    test(`fails on runtime argument ${JSON.stringify(arg)}`, () => {
      const script = join(pluginRoot, "hooks/session-start.ps1");
      const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...(arg ? [arg] : [])];
      const r = spawnSync("powershell.exe", args, { encoding: "utf8" });
      expect({ status: r.status, out: r.stdout, err: r.stderr.trimEnd() }).toEqual({
        status: 2,
        out: "",
        err: `session-start.ps1: unknown runtime '${arg}' (expected codex)`,
      });
    });
  }
});

// Each row's declared Windows command, run as its runtime runs it.
const RUNNERS = {
  Codex: runHook,
};

// Runs on every platform, so a new row with a Windows command fails here
// before any Windows runner sees it.
test("every row that declares a Windows command runs its cases here", () => {
  const run = Object.keys(RUNNERS).sort();
  expect(run).toEqual(rowsWithWindowsCommand.map((row) => row.name).sort());
  expect(run).toEqual(sheetReadersIn(TESTS).map((reader) => reader.runtime).sort());
  expect(run).toEqual(sessionHookOffIn(TESTS).sort());
});

// The suites below run on Windows only, so this reads each command where a
// pull request from any platform runs: a hook source that drops or moves the
// Windows command fails here.
test.each(rowsWithWindowsCommand.map((row) => [row.name, row.windowsHook.form]))("%s: the hook source holds the %s command", (name) => {
  // The reader throws on a missing command, an empty argv, or a word that is not a string.
  expect(() => windowsCommand(name)).not.toThrow();
});

for (const { runtime, file } of sheetReadersIn(TESTS)) {
  describe.skipIf(process.platform !== "win32" && !required)(`Windows ${runtime} SessionStart hook, through its declared command`, () => {
    for (const { name, sheet, off } of sheetCasesFor(runtime, file, TESTS)) {
      test(`${off ? "leaves out the mandate" : "injects the context"} when the sheet has ${name}`, () => expect(textOf(RUNNERS[runtime]({ sheet }))).toBe(expectedText(runtime, { off })));
    }
  });
}

describe.skipIf(process.platform !== "win32" && !required)("Windows session hook: off", () => {
  for (const [runtime, start] of Object.entries(RUNNERS)) {
    const config = offCase(runtime, start);
    sessionHookOffCases(runtime, TESTS, config);
  }
});
