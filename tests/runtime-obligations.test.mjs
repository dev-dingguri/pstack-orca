// Each row of tools/runtimes.mjs, and Claude Code beside them, declares how
// its session hook runs on Windows, which shipped files read the model sheet,
// where reflect copies a skill, what `session hook: off` does, and whether a
// session can wake itself after the turn ends.
// `bun tools/generate.mjs --check` runs obligationFaults over every row. These tests
// show the tree passes it, that it fails each way a row can leave a field out
// or declare what the tree does not carry, that every file reading the sheet
// is a declared reader whose test file runs the shared sheet cases, and that
// every file a row names for its session hook off cases runs them.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLAUDE_CODE } from "../tools/harnesses/claude.mjs";
import { obligationFaults, SESSION_HOOK_OFF_FORMS, WAKE_UP_ANSWERS, WINDOWS_HOOK_FORMS } from "../tools/harnesses/obligations.mjs";
import { declaredUnknowns, OBLIGED, registryFaults, RUNTIMES, runtimeById } from "../tools/runtimes.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN = "plugins/pstack";
const SHEET = "pstack-models.md";

// The tree as obligationFaults reads it. `over` replaces a file's text, or
// removes the file when its value is null.
const tree = (over = {}) => ({
  read: (file) => (file in over ? over[file] : readFileSync(join(root, file), "utf8")),
  exists: (file) => (file in over ? over[file] !== null : existsSync(join(root, file))),
});
const row = (name) => OBLIGED.find((subject) => subject.name === name);
const faultsOf = (name, change = {}, over = {}) => obligationFaults({ ...row(name), ...change }, tree(over));
const edited = (file, edit) => ({ [file]: edit(readFileSync(join(root, file), "utf8")) });

describe("declared obligations", () => {
  test("Claude Code is declared beside the rows, and is not one of them", () => {
    expect(OBLIGED[0]).toBe(CLAUDE_CODE);
    expect(OBLIGED.slice(1)).toEqual(RUNTIMES);
    expect(RUNTIMES.map((runtime) => runtime.name)).not.toContain("Claude Code");
  });

  test.each(OBLIGED.map((subject) => [subject.name]))("%s declares all five, and the tree carries what it declares", (name) => {
    expect(faultsOf(name)).toEqual([]);
  });

  test.each(OBLIGED.flatMap((subject) => ["id", "windowsHook", "sheetReaders", "reflect", "sessionHookOff", "wakeUp"].map((field) => [subject.name, field])))(
    "%s fails the check without %s",
    (name, field) => {
      const faults = faultsOf(name, { [field]: undefined });
      expect(faults).toHaveLength(1);
      expect(faults[0]).toStartWith(`${name}: ${field} must `);
    },
  );

  test("registry links every runtime id uniquely", () => {
    expect(registryFaults()).toEqual([]);
    for (const subject of OBLIGED) expect(runtimeById(subject.id)).toBe(subject);
    expect(registryFaults([OBLIGED[0], { ...OBLIGED[1], id: OBLIGED[0].id }])).toEqual([
      `duplicate runtime id "${OBLIGED[0].id}"`,
    ]);
  });

  // A fact nothing in this repository establishes is declared unknown, and
  // generate.mjs --check prints each one. Adding one is a decision: it lands
  // here by name.
  test("fails when a wakeUp entry is missing condition or evidence on a stampWakeUp runtime", () => {
    const codex = row("Codex");
    const stripped = codex.wakeUp.map((entry, i) => (i === 0 ? { when: entry.when, answer: entry.answer } : entry));
    expect(faultsOf("Codex", { wakeUp: stripped })).toEqual([
      `Codex: wakeUp (${codex.wakeUp[0].when}) must declare condition and evidence when stampWakeUp is enabled`,
    ]);
  });

  test("stamped wake-up verdicts must match the declared conditions", () => {
    const codex = row("Codex");
    const wakeUp = codex.wakeUp.map((entry, i) => i === 0 ? { ...entry, condition: "a changed condition" } : entry);
    expect(faultsOf("Codex", { wakeUp })).toEqual([
      expect.stringContaining("Wake-up verdicts are stale"),
    ]);
  });

  test("the unknowns are the ones listed here", () => {
    expect(declaredUnknowns().map((line) => line.split(": ").slice(0, 2).join(": "))).toEqual([
      "Claude Code: windowsHook",
    ]);
    expect(declaredUnknowns().filter((line) => line.split(": ").slice(2).join(": ").trim() === "")).toEqual([]);
  });
});

describe("a declared Windows hook form the hook source lacks", () => {
  const codexHooks = `${PLUGIN}/hooks/codex-hooks.json`;
  const claudeHooks = `${PLUGIN}/hooks/hooks.json`;
  const withoutField = (field) => (text) => JSON.stringify(JSON.parse(text), (key, value) => (key === field ? undefined : value));

  test.each([
    ["Codex", "commandWindows", edited(codexHooks, withoutField("commandWindows")), /^Codex: windowsHook declares "commandWindows", but .*codex-hooks\.json has no commandWindows for: /],
  ])("%s declares %s and fails when its hooks file drops it", (name, form, over, fault) => {
    expect(row(name).windowsHook.form).toBe(form);
    const faults = faultsOf(name, {}, over);
    expect(faults.length).toBeGreaterThan(0);
    for (const line of faults) expect(line).toMatch(fault);
  });

  test("every form that reads a hooks file has a case above, or is covered below", () => {
    expect(Object.keys(WINDOWS_HOOK_FORMS).sort()).toEqual(["commandWindows", "module", "none", "polyglot", "powershell", "powershell-argv", "powershell-polyglot", "unknown"]);
  });

  test.each([
    ["a form that is not one of the known forms", "Codex", { form: "bash" }, {}, /^Codex: windowsHook must declare a form, one of /],
    ["a hooks file other than the one the row's manifest names", "Codex", { form: "unknown", file: "hooks/hooks.json", why: "x" }, {}, /^Codex: windowsHook names hooks\/hooks\.json, not a hook source of Codex \(hooks\/codex-hooks\.json\)$/],
    ["no hook, where Claude Code loads one", "Claude Code", { form: "none", why: "x" }, {}, /^Claude Code: windowsHook declares "none", but Claude Code loads a hook from hooks\/hooks\.json$/],
  ])("fails %s", (_, name, windowsHook, over, fault) => {
    const faults = faultsOf(name, { windowsHook }, over);
    expect(faults.filter((line) => fault.test(line))).toHaveLength(1);
  });


  test("fails a row that names no hook source", () => {
    expect(faultsOf("Claude Code", { hookSources: undefined })).toEqual(["Claude Code: hookSources must list the files Claude Code loads a hook from, or [] for none"]);
  });

  // An unknown stays honest: once the hooks file gains a Windows form, the
  // row has to declare it.
  test("fails an unknown whose hooks file has since gained a Windows form", () => {
    const over = edited(claudeHooks, (text) => text.replace('"command":', '"commandWindows": "powershell -File x.ps1", "command":'));
    expect(over[claudeHooks]).toContain("commandWindows");
    for (const name of ["Claude Code"]) {
      expect(faultsOf(name, {}, over)).toEqual([
        `${name}: windowsHook declares "unknown", but ${claudeHooks} carries a Windows form, so its Windows hook is no longer unknown`,
      ]);
    }
  });
});

describe("a declared sheet reader or reflect folder the tree does not carry", () => {
  const sh = `${PLUGIN}/hooks/session-start.sh`;
  const helper = `${PLUGIN}/skills/setup-pstack/scripts/read-sheet.sh`;
  const cases = "tests/session-hook.test.mjs";

  test.each([
    ["an empty reader list", [], /sheetReaders must list each file that reads pstack-models\.md, or give \{ none: <why> \}$/],
    ["no readers, without the reason", { none: " " }, /sheetReaders must list each file/],
    ["a reader file that does not exist", [{ file: `${PLUGIN}/hooks/gone.sh`, cases }], /sheetReaders reader .*gone\.sh does not exist$/],
    ["a reader with neither cases nor an exemption", [{ file: sh }], /needs either cases, the test file that runs sheetCases against it, or an exempt reason$/],
    ["a reader with both cases and an exemption", [{ file: sh, cases, exempt: "x" }], /needs either cases, the test file that runs sheetCases against it, or an exempt reason$/],
    ["an exemption with no reason", [{ file: sh, exempt: " " }], /has an empty exempt reason$/],
    ["a cases file that does not exist", [{ file: sh, cases: "tests/gone.test.mjs" }], /names tests\/gone\.test\.mjs, which does not exist$/],
    ["a helper the reader never names", [{ file: sh, through: [`${PLUGIN}/hooks/session-start.ps1`], cases }], /never names session-start\.ps1$/],
    ["a helper that does not exist", [{ file: sh, through: [`${PLUGIN}/hooks/gone.awk`], cases }], /reads through .*gone\.awk, which does not exist$/],
  ])("fails %s", (_, sheetReaders, fault) => {
    const faults = faultsOf("Codex", { sheetReaders });
    expect(faults.filter((line) => fault.test(line))).toHaveLength(1);
    expect(faults.every((line) => line.startsWith("Codex: sheetReaders "))).toBe(true);
  });

  test("the declared helper is one the reader names", () => {
    expect(readFileSync(join(root, sh), "utf8")).toContain("read-sheet.sh");
    expect(existsSync(join(root, helper))).toBe(true);
  });

  test.each([
    ["both a folder and an unknown", { folder: "`.agents/skills/`", stated: "x `.agents/skills/`", unknown: "x" }, /^Codex: reflect must declare \{ folder, stated \}, or \{ unknown: <why> \}$/],
    ["an unknown with no reason", { unknown: " " }, /^Codex: reflect has an empty unknown reason$/],
    ["a folder with no words from the mapping", { folder: "`.agents/skills/`" }, /^Codex: reflect stated must quote the words of .*codex-tools\.md that name `\.agents\/skills\/`$/],
    ["words that do not name the folder", { folder: "`.codex/skills/`", stated: "the repository's `.agents/skills/<skill>/` for a project copy" }, /^Codex: reflect stated must quote the words of /],
    ["words the mapping does not say", { folder: "`.codex/skills/`", stated: "Codex loads `.codex/skills/` in the repository" }, /^Codex: reflect .*codex-tools\.md does not say "Codex loads `\.codex\/skills\/` in the repository"$/],
  ])("fails %s", (_, reflect, fault) => {
    expect(faultsOf("Codex", { reflect })).toEqual([expect.stringMatching(fault)]);
  });

});

describe("a declared session hook off form the tree does not carry", () => {
  const cases = "tests/session-hook-off.test.mjs";
  const windowsCases = "tests/session-hook-windows.test.mjs";

  test("the forms are the ones listed here", () => {
    expect(Object.keys(SESSION_HOOK_OFF_FORMS)).toEqual(["keeps-roles", "silent", "drops-mandate", "none"]);
  });

  test.each([
    ["a form that is not one of the known forms", "Codex", { form: "quiet", cases }, /^Codex: sessionHookOff must declare a form, one of keeps-roles, silent, drops-mandate, none$/],
    ["no hook, where the runtime has one", "Codex", { form: "none", why: "x" }, /^Codex: sessionHookOff declares "none", but windowsHook declares a "commandWindows" hook$/],
    ["one file as both cases and Windows cases", "Codex", { form: "silent", cases, windowsCases: cases }, /^Codex: sessionHookOff names one file as both cases and windowsCases, so one set of cases stands for two commands$/],
  ])("fails %s", (_, name, sessionHookOff, fault) => {
    expect(faultsOf(name, { sessionHookOff })).toEqual([expect.stringMatching(fault)]);
  });

  test("no hook is declared where windowsHook declares none, and only there", () => {
    const none = (field) => OBLIGED.filter((subject) => subject[field].form === "none").map((subject) => subject.name);
    expect(none("sessionHookOff")).toEqual([]);
    expect(none("sessionHookOff")).toEqual(none("windowsHook"));
  });

  // sessionHookOffCases throws for a runtime that does not name the file. This
  // is the other direction: each file a row names runs the cases for every row
  // that names it, which the file checks against sessionHookOffIn.
  const named = [...new Set(OBLIGED.flatMap(({ sessionHookOff: off }) => [off.cases, off.windowsCases].filter(Boolean)))];
  test.each(named)("%s runs the session hook off cases", (tests) => {
    const text = readFileSync(join(root, tests), "utf8");
    expect(text).toContain(`const TESTS = "${tests}";`);
    expect(text).toContain("sessionHookOffCases(runtime, TESTS, config)");
    expect(text).toContain("toEqual(sessionHookOffIn(TESTS).sort())");
  });
});

describe("a declared wake-up answer", () => {
  test("the answers are the ones listed here", () => {
    expect(Object.keys(WAKE_UP_ANSWERS)).toEqual(["able", "unable", "unknown"]);
  });
});

// Every shipped file that names the model sheet is a reader some row declares.
// Markdown is prose an agent reads, and a test file ships no behaviour. A
// reader that never spells the sheet's name (it takes the path from a declared
// reader, as pi/prompt.ts takes Pi's from pi/config.ts) is out of this scan's
// reach.
function shippedFilesNaming(needle, dir = PLUGIN) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : shippedFilesNaming(needle, path);
    if (!entry.isFile() || /\.md$|\.test\.[cm]?[jt]s$/.test(entry.name)) return [];
    return readFileSync(join(root, path)).includes(needle) ? [path] : [];
  });
}

describe("sheet reader enrolment", () => {
  const declared = OBLIGED.flatMap((subject) => (Array.isArray(subject.sheetReaders) ? subject.sheetReaders.map((reader) => ({ runtime: subject.name, ...reader })) : []));
  const declaredFiles = [...new Set(declared.map((reader) => reader.file))].sort();

  test("every shipped file that names pstack-models.md is a declared reader", () => {
    expect(shippedFilesNaming(SHEET).sort()).toEqual(declaredFiles);
  });

  test("a row with no reader says why, and names none", () => {
    const none = OBLIGED.filter((subject) => !Array.isArray(subject.sheetReaders));
    expect(none.map((subject) => subject.name)).toEqual([]);
    expect(none.filter((subject) => !subject.sheetReaders.none.trim())).toEqual([]);
  });

  test("the exempt readers are the ones listed here, each with its reason", () => {
    const exempt = declared.filter((reader) => reader.exempt !== undefined);
    expect(exempt.map((reader) => `${reader.runtime}: ${reader.file}`)).toEqual([]);
    // An exemption points at the test file that covers the reader another way.
    for (const reader of exempt) {
      const [covering] = reader.exempt.match(/tests\/[\w./-]+\.test\.mjs/) ?? [];
      expect({ reader: reader.file, covered: covering !== undefined && existsSync(join(root, covering)) }).toEqual({ reader: reader.file, covered: true });
    }
  });

  // sheetCasesFor throws for a pair no row declares. This is the other
  // direction: the test file a reader names asks for that reader's cases. A
  // file that takes its pairs from the rows (sheetReadersIn) asks for every
  // one of them. Any other file names the runtime and the reader in the call.
  const enrolled = declared.flatMap((reader) => [reader.cases, reader.windowsCases].filter(Boolean).map((tests) => [reader.runtime, reader.file, tests]));
  test.each(enrolled)("%s: %s runs the sheet cases in %s", (runtime, file, tests) => {
    const text = readFileSync(join(root, tests), "utf8");
    expect(text).toContain("sheetCasesFor(");
    if (/\bsheetReadersIn\(/.test(text)) return;
    expect(text).toContain(`sheetCasesFor("${runtime}", "${file}", "${tests}")`);
  });

  test("no test file runs the shared sheet cases outside sheetCasesFor", () => {
    const strays = readdirSync(join(root, "tests"), { recursive: true })
      .map((name) => `tests/${String(name).replaceAll("\\", "/")}`)
      .filter((file) => /\.test\.mjs$/.test(file) && file !== "tests/runtime-obligations.test.mjs")
      .filter((file) => /\bsheetCases\b/.test(readFileSync(join(root, file), "utf8")));
    expect(strays).toEqual([]);
  });
});
