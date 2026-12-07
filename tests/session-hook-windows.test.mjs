import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { RUNTIMES, sessionHookOffIn, sheetReadersIn, WINDOWS_COMMAND_FORMS, windowsSessionStart } from "../tools/runtimes.mjs";
import { everyRoleSheet, sessionHookOffCases } from "./session-hook-off.mjs";
import { sessionHookValues, sheetCasesFor, writeSheet } from "./session-hook-sheets.mjs";

const TESTS = "tests/session-hook-windows.test.mjs";
const pluginRoot = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));

const rowsWithWindowsCommand = RUNTIMES.filter((row) => WINDOWS_COMMAND_FORMS.includes(row.windowsHook.form));

// The SessionStart command a row's declared Windows form runs, through the
// same reader the obligation check in generate.mjs uses.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const windowsCommand = (name) =>
  windowsSessionStart(
    RUNTIMES.find((row) => row.name === name),
    (file) => readFileSync(join(repoRoot, file), "utf8"),
  );

const mandate = readFileSync(join(pluginRoot, "hooks/session-start-context.md"), "utf8");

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

function runHook({ sheet, codexHome, homeSheet, context = mandate, host = "cmd", sessionHook } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), "pstack windows hook "));
  try {
    const plugin = join(fixture, "plugin with spaces");
    const profile = join(fixture, "user profile");
    const sheetRoot = codexHome ? join(fixture, "codex home") : join(profile, ".codex");
    cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
    for (const [dir, content] of [[join(profile, ".codex"), homeSheet], [sheetRoot, sheet]]) {
      if (content !== undefined) {
        mkdirSync(dir, { recursive: true });
        writeSheet(join(dir, "pstack-models.md"), content);
      }
    }
    const contextPath = join(plugin, "hooks/session-start-context.md");
    if (context === null) rmSync(contextPath);
    else writeFileSync(contextPath, context);
    const command = windowsCommand("Codex").replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);
    const env = { ...windowsHookEnv(fixture, profile), CLAUDE_PLUGIN_ROOT: plugin };
    if (codexHome !== undefined) env.CODEX_HOME = codexHome ? sheetRoot : "";
    if (sessionHook !== undefined) env.PSTACK_SESSION_HOOK = sessionHook;
    const executable = host === "cmd" ? process.env.ComSpec ?? "cmd.exe" : "powershell.exe";
    const args = host === "cmd" ? ["/d", "/s", "/c", command] : ["-NoProfile", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")];
    const result = spawnSync(executable, args, {
      env,
      encoding: "utf8",
      windowsVerbatimArguments: host === "cmd",
    });
    if (result.error) throw result.error;
    return { status: result.status, out: result.stdout, err: result.stderr };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

// CI's Windows job sets this, so a platform check that misfires fails there
// instead of skipping every test.
const required = process.env.PSTACK_REQUIRE_WINDOWS_HOOK === "1";

describe.skipIf(process.platform !== "win32" && !required)("Windows Codex SessionStart hook", () => {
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
    expect(runHook({ context })).toEqual({ status: 0, out: context, err: "" });
  });

  test("fails when the context cannot be read", () => {
    const result = runHook({ context: null });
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

const sheetChecks = {
  Codex: (sheet, off) => expect(runHook({ sheet })).toEqual({ status: 0, out: off ? "" : mandate, err: "" }),
};

// Runs on every platform, so a new row with a Windows command fails here
// before any Windows runner sees it.
test("every row that declares a Windows command runs the sheet cases here", () => {
  const declared = rowsWithWindowsCommand.map((row) => row.name).sort();
  expect(declared).toEqual(Object.keys(sheetChecks).sort());
  expect(sheetReadersIn(TESTS).map((reader) => reader.runtime).sort()).toEqual(declared);
});

// The suites below run on Windows only, so this reads each command where a
// pull request from any platform runs: a hook source that drops or moves the
// Windows command fails here.
test.each(rowsWithWindowsCommand.map((row) => [row.name, row.windowsHook.form]))("%s: the hook source holds the %s command", (name) => {
  // The reader throws on a missing command, an empty argv, or a word that is not a string.
  expect(() => windowsCommand(name)).not.toThrow();
});

for (const { runtime, file } of sheetReadersIn(TESTS)) {
  describe.skipIf(process.platform !== "win32" && !required)(`Windows ${runtime} SessionStart hook, through ${file.split("/").at(-1)}`, () => {
    for (const { name, sheet, off } of sheetCasesFor(runtime, file, TESTS)) {
      test(`${off ? "leaves out the mandate" : "injects the context"} when the sheet has ${name}`, () => sheetChecks[runtime](sheet, off));
    }
  });
}

// What `session hook: off` does through each row's Windows command, against
// the form the row declares.
const output = ({ status, out, err }) => {
  expect({ status, err }).toEqual({ status: 0, err: "" });
  return out;
};
const offRuns = {
  Codex: { run: (sheet) => output(runHook({ sheet: sheet ?? undefined })), mandate: mandate.trimEnd(), sheet: everyRoleSheet("gpt-5.5") },
};

test("every row that names this file for its session hook off cases runs them here", () => {
  expect(Object.keys(offRuns).sort()).toEqual(sessionHookOffIn(TESTS).sort());
  expect(Object.keys(offRuns).sort()).toEqual(rowsWithWindowsCommand.map((row) => row.name).sort());
});

describe.skipIf(process.platform !== "win32" && !required)("Windows session hook: off", () => {
  for (const [runtime, config] of Object.entries(offRuns)) sessionHookOffCases(runtime, TESTS, config);
});
