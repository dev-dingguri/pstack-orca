// The shared check that a runtime's mapping names every Claude-specific term
// the skills use. Every RUNTIMES row runs the same TERMS, so a new runtime
// fails here until its mapping has a row for each term or DECLARED says why
// it has none. The corpus leaves out every runtime's mapping file, since a
// mapping is not a skill and a term only another mapping uses needs no row.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { PLUGIN } from "../tools/plugin.mjs";
import { RUNTIMES } from "../tools/runtimes.mjs";
import { markdownFiles } from "../tools/validate-skills.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const skillsDir = join(repoRoot, PLUGIN, "skills");
const mappings = new Set(RUNTIMES.map((runtime) => join(repoRoot, runtime.tools)));
const skillText = markdownFiles(skillsDir)
  .filter((f) => !mappings.has(f))
  .map((f) => [relative(skillsDir, f), readFileSync(f, "utf8")]);

// Each term is the text a skill may contain, the other spellings a skill uses
// for the same thing (`also`), and the text a mapping's row for it carries
// (`row`). A term the skills stop using drops out of the check.
export const TERMS = [
  { term: "AskUserQuestion", row: "AskUserQuestion" },
  { term: "TodoWrite", row: "TodoWrite" },
  { term: "TaskCreate", row: "TaskCreate" },
  { term: "TaskUpdate", row: "TaskUpdate" },
  { term: "the `Skill` tool", row: "`Skill`" },
  { term: "the `Agent` tool", row: "`Agent`" },
  { term: "subagent_type", row: "subagent_type" },
  { term: "run_in_background", row: "run_in_background" },
  { term: "readonly", row: "readonly" },
  { term: "isolation", row: "isolation" },
  { term: "general-purpose", row: "general-purpose" },
  { term: "pstack:poteto-agent", row: "poteto-agent" },
  { term: "pstack:comment-sicko", row: "comment-sicko" },
  { term: "plugin-dev", row: "plugin-dev" },
  { term: "CLAUDE.md", row: "CLAUDE.md" },
  { term: ".claude/skills", row: ".claude/skills" },
  { term: "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects", also: ["claude-project-dir.mjs"], row: "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" },
  { term: "`loop`", also: ["/loop"], row: "`loop`" },
  { term: "~/.claude/orchestrate", row: "orchestrate/" },
  { term: "mcp__", row: "mcp__" },
];

const MCP_DESKTOP_ONLY = "the skills name one `mcp__` tool, `mcp__ccd_turn__update_plan`, and only for the Claude desktop app";

// Per RUNTIMES row: `words` a mapping carries for a term in the runtime's own
// names, checked beside the term's row text, and `unmapped` terms its mapping
// has no row for, each with the reason. A row with no entry answers every term.
export const DECLARED = {
  Codex: {
    words: { "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects": "`claude-project-dir.mjs`" },
    unmapped: { mcp__: MCP_DESKTOP_ONLY },
  },
};

// Each term a row declares unmapped, as "<runtime>: <term>: <why>".
export const declaredUnmapped = () =>
  RUNTIMES.flatMap((runtime) =>
    Object.entries(DECLARED[runtime.name]?.unmapped ?? {}).map(([term, why]) => `${runtime.name}: ${term}: ${why}`),
  );

// Listed so each stays in view until the mapping gains a row for it.
for (const line of declaredUnmapped()) console.log(`unmapped: ${line}`);

for (const runtime of RUNTIMES) {
  const mapping = readFileSync(join(repoRoot, runtime.tools), "utf8");
  const { words = {}, unmapped = {} } = DECLARED[runtime.name] ?? {};
  describe(`${runtime.mapping} coverage`, () => {
    for (const { term, also = [], row } of TERMS) {
      if (Object.hasOwn(unmapped, term)) {
        // A declaration stays honest: once the mapping has the row, it goes.
        test(`${term} is declared unmapped on ${runtime.name}, and ${runtime.mapping} has no row for it`, () => {
          expect(unmapped[term].trim()).not.toBe("");
          expect(mapping).not.toContain(row);
        });
        continue;
      }
      const users = skillText.filter(([, text]) => [term, ...also].some((spelling) => text.includes(spelling))).map(([rel]) => rel);
      test(`${term} (${users.length} files) has a ${runtime.name} mapping`, () => {
        if (!users.length) return;
        expect(mapping).toContain(row);
        if (Object.hasOwn(words, term)) expect(mapping).toContain(words[term]);
      });
    }
  });
}

describe("declared mapping coverage", () => {
  test("every declaration names a RUNTIMES row and terms in the list", () => {
    const terms = TERMS.map(({ term }) => term);
    expect(Object.keys(DECLARED).filter((name) => !RUNTIMES.some((runtime) => runtime.name === name))).toEqual([]);
    for (const [name, { words = {}, unmapped = {}, ...rest }] of Object.entries(DECLARED)) {
      expect({ name, fields: Object.keys(rest) }).toEqual({ name, fields: [] });
      expect({ name, strays: [...Object.keys(words), ...Object.keys(unmapped)].filter((term) => !terms.includes(term)) }).toEqual({ name, strays: [] });
      expect({ name, both: Object.keys(words).filter((term) => Object.hasOwn(unmapped, term)) }).toEqual({ name, both: [] });
    }
  });

  // Adding one is a decision: it lands here by name.
  test("the unmapped terms are the ones listed here", () => {
    const pairs = RUNTIMES.flatMap((runtime) => Object.keys(DECLARED[runtime.name]?.unmapped ?? {}).map((term) => `${runtime.name}: ${term}`));
    expect(pairs).toEqual([
      "Codex: mcp__",
    ]);
  });
});
