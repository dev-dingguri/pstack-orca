// Each mapping's Tool actions table against the tools its runtime's CLI sent
// a stub model, as tools/runtime-schema-probe.mjs recorded them.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { requestTools, snapshot } from "../tools/runtime-schema-probe.mjs";
import { cellRefs, checkRuntimes, loadSchemas, mappingRefs, variantTools } from "../tools/runtime-schemas.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const schemas = loadSchemas();
const codex = schemas.snapshots.find((s) => s.id === "codex");
const read = (path) => readFileSync(join(repoRoot, path), "utf8");
// pstack-orca ships no Grok Build mapping. Grok Build 1.0.70's recorded tools
// stay as a fixture for the cell parser, which needs enums and many tools.
const grok = JSON.parse(read("tests/fixtures/runtime-schemas/grok.json"));
const table = (...rows) => `## Tool actions\n\n| Claude | Runtime |\n| --- | --- |\n${rows.join("\n")}\n`;
const unresolved = (markdown) =>
  mappingRefs(markdown, grok)
    .filter((ref) => !ref.ok)
    .map(({ line, tool, token }) => ({ line, tool, token }));

// The one test that pins the repository's state. The others seed a fault and
// look for it, so a real fault fails here and nowhere else.
test("every mapping names only tools and parameters its runtime's snapshot has, or declares why", () => {
  expect(checkRuntimes(schemas).faults).toEqual([]);
});

describe("cellRefs", () => {
  const tools = grok.tools;
  test("checks a `name: value` value against the parameter's enum", () => {
    expect(cellRefs('`spawn_subagent` with `isolation: "worktree"`', tools).map((r) => r.ok)).toEqual([true, true]);
    expect(cellRefs('`spawn_subagent` with `isolation: "branch"`', tools).map((r) => r.ok)).toEqual([true, false]);
  });
  test("places a bare token as a parameter or an enum value of the nearest tool before it", () => {
    expect(cellRefs("`todo_write` with `todos` set to `in_progress`", tools).map((r) => r.ok)).toEqual([true, true, true]);
    expect(cellRefs("`write` / `read_file` with `content`", tools).at(-1)).toEqual({ tool: "read_file", token: "content", ok: false });
  });
  test("checks hyphenated, call-form, and quoted names", () => {
    expect(cellRefs("`todo-write`, `todo_write()` with `in-progress`, `\"in_progress\"`, `\"done\"`", tools)).toEqual([
      { tool: null, token: "todo-write", ok: false },
      { tool: "todo_write", token: "todo_write()", ok: true },
      { tool: "todo_write", token: "in-progress", ok: false },
      { tool: "todo_write", token: '"in_progress"', ok: true },
      { tool: "todo_write", token: '"done"', ok: false },
    ]);
  });
  test("skips literals, paths, and spans with spaces, and reports a token with no tool before it", () => {
    expect(cellRefs("`true`, `~/.grok/sessions`, `sleep 3 && x`, `background`", tools)).toEqual([
      { tool: null, token: "background", ok: false },
    ]);
  });
  test("a Tool actions heading with no table reads no rows from the next section's table", () => {
    const markdown = "## Tool actions\n\nNone yet.\n\n## Other\n\n| a | b |\n| --- | --- |\n| x | `bogus` |\n";
    expect(mappingRefs(markdown, grok)).toEqual([]);
  });
  test("a | inside a code span does not split the row", () => {
    expect(unresolved(table("| Shell | `run_terminal_command` with `rg x | head` and `bogus` |"))).toEqual([
      { line: 5, tool: "run_terminal_command", token: "bogus" },
    ]);
  });
});

describe("checkRuntimes", () => {
  const withDeclared = (change) => ({ ...schemas, declared: change(structuredClone(schemas.declared)) });
  test("a runtime with neither a snapshot nor an unknown reason fails", () => {
    const { faults } = checkRuntimes({ ...schemas, snapshots: schemas.snapshots.filter((entry) => entry.id !== "codex") });
    expect(faults).toContain("Codex: no snapshot in tools/runtime-schemas and no unknown reason in declared.json");
  });
  test("an exception that matches no unresolved token fails", () => {
    const stale = { runtime: "codex", tool: "spawn_agent", tokens: ["bogus_param"], why: "seeded" };
    const { faults } = checkRuntimes(withDeclared((d) => (d.exceptions.push(stale), d)));
    expect(faults).toContain("declared.json: the Codex exception for `bogus_param` (tool spawn_agent) matches no unresolved token");
  });
  test("variantTools scopes tool schemas to a specific probed variant", () => {
    expect(Object.hasOwn(variantTools(grok, "default"), "send_subagent_message")).toBe(false);
    expect(Object.hasOwn(variantTools(grok, "active-agent-messages"), "send_subagent_message")).toBe(true);
    expect(Object.hasOwn(variantTools(codex, "gpt-6.2-sol"), "close_agent")).toBe(false);
    expect(Object.hasOwn(variantTools(codex, "unlisted-model"), "close_agent")).toBe(true);
  });

  test("Codex code mode needs its documented alternative stop tool", () => {
    const interrupt = codex.tools.interrupt_agent;
    const recorded = {
      ...codex,
      tools: { ...codex.tools, interrupt_agent: { ...interrupt, variants: interrupt.variants.filter((variant) => variant !== "gpt-6.2-sol") } },
    };
    const snapshots = schemas.snapshots.map((entry) => entry.id === "codex" ? recorded : entry);
    expect(checkRuntimes({ ...schemas, snapshots }).faults).toEqual([
      expect.stringContaining('Codex variant "gpt-6.2-sol" does not expose `interrupt_agent`'),
    ]);
  });

  test("variantTools keeps each mode's own parameters and enum values", () => {
    const send = (value) => ({
      name: "send",
      schema: { properties: { mode: { enum: [value] }, [value]: {} } },
    });
    const recorded = snapshot("Example", "1", { a: [send("short")], b: [send("long")] });
    expect(variantTools(recorded, "a").send).toEqual({ params: ["mode", "short"], enums: { mode: ["short"] } });
    expect(variantTools(recorded, "b").send).toEqual({ params: ["long", "mode"], enums: { mode: ["long"] } });
  });
  test("a variantClaim fails when the tool is absent from the claimed variant or present in an absentIn variant", () => {
    const bad = { runtime: "codex", variant: "gpt-6.2-sol", tool: "close_agent", why: "seeded" };
    const { faults } = checkRuntimes(withDeclared((d) => (d.variantClaims.push(bad), d)));
    expect(faults).toContain('declared.json: Codex variant "gpt-6.2-sol" does not expose `close_agent` (tools/runtime-schemas/codex.json)');
  });
  test("a misspelled tool name in a mapping fails", () => {
    const misspelled = (path) => (path.endsWith("codex-tools.md") ? read(path).replace("| `spawn_agent` |", "| `spawn_agnet` |") : read(path));
    expect(checkRuntimes(schemas, misspelled).faults).toContainEqual(
      expect.stringMatching(/references\/codex-tools\.md:\d+: `spawn_agnet` with no tool before it is not in Codex /),
    );
  });
  test("a mapping whose Tool actions table yields no snapshot tool fails", () => {
    const { faults } = checkRuntimes(schemas, (path) => (path.endsWith("codex-tools.md") ? "## Tool actions\n" : read(path)));
    expect(faults).toContain("plugins/pstack/skills/poteto-mode/references/codex-tools.md: its Tool actions table names no tool from tools/runtime-schemas/codex.json");
  });
});

describe("requestTools", () => {
  const schema = (properties) => ({ type: "object", properties });
  test("reads OpenAI chat, Responses namespaces and hosted tools, and Gemini declarations", () => {
    const chat = { tools: [{ type: "function", function: { name: "read_file", parameters: schema({ path: {} }) } }] };
    const responses = {
      tools: [{ type: "web_search" }],
      input: [{ type: "additional_tools", tools: [{ type: "namespace", name: "ns", tools: [{ type: "function", name: "wait_agent", parameters: schema({ timeout_ms: {} }) }] }] }],
    };
    const gemini = { tools: [{ functionDeclarations: [{ name: "update_steps", parametersJsonSchema: schema({ steps: {} }) }] }] };
    expect([chat, responses, gemini].flatMap(requestTools).map((t) => t.name)).toEqual(["read_file", "web_search", "wait_agent", "update_steps"]);
  });
  test("reads the tools Codex declares as TypeScript inside its exec tool", () => {
    const description =
      "### `create_goal`\n```ts\ndeclare const tools: { create_goal(args: {\n  // Required. The objective: string;\n  objective: string;\n  token_budget?: number;\n  nested?: { inner: string };\n}): Promise<unknown>; };\n```\n" +
      "### `apply_patch`\n```ts\ndeclare const tools: { apply_patch(input: string): Promise<unknown>; };\n```\n";
    const found = requestTools({ tools: [{ type: "custom", name: "exec", description }] });
    expect(found.map((t) => [t.name, Object.keys(t.schema?.properties ?? {})])).toEqual([
      ["exec", []],
      ["create_goal", ["objective", "token_budget", "nested"]],
      ["apply_patch", []],
    ]);
  });
});

test("a snapshot flattens nested parameters and enums, and names the variants a tool is missing from", () => {
  const steps = { type: "array", items: { type: "object", properties: { status: { enum: ["done", "pending", null] } } } };
  const result = snapshot("Antigravity", "1.0.0", {
    a: [{ name: "update_steps", schema: { properties: { steps } } }, { name: "schedule" }],
    b: [{ name: "update_steps", schema: { properties: { steps } } }],
  }, "agy");
  expect(result.id).toBe("agy");
  expect(result.tools).toEqual({
    schedule: { params: [], variants: ["a"] },
    update_steps: { params: ["steps", "steps.status"], enums: { "steps.status": ["done", "pending"] } },
  });
});
