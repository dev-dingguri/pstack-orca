// Each runtime's shipped SessionStart command, run for real: the mandate is
// injected unless that runtime's model sheet turns it off.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SESSION_START_STATUS } from "../tools/harnesses/shared.mjs";
import { agentSkills } from "../tools/plugin-layout.mjs";
import { sheetReadersIn } from "../tools/runtimes.mjs";
import { COMMAND_HOOKS, expectedText, pluginCopy, pluginRoot, runHook, textOf } from "./session-hook-commands.mjs";
import { sessionHookValues, sheetCasesFor } from "./session-hook-sheets.mjs";
import { scratch } from "./scratch.mjs";

const TESTS = "tests/session-hook.test.mjs";
const SESSION_START_SH = "plugins/pstack/hooks/session-start.sh";

const codexManifest = JSON.parse(readFileSync(join(pluginRoot, ".codex-plugin/plugin.json"), "utf8"));

const mandate = expectedText("Claude Code");

// Claude Code loads hooks/hooks.json by convention; Codex loads the file its
// manifest names.
const sessionStartIn = (file) => JSON.parse(readFileSync(join(pluginRoot, file), "utf8")).hooks.SessionStart[0];
const sessionStart = { claude: sessionStartIn("hooks/hooks.json"), codex: sessionStartIn(codexManifest.hooks) };

// Codex puts the plugin's path into the command string itself, so a hook can
// run without CLAUDE_PLUGIN_ROOT in its environment.
const expandRoot = (command, root) => command.replaceAll("${CLAUDE_PLUGIN_ROOT}", root);

// What each case changes about how its runtime starts the hook. CODEX_HOME and
// CLAUDE_CONFIG_DIR are only present when the user has relocated that runtime's
// directory. PLUGIN_ROOT is a generic name any shell profile may export, so it
// must not move a Claude Code session to Codex's sheet.
const codexElsewhere = { cwd: tmpdir(), command: expandRoot(COMMAND_HOOKS.Codex.command, pluginRoot) };
const VARIANTS = [
  ["Claude Code", " with CLAUDE_CONFIG_DIR", { sheetDir: "claude-config", env: (sheetRoot) => ({ CLAUDE_CONFIG_DIR: sheetRoot }) }],
  ["Claude Code", " with PLUGIN_ROOT exported", { env: { PLUGIN_ROOT: pluginRoot } }],
  ["Codex", " with CODEX_HOME", { sheetDir: "codex-home", env: (sheetRoot) => ({ CODEX_HOME: sheetRoot }) }],
  // Codex may not export CLAUDE_PLUGIN_ROOT, and starts the hook in the
  // session's directory, so the hook finds the plugin from its own path.
  ["Codex", " without CLAUDE_PLUGIN_ROOT", { ...codexElsewhere, env: { CLAUDE_PLUGIN_ROOT: undefined } }],
  ["Codex", " with CODEX_HOME without CLAUDE_PLUGIN_ROOT", { ...codexElsewhere, sheetDir: "codex-home", env: (sheetRoot) => ({ CLAUDE_PLUGIN_ROOT: undefined, CODEX_HOME: sheetRoot }) }],
];

describe("SessionStart hook", () => {
  // The manifest names Codex's own hooks file instead of relying on Codex's
  // default discovery; `resume` keeps the mandate present after a restart.
  test("declares the hook in the Codex manifest", () => {
    expect(codexManifest.hooks).toBe("./hooks/codex-hooks.json");
    expect(sessionStart.claude.matcher).toBe("startup|resume|clear|compact");
    expect(sessionStart.codex.matcher).toBe("startup|resume|clear|compact|fork");
  });

  // Codex shows a hook without a statusMessage under a generic label when it
  // asks the user to trust it.
  test("names the hook for Claude Code and Codex", () => {
    expect(sessionStart.claude.hooks[0].statusMessage).toBe(SESSION_START_STATUS);
    expect(sessionStart.codex.hooks[0].statusMessage).toBe(SESSION_START_STATUS);
  });

  test("the mandate names only skills that exist", () => {
    const named = [...mandate.matchAll(/(?:pstack:|`\/)([a-z0-9-]+)/g)].map((m) => m[1]);
    const skills = new Set(agentSkills(join(pluginRoot, "skills")).map(({ name }) => name));
    expect(named).toContain("poteto-mode");
    expect(named.filter((name) => !skills.has(name))).toEqual([]);
  });

  for (const arg of ["cursor", ""]) {
    test(`fails on runtime argument ${JSON.stringify(arg)}`, () => {
      const r = runHook("Claude Code", { command: `"\${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh" ${arg}` });
      expect(r.status).not.toBe(0);
      expect(r.out).toBe("");
      expect(r.err.trimEnd().split("\n")).toEqual([`session-start.sh: unknown runtime '${arg}' (expected claude or codex)`]);
    });
  }

  test("every row that names this file for session-start.sh runs the sheet cases here", () => {
    const declared = sheetReadersIn(TESTS).filter((reader) => reader.file === SESSION_START_SH);
    expect(Object.keys(COMMAND_HOOKS).sort()).toEqual(declared.map((reader) => reader.runtime).sort());
  });

  for (const [runtime, variant, change] of [...Object.keys(COMMAND_HOOKS).map((name) => [name, "", {}]), ...VARIANTS]) {
    describe(`${runtime}${variant}`, () => {
      const check = (sheet, off, sessionHook) => expect(textOf(runHook(runtime, { ...change, sheet, sessionHook }))).toBe(expectedText(runtime, { off }));

      test("injects the mandate when no sheet exists", () => check(null, false));

      for (const { name, sheet, off } of sheetCasesFor(runtime, SESSION_START_SH, TESTS)) {
        test(`${off ? "leaves out the mandate" : "injects the mandate"} when the sheet has ${name}`, () => check(sheet, off));
      }

      // A cloud session starts with an empty home, so no user sheet survives it.
      for (const [label, value, off] of sessionHookValues) {
        test(`${off ? "injects nothing" : "injects the mandate"} when PSTACK_SESSION_HOOK is ${label} and no sheet exists`, () => check(null, off, value));
      }

      for (const [value, sheet] of [["off", "session hook: on\n"], ["on", "session hook: off\n"]]) {
        test(`injects nothing when PSTACK_SESSION_HOOK is "${value}" and the sheet has "${sheet.trim()}"`, () => check(sheet, true, value));
      }
    });
  }

  test("a Claude Code project's own sheet replaces the user's sheet", () => {
    const home = scratch("pstack-hook-");
    const project = join(home, "project");
    const sheet = (dir, text) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "pstack-models.md"), text);
    };
    const run = (projectDir) => runHook("Claude Code", { home, env: { CLAUDE_PROJECT_DIR: projectDir } }).out;
    mkdirSync(project);
    sheet(join(home, ".claude"), "session hook: off\n");
    expect(run(project)).toBe("");
    sheet(join(project, ".claude"), "session hook: on\n");
    expect(run(project)).toBe(mandate);
    expect(run(undefined)).toBe("");
    sheet(join(project, ".claude"), "session hook: off\n");
    rmSync(join(home, ".claude"), { recursive: true });
    expect(run(project)).toBe("");
  });

  // Claude Code sets CLAUDE_PROJECT_DIR to the directory it starts in, which
  // can be below the repository root that holds the committed sheet.
  test("a Claude Code session started in a subdirectory reads the repository's sheet", () => {
    const home = scratch("pstack-hook-");
    const repo = join(home, "repo");
    mkdirSync(join(repo, ".claude"), { recursive: true });
    mkdirSync(join(repo, "sub", "deep"), { recursive: true });
    writeFileSync(join(repo, ".claude", "pstack-models.md"), "session hook: off\n");
    expect(spawnSync("git", ["init", repo]).status).toBe(0);
    expect(runHook("Claude Code", { home, env: { CLAUDE_PROJECT_DIR: join(repo, "sub", "deep") } }).out).toBe("");
  });

  test("each runtime reads only its own sheet", () => {
    const home = scratch("pstack-hook-");
    const run = (runtime) => runHook(runtime, { home }).out;
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", "pstack-models.md"), "session hook: off\n");
    expect(run("Claude Code")).toBe("");
    expect(run("Codex")).toBe(mandate);
    rmSync(join(home, ".claude"), { recursive: true });
    mkdirSync(join(home, ".codex"));
    writeFileSync(join(home, ".codex", "pstack-models.md"), "session hook: off\n");
    expect(run("Claude Code")).toBe(mandate);
    expect(run("Codex")).toBe("");
  });
});

// Codex expands ${CLAUDE_PLUGIN_ROOT} inside the command string but may leave
// the variable out of the hook's environment, so the hook reads its own
// copy of the plugin, wherever Codex installed it.
describe("Codex SessionStart without CLAUDE_PLUGIN_ROOT", () => {
  // A plugin copy whose path has a space, beside a directory the session starts in.
  function withCopy(name, body) {
    const tmp = scratch("pstack-codex-");
    const copy = (dir) => {
      const root = pluginCopy(join(tmp, "plugin cache", dir));
      writeFileSync(join(root, "hooks/session-start-context.md"), `mandate from ${dir}\n`);
      return root;
    };
    mkdirSync(join(tmp, "project dir"), { recursive: true });
    return body({ tmp, root: copy(name), copy, project: join(tmp, "project dir"), home: join(tmp, "home") });
  }
  const run = (command, { env, ...options }) => runHook("Codex", { command, ...options, env: { CLAUDE_PLUGIN_ROOT: undefined, ...env } });
  const shipped = COMMAND_HOOKS.Codex.command;

  test("runs the shipped command from an install path with spaces, started in another directory", () =>
    withCopy("pstack 0.9", ({ root, project, home }) => {
      expect(run(expandRoot(shipped, root), { home, cwd: project })).toEqual({ status: 0, out: "mandate from pstack 0.9\n", err: "" });
    }));

  test("reads the sheet through the plugin's own reader", () =>
    withCopy("pstack 0.9", ({ root, project, home }) => {
      mkdirSync(join(home, ".codex"), { recursive: true });
      writeFileSync(join(home, ".codex", "pstack-models.md"), "session hook: on\n");
      // A reader that turns the hook off proves the hook ran the copy's reader.
      writeFileSync(join(root, "skills/setup-pstack/scripts/read-sheet.sh"), "#!/bin/sh\necho 'session hook: off'\n");
      expect(run(expandRoot(shipped, root), { home, cwd: project })).toEqual({ status: 0, out: "", err: "" });
    }));

  test("an explicit CLAUDE_PLUGIN_ROOT still names the plugin", () =>
    withCopy("pstack 0.9", ({ root, copy, project, home }) => {
      const other = copy("other pstack");
      const env = { CLAUDE_PLUGIN_ROOT: other };
      expect(run(expandRoot(shipped, root), { home, cwd: project, env })).toEqual({ status: 0, out: "mandate from other pstack\n", err: "" });
    }));

  test("an empty CLAUDE_PLUGIN_ROOT counts as unset", () =>
    withCopy("pstack 0.9", ({ root, project, home }) => {
      const env = { CLAUDE_PLUGIN_ROOT: "" };
      expect(run(expandRoot(shipped, root), { home, cwd: project, env })).toEqual({ status: 0, out: "mandate from pstack 0.9\n", err: "" });
    }));

  // `cd` prints its target when CDPATH supplies it, which would join the plugin root to its own copy.
  test("finds the plugin from a relative script path, whatever CDPATH holds", () =>
    withCopy("pstack 0.9", ({ tmp, project, home }) => {
      const decoy = join(tmp, "decoy");
      mkdirSync(join(decoy, "pstack 0.9", "hooks"), { recursive: true });
      const cwd = join(tmp, "plugin cache");
      for (const script of ["pstack 0.9/hooks/session-start.sh", "./pstack 0.9/hooks/session-start.sh"]) {
        expect(run(`sh "${script}" codex`, { home, cwd, env: { CDPATH: decoy } })).toEqual({ status: 0, out: "mandate from pstack 0.9\n", err: "" });
      }
      expect(run(`cd '${join(cwd, "pstack 0.9", "hooks")}' && sh session-start.sh codex`, { home, cwd: project })).toEqual({
        status: 0,
        out: "mandate from pstack 0.9\n",
        err: "",
      });
    }));
});
