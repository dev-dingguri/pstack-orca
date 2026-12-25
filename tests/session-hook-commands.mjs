// How each runtime that runs session-start.sh starts it, and the text the hook
// should inject. A runtime is one entry in COMMAND_HOOKS, which every suite that
// runs these hooks reads.
import { expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { everyRoleSheet } from "./session-hook-off.mjs";
import { writeSheet } from "./session-hook-sheets.mjs";
import { scratch } from "./scratch.mjs";

export const pluginRoot = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));
const read = (file) => readFileSync(join(pluginRoot, file), "utf8");
const commandIn = (file) => JSON.parse(read(file)).hooks.SessionStart[0].hooks[0].command;
const hooksOf = (manifest) => JSON.parse(read(manifest)).hooks;

const mandate = read("hooks/session-start-context.md");

// `roots` are the variables that name the plugin root, and `sheet` role lines
// the runtime accepts.
export const COMMAND_HOOKS = {
  "Claude Code": { command: commandIn("hooks/hooks.json"), sheetDir: ".claude", roots: ["CLAUDE_PLUGIN_ROOT"], mandate, sheet: everyRoleSheet("claude-opus-5") },
  Codex: { command: commandIn(hooksOf(".codex-plugin/plugin.json")), sheetDir: ".codex", roots: ["CLAUDE_PLUGIN_ROOT"], mandate, sheet: everyRoleSheet("gpt-5.5") },
};

// The parts of the plugin a session hook reads, copied to `root`.
export function pluginCopy(root) {
  for (const part of ["hooks", "models.json", "skills/setup-pstack/scripts"]) cpSync(join(pluginRoot, part), join(root, part), { recursive: true });
  return root;
}

// Start `runtime`'s hook the way the runtime does, with `sheet` as its
// pstack-models.md, null for none. `sheetDir` and `cwd` are relative to `home`,
// and `env` adds variables, as a function of the sheet's folder if it needs it.
// Any other option replaces that field of the runtime's entry.
export function runHook(runtime, { sheet = null, sessionHook, env, home = scratch("pstack-hook-"), plugin = pluginRoot, cwd, ...change } = {}) {
  const { command, sheetDir, roots } = { ...COMMAND_HOOKS[runtime], ...change };
  const sheetRoot = resolve(home, sheetDir);
  if (sheet !== null) {
    mkdirSync(sheetRoot, { recursive: true });
    writeSheet(join(sheetRoot, "pstack-models.md"), sheet);
  }
  const [program, ...args] = Array.isArray(command) ? command : ["sh", "-c", command];
  const r = spawnSync(program, args, {
    cwd: cwd === undefined ? undefined : resolve(home, cwd),
    env: {
      PATH: process.env.PATH,
      HOME: home,
      PSTACK_SESSION_HOOK: sessionHook,
      ...Object.fromEntries(roots.map((name) => [name, plugin])),
      ...(typeof env === "function" ? env(sheetRoot) : env),
    },
    encoding: "utf8",
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

// The text a hook's result injects.
export function textOf({ status, out, err }) {
  expect({ status, err }).toEqual({ status: 0, err: "" });
  return out;
}

// The text `runtime`'s hook should inject when the session hook is `off` or on.
export const expectedText = (runtime, { off = false } = {}) => (off ? "" : COMMAND_HOOKS[runtime].mandate);

// What sessionHookOffCases takes for `runtime`, with `start` running its hook.
export function offCase(runtime, start = (options) => runHook(runtime, options)) {
  const { mandate, sheet } = COMMAND_HOOKS[runtime];
  return { run: (sheet) => textOf(start({ sheet })), mandate: mandate.trimEnd(), sheet };
}
