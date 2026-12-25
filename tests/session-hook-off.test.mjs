// Every runtime with a session hook, asked through sessionHookOffCases what
// `session hook: off` does, against the form its row declares. The Windows
// commands are asked in session-hook-windows.test.mjs.
import { describe, expect, test } from "bun:test";

import { sessionHookOffIn } from "../tools/runtimes.mjs";
import { sessionHookOffCases } from "./session-hook-off.mjs";
import { COMMAND_HOOKS, offCase } from "./session-hook-commands.mjs";

const TESTS = "tests/session-hook-off.test.mjs";

describe("session hook: off", () => {
  test("every runtime that names this file has its cases here", () => {
    expect(Object.keys(COMMAND_HOOKS).sort()).toEqual(sessionHookOffIn(TESTS).sort());
  });

  for (const runtime of Object.keys(COMMAND_HOOKS)) {
    const config = offCase(runtime);
    sessionHookOffCases(runtime, TESTS, config);
  }
});
