# Contributing

Thanks for helping out. This repo is a **fork of a port**, not an original work: it forks [pstack-claude](https://github.com/michael-denyer/pstack-claude), whose `skills/` tree tracks [upstream pstack](https://github.com/cursor/plugins/tree/main/pstack). The fork owns provider routing (`run-role`, `orca-delegate`, the `provider` and `mode` fields in `models.json`, and the dispatch sentences in the fan-out skills). Everything else merges in from pstack-claude. Those facts shape most of what follows.

## Syncing from pstack-claude

```shell
git fetch upstream
git merge upstream/main
```

`upstream` is `https://github.com/michael-denyer/pstack-claude.git`. Resolve conflicts in favour of upstream except in the fork-owned files above; `tests/skill-rules.test.mjs` pins the fork's dispatch sentences so a merge that drops one fails. This fork ships only the Claude Code and Codex builds and drops pstack-claude's other runtime builds (Pi, GitHub Copilot, Muse, MiniMax Code, Antigravity, OMP, Kimi Code CLI, Grok Build, OpenCode 2, Vibe, DeepSeek Harness, and Freehand), whose sheet readers reject `model@provider` entries, so a merge keeps their files deleted: resolve each modify/delete conflict on them by keeping the deletion, delete their files when upstream adds new ones, keep only the `claude`, `codex`, `shared`, and `obligations` adapters under `tools/harnesses/`, and keep only the Codex row in `tools/runtimes.mjs`. It also keeps out `tools/check-tla.mjs`, its test, and the `tla-scheduler` CI job, which check the Pi scheduler model, `.github/CODEOWNERS`, which names upstream's maintainer, and upstream's Orca seats (`orca-seats.md` and its SessionStart pointer), which run-role's Orca entries replace. A merge also keeps two upstream tools out. The `open-pstack` installer (`installer/` and its npm release workflow) installs pstack-claude rather than this fork. Changelog fragments (`changes/`, `tools/release.mjs`, and its CI check) would fail this repository's releases, which edit `VERSION` and `CHANGES.md` directly as [Releasing](#releasing) describes. Then run the generator and the tests. The Cursor sync tool below still works and is how pstack-claude advances its own pin; run it here only when pstack-claude lags behind Cursor and you want to carry a change ahead of it.

[CONTEXT.md](CONTEXT.md) is the glossary for the terms below.

## The sync boundary

Upstream owns skill content. This port owns the Cursor-to-Claude-Code translation. It also carries named forks, each declared in [`tools/forks.json`](tools/forks.json) as a `port-feature` (Claude Code or Codex mechanics upstream cannot carry) or a `policy` (a workflow change the port chose to keep).

Both kinds of `SKILL.md` change land here. Upstream rarely merges pull requests from outside its own team, so this port does not ask you to land a change there first. Before changing a `SKILL.md`, work out which kind yours is:

- **Fixing the port.** A Cursor primitive that resolves wrong on Claude Code, a broken cross-reference, a stale model slug. Open a PR.
- **Changing what a skill does.** New steps, a different workflow, reworded guidance. Open a PR here too. The port keeps the change as a `policy` fork, and every later sync merges it three ways against upstream's new text. Keep the edit small and in one place, because a wide rewrite conflicts each time upstream touches the same lines, and someone has to settle the change again under time pressure.

Declare each file your change forks in `tools/forks.json` in the same PR, so the next sync knows it is deliberate and not drift. Set the entry's `upstream` field to `not-proposed`, or to the URL of an upstream PR or issue if you opened one.

Put new port behavior in a file of its own where you can, rather than in a file upstream owns. A port-only file never conflicts in a sync. `watch-pr/shipping.ts` and `watch-pr/landing.ts` are port-only, while the edits inside `watch-pr/policy.ts` and `watch-pr/github.ts` are forks that every sync touching those files has to settle again. The `watch-pr` forks already hold most of the port's forked lines, as `bun tools/sync.mjs pstack <pinned sha> --dry-run` prints.

Each substitution rule in [`tools/substitutions.json`](tools/substitutions.json) has a `rationale` field that gives its reason. If you add a rule, fill in its `rationale` in the same PR.

### Running a sync

```shell
bun tools/sync.mjs pstack <new-upstream-sha>
```

`tools/upstream.json` pins the current upstream SHA per component; `tools/substitutions.json` holds the mechanical Cursor-to-Claude rewrites and a denylist of Cursor-isms that need a rewritten sentence rather than a token swap. A rewrite matches a literal `pattern` or a `regex`, optionally only in files whose upstream-relative path matches `files`, and carries a literal `replacement` and a `rationale`; a denylist entry is a literal `token` or a `regex`. Rewrites run in order, each on the output of the ones before it, so a pattern goes above any shorter pattern it contains. The tool fails on a rule in the reverse order, on an unknown field, and on a rule without exactly one matcher. Match a shape, such as a backticked model slug, rather than one version of it, so an upstream model bump needs no new rule. When upstream rewords a sentence a rule matches, split the rule around the words that changed, so one set of rules reads both pins. `bun tools/sync.mjs --check-rules`, which CI runs, fails on each rule that matches no upstream file at the pinned SHAs. Delete such a rule. If upstream may bring its text back, add a denylist entry for that text instead, because the denylist fails the sync that reintroduces it. The tool fetches both upstream revisions with a fresh clone of the upstream remote on each run. To read an existing clone instead, set `PSTACK_UPSTREAM_CLONE` to its path. The tool clones it with `git clone --shared` into a scratch directory and writes nothing to it, so it must be a full clone, with no `--filter` and no `--depth`. A pinned or target commit missing from it, such as one that no upstream branch or tag reaches after a force-push, is fetched from the remote by its SHA. CI fetches upstream once with the job's token and sets this variable for every call, because GitHub answers anonymous clones with HTTP 429 when it rate-limits them. The tool derives each upstream file into its port form: the substitutions, then `deriveSkill` in `tools/generate.mjs`. It sets a skill's or plugin agent's `name` to its directory or file name, drops the Cursor-only `mode`, `icon`, `color`, `reminder`, and `is_background` keys, and drops `disable-model-invocation` (or swaps it for `user-invocable: false` on a `principle-*` leaf). Then it applies the generator's stamps, appending a `## Models` section where upstream has none. It writes files whose only local differences came from upstream (new files included), deletes files upstream removed that the port never edited in text or mode, and runs `git merge-file` on the rest: a file the port forked that upstream left alone (its text or only its mode) is counted as forked and left alone, non-overlapping edits are merged and written, and a real conflict is written with git's `<<<<<<< local`, `=======`, and `>>>>>>> upstream` markers and listed with its hunk count. A written file takes upstream's file mode, except that a merged or conflicted file keeps the port's mode when upstream left the mode alone. Mode here means what git records, executable or not. A write grants no permission that the file's own bits or your umask withhold. A new file is created through the umask. An existing file changes only when its mode has to, and then only in its execute bits, which are set where the file is readable or all cleared. An upstream change to the executable bit alone is written too. Symlinks, upstream's or the port's at an upstream path or at a directory above one, and files upstream deleted that the port had edited join the same conflicts list under their own reason. A deleted file the port had edited stays, and prints under the pinned summary as now port-only, so the changelog fragment can record that decision. The tool never follows or writes through a symlink on either side. An upstream link's target can sit outside the clone, and writing through a port link would change or create its target. A file that differs three ways cannot carry markers when upstream's or the port's copy is binary, so it fails the run with its path: replace it with upstream's version or add it to `exclude`, then rerun. A port path in the way of a file upstream writes also fails the run, before any write, with the port's path: a file where upstream has a directory, a directory where upstream has a file, or an entry spelled another way that the filesystem treats as the same name, as the default macOS filesystem does for case and Unicode normalisation. Rename or delete it, then rerun. Any denylist token in a written file, conflict markers included, fails the run with the file, line, and hint — add a substitution rule or rewrite the sentence, then rerun. A failed run writes nothing. The pin advances only on success, and a run with conflicts succeeds: the generator fails on any conflict-marker line under `plugins/pstack`, so resolve every hunk before you commit. Write the changelog fragment from the printed report, then run the generator and the tests as usual.

`--dry-run` reports without writing. The tool takes the component, the SHA, and `--dry-run`, or `--check-rules` alone, and any other argument exits 2 naming it, so a mistyped flag never runs a real sync. Passing the pinned SHA itself under `--dry-run` prints the ownership map. Every file under the forked count is one the port has forked, nothing is written or conflicted, and everything else syncs clean. Each forked file prints with its changed lines against the derived upstream text, largest first, above a total, and a fork that differs only in file mode prints `mode`. The `port-only` list names every file under the component's local path that no component carries upstream at its pin, excluded paths aside.

`tools/forks.json` declares every fork under its component, keyed by repo-relative path. Each entry has a `kind` (`port-feature` or `policy`), a one-sentence `why` naming the mechanism, the `since` release the fork first shipped in, and an `upstream` status: `not-proposed`, or the URL of the upstream PR or issue. The ownership map prints each fork's kind beside its count. A forked, merged, or conflicted path with no entry fails the run, dry runs included, and a real run then writes nothing. Add the entry in the PR that forks the file. An entry whose path is not forked or no longer exists fails a run at the pinned SHA, which is the CI check, and the run writes nothing. So does an upstream file the port deleted without adding it to `exclude`, since a sync to a new SHA would write it back. On a sync to a new SHA the same entry only warns, because upstream absorbed the fork in that run; delete the entry in the sync's PR.

When a clean merge matches the new upstream text and mode, the sync reports it as `updated`. Any existing fork declaration becomes stale in that same run, and removing the declaration does not block the update. A surviving port mode change still counts as a fork even when the text matches upstream.

## Before you open a PR

Install the root dependencies, then run the generator and the tests:

```shell
bun install --frozen-lockfile
bun tools/generate.mjs
bun test tests/
```

The root `package.json` declares `typebox` as a peer dependency, because the generator imports it. The root `bun.lock` pins `typebox` for the generator, which checks hook files against it.

The generator writes `VERSION` into the three plugin manifests and stamps model defaults from `plugins/pstack/models.json`. It writes the runtime sentence in the Platform Adaptation section of `skills/poteto-mode/SKILL.md` from `RUNTIMES` in `tools/runtimes.mjs`. It also owns the lines under the first heading of some files: the Codex preamble on each skill with a row in the Per-skill notes table of `skills/poteto-mode/references/codex-tools.md`, and the driver-skill line on the playbooks in `DRIVER_PLAYBOOKS`. Either line anywhere else fails the generator, so a skill gets the preamble by gaining a notes row. It validates each skill's `name` and `description`, and checks that the [slash-command table](docs/reference.md#slash-commands) has one row for each public skill.

It also copies the files in `PORTABLE_ASSETS` into the skills-only installation and removes stale generated files. It writes `agents/openai.yaml` into every `principle-*` leaf, which keeps the leaf out of Codex's implicit skill catalog, since Codex ignores `user-invocable`. `NOTICE-skills.md` supplies the notice included with those skills.

Each row of `RUNTIMES`, and `CLAUDE_CODE` beside them, also declares five obligations, and the generator fails when a row leaves one out or declares what the tree does not carry:

- `windowsHook` says how the session hook runs on Windows: `commandWindows`, `powershell`, `powershell-argv`, `polyglot`, `powershell-polyglot`, `module`, `none` with the reason, or `unknown` with the reason. The generator checks the declared form against the hook source the row names.
- `sheetReaders` lists each shipped file that reads `pstack-models.md` for the runtime, with either the test file whose `sheetCasesFor` loop runs it or the reason it is exempt. `tests/runtime-obligations.test.mjs` fails a shipped file that names the sheet and is no row's reader.
- `reflect` names the folder the runtime loads a project skill from, with the words of the mapping file that state it. A mapping file with no `reflect` row cannot state one, so its row declares the folder unknown.
- `sessionHookOff` says what the session hook does with `session hook: off` in the sheet: `keeps-roles` (drops only the mandate and keeps the sheet note and role lines), `silent`, `drops-mandate`, or `none` with the reason, and names the test file whose `sessionHookOffCases` call runs the hook, plus `windowsCases` where Windows runs it through a command of its own. A hook that injects the sheet's role lines must keep them with the hook off, so the cases fail `silent` and `drops-mandate` for a hook that takes anything from the sheet.
- `wakeUp` says, for each kind of session, whether it can wake itself after the turn ends: `able`, `unable`, or `unknown` with the reason. For mappings that maintain their own verdicts, each entry quotes the words that give the answer, and those words must sit on a line of the row's own mapping file that names `loop` or `ScheduleWakeup`; only `CLAUDE_CODE`, which has no mapping file, names the file it quotes. An `able` quote counts the session as able to wake itself, says the wake-up returns to the chat, or says the session schedules its own wake-up; an `unable` or `unknown` quote counts it as unable, so a runtime nothing establishes is held to the safe answer.

Codex stamps its Wake-up verdicts from `tools/harnesses/codex.mjs`. Its entries declare the conditions and evidence, and the mapping's loop row points to the table. The obligation checks that the table matches the adapter.

A runtime whose session hook is a command also needs an entry in `COMMAND_HOOKS` in `tests/session-hook-commands.mjs`, which says how the command starts and what text it should inject. If Windows runs a command of its own, it needs a starter in `RUNNERS` in `tests/session-hook-windows.test.mjs` too. The tests fail until both are there.

Declare a fact as unknown when nothing in the repository establishes it. Do not guess. `bun tools/generate.mjs --check` prints one `unknown:` line for each. `tests/session-hook-windows.test.mjs` and `tests/reflect-destinations.test.mjs` take their cases from the rows, so a new runtime gets them by gaining a row and, for the Windows ones, a starter. So does `tests/mapping-coverage.test.mjs`, which checks every row's mapping file for a row on each Claude term the skills name; a mapping with no row for a term declares why in that file, and the test prints each one as an `unmapped:` line. The test also reads each path below `.claude/` or `CLAUDE_CONFIG_DIR` that the skills' Markdown names. A new one fails until `TERMS` has it, so that each mapping needs a row, or `CLAUDE_ONLY` says why none does.

The generator rejects missing Markdown links, links outside the skills tree, and instructions to open unreachable files. It checks for stray model names, requires a matching `CHANGES.md` heading, and validates the Codex marketplace and Claude hook paths. It also enforces these rules:

- No `commands/` directory.
- No `disable-model-invocation` on a skill.
- Every `principle-*` leaf sets `user-invocable: false`.
- Plugin agents use their namespaced `pstack:<name>` names.

CI runs `bun tools/generate.mjs --check`, which writes nothing and fails naming each generated file that is stale, missing, or orphaned, so commit the generator's output. Run the same command locally to preview CI. It checks your working tree, not the commit, so a gitignored file such as `.DS_Store` in a generated directory fails only locally, and uncommitted regenerated output passes only locally. `.pre-commit-config.yaml` runs the same command before each commit once you run `prek install` (or `pre-commit install`) in your clone.

When adding a skill, include `name` and `description` in its frontmatter. Public skills also need a row in the slash-command table. The generator reports any skill missing a row or any row without a skill.

Change model defaults in `models.json`, never in a skill body. A role names a tier from `tiers` (`default`, `strongest`, `worker`, or `panel`), so moving a tier is one edit, and the `codex` block gives the Codex model for each tier. The fork adds `providers`, which names each provider that runs a model natively and the block that holds its tiers (the top-level `tiers` for `claude`, `codex` for `codex`) and a `mode` on every role. A `panel` role runs one entry per provider, the first of each provider's `panel` tier. `tools/fork.mjs` renders every entry as `model@provider` and stamps the run-role Roles table. The generator checks the configuration's structure as it loads it (`parseModels` in `tools/models.mjs`, with the fork's checks in `checkFork`) and fails naming the offending role, tier, or slug. `tests/models.test.mjs` proves each malformed shape is rejected and checks that skills name every role they use. A full `claude-*` ID, a backticked available name such as `` `fable` ``, or a Codex model ID outside a generated region fails the generator with its file and line.

`bun test tests/` covers the generator, the sync tool, the link validator, and `tests/invariants.test.mjs`, which builds fixture trees that must trip each layout invariant. One check is behavioral and lives in `tests/skill-collision-repro.sh`: it needs the `claude` CLI and API access and makes one haiku call to prove a user-typed `/plugin:name` reaches a skill with no `commands/` present. CI cannot run it, so run it locally at least once before a release.

`tests/runtime-schemas.test.mjs` checks each mapping's Tool actions table against the tools its runtime's own CLI sends the model. `tools/runtime-schema-probe.mjs` records those tools. It runs the CLI headless in a throwaway home against a loopback stub model that answers every request with `DONE`, under each of a few configurations it calls variants, and prints every tool with its parameters and enum values. It makes no model calls and needs no sign-in. The snapshots live in `tools/runtime-schemas/`, one per runtime. In the right-hand cell of each Tool actions row, each backticked name, such as `todo_write`, `todo_write()`, `in-progress` or `"pending"`, must be a tool in the snapshot, or a parameter or enum value of the nearest tool named before it. A backticked `name: value` must name a parameter of that tool, and a value its enum allows. Paths, dotted names, and commands with arguments are not checked. When the check cannot place a token that is not meant as a tool or parameter, such as a shell command or an environment variable, declare it in `tools/runtime-schemas/declared.json` with the runtime, the tool before it (or `null`), and the reason. When the token would be a mistake in other wording, add a `phrase` the cell must contain, so the exception covers only the wording you checked. The test fails an exception that no longer matches a token. A runtime with no snapshot needs an `unknown` reason there, and `bun tools/runtime-schemas.mjs` prints one `unknown:` line for each. When a runtime updates, or a mapping row names a tool its snapshot lacks, probe the version the mapping describes and commit the snapshot's diff. The Codex CLI is `codex` on the `PATH` or the one the ChatGPT desktop app bundles at `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`:

```shell
node tools/runtime-schema-probe.mjs codex "$(command -v codex)" > /tmp/codex.json && mv /tmp/codex.json tools/runtime-schemas/codex.json
```

A `variantClaims` entry names the Tool actions row and its exact right-hand cell. The checker verifies tool availability and arguments for the claimed variant. A `fallbackTool` names the alternative the row uses in the `absentIn` variants. New snapshots record schema differences between variants. Re-probe an older snapshot before adding a variant-specific argument claim for a tool shared across variants.

If you touched `skills/poteto-mode/scripts/`:

```shell
cd plugins/pstack/skills/poteto-mode/scripts
bun install --frozen-lockfile
bun run typecheck
bun test watch-pr
bunx prettier@3.6.2 --check .
```

The scripts use Prettier 3.6.2 at upstream's settings in `.prettierrc.json`, CI runs the same check, and `.prettierignore` names each file the check skips and why.

`ship-pr` has one check CI cannot run. `watch-pr/live-merge-safety.mjs` creates a private repository on your `gh` account, drives `ship-pr inspect` and `cancel-pending` against a stale head, a moved base, and a retargeted base, confirms GitHub refuses a merge at a stale SHA, merges the current head, and deletes the repository. The delete needs the `gh` token's `delete_repo` scope; when it fails, the script prints the command to delete the repository by hand. Run it from the same directory before a release that changes `watch-pr/`:

```shell
bun watch-pr/live-merge-safety.mjs --live-disposable
```

`watch-pr/replay.port.test.ts` replays GitHub's recorded answers for real pull request heads through the CLI and checks the verdict for each. `watch-pr/replay/heads.json` lists the heads, each with its expected verdict and the reasoning, set by hand from the `evidence` in its fixture. To refresh the fixtures, or after adding a head, run the recorder from the same directory. It reads GitHub through `gh`, passes on reads only, and exits 1 when a head has moved on or its verdict is no longer the expected one:

```shell
bun watch-pr/replay/record.ts
```

`tests/worktree-audit-census.test.mjs` builds one worktree for each state a worktree can be in, such as an edit to a skip-worktree file or a stopped rebase, and checks the audit's `DIRTY` cell and bucket for each. When you learn of a state it lacks, add a case, with the reason it is held or the reason it is safe.

If you touched a workflow, audit it before pushing:

```shell
uvx zizmor@1.33.1 --persona pedantic --min-severity low --collect default -- .
```

`--collect default` matches what CI scans. Pointing zizmor at `.github/workflows/` alone skips `dependabot.yml`, so the local run comes back clean on findings CI will fail on.

## Things that will fail CI

- **A `plugins/pstack/commands/` directory.** Claude Code renders commands and user-invocable skills in the same slash menu, so a trampoline paired with its skill duplicates every `/pstack:<name>` row ([#22](https://github.com/michael-denyer/pstack-claude/issues/22)). Remove the directory; each skill already serves its own slash command.
- **`disable-model-invocation` in a skill's frontmatter.** On a skill it makes the Skill tool refuse the invocation outright, which breaks the SessionStart mandate. The `principle-*` leaves use `user-invocable: false` instead.
- **Stale generated output.** The `Generated files current` job runs `bun tools/generate.mjs --check`, which fails naming each generated file to write or orphan to remove. Editing `VERSION` without regenerating, hand-editing a manifest's `version` field, or bumping without a matching `CHANGES.md` heading all land here. The same run validates `hooks/hooks.json` and the Codex hooks file `.codex-plugin/plugin.json` names: every `${CLAUDE_PLUGIN_ROOT}` path a command names must exist in the plugin.
- **An unresolved sync conflict.** `bun tools/generate.mjs` fails on any line under `plugins/pstack` that starts with seven `<`, `|`, `=`, or `>` followed by a space or the line end, and names the file and line. A sync writes the `<`, `=`, and `>` markers for every text conflict. A `|` line comes from a merge run by hand under a `diff3` conflict style.
- **A missing or escaping local Markdown link.** `tools/validate-skills.mjs` resolves bare, `./`, `../`, and reference-style targets against their Markdown file. Every local target must exist inside `plugins/pstack/skills`.
- **Prose naming a plugin file the install does not carry.** The same tool resolves every backticked relative path against its Markdown file and against the plugin root. A token that lands on a real file or directory outside `plugins/pstack/skills` (`agents/comment-sicko.md`, `../../hooks/hooks.json`) fails. Tokens that resolve to nothing (placeholders, slash commands, `plugins/pstack/models.json` maintainer notes) pass. A Markdown link is caught by the link check; this covers the backticked form that is not a link.
- **A shell script that fails shellcheck.** Every `.sh` file outside `node_modules` is linted at warning severity.
- **An action pinned to a tag.** Use the full 40-character commit SHA with a version comment. A mutable tag can be force-pushed into our runners.
- **A workflow file that fails `actionlint`.** Invalid YAML, a malformed expression, an unknown runner label, or a `needs:` pointing at a job that does not exist. Run `actionlint` from the repository root.
- **A Markdown correctness error.** Reversed link syntax, an empty link target, a missing image alt, a fragment link to a heading that is not there, or an undefined or unused reference definition. The rule set is deliberately correctness-only and lives in `.markdownlint-cli2.jsonc`. Run `npx --yes markdownlint-cli2@0.18.1 '**/*.md'`.
- **A broken relative link in any Markdown file.** The link job resolves file and fragment targets offline and never touches a remote URL, so external link rot cannot fail your PR. Run `lychee --offline --include-fragments --exclude-path node_modules --exclude-path .git '**/*.md'`.
- **A plugin-scanner score below 75.** The `HOL Plugin Scanner` job runs HOL's `plugin-scanner`, the check the [awesome-ai-plugins](https://github.com/hashgraph-online/awesome-ai-plugins) catalog runs before it lists a plugin, and fails when the score drops below 75. A finding alone does not fail the job. A missing `plugins/pstack/LICENSE` and a long placeholder `api_key` in a test each cost points before [#427](https://github.com/michael-denyer/pstack-claude/pull/427).

## Dependency updates

Dependabot keeps the pinned action SHAs current. The vendored scripts' one runtime dependency (`commander`) follows upstream's pin and moves with `tools/sync.mjs`; `osv-scanner` scans every `bun.lock` weekly, so a CVE still surfaces. The root `bun.lock` pins `typebox`, which the generator imports. If you bump it by hand, run `bun install` and commit the resulting `bun.lock` in the same change.

## Releasing

Plugin auto-update installs **by version number**, not by tracking `main`. A skill fix merged without a version bump is inert on every installed copy, because the updater sees the same version it already has and does nothing.

So: any PR that changes skill behavior either bumps the version itself or is followed by a release PR that does. The bump is three steps: edit the root `VERSION` file, add a `CHANGES.md` entry under a `## <version>` heading describing what changed and why, and run `bun tools/generate.mjs` to stamp the manifests. Forgetting any of the three fails CI. Run the full invariant script (including the behavioral leg) before merging.

## Commit and PR style

- Explain what changed and why. The diff already shows how.
- One concern per PR. A behavior fix and a refactor in the same diff are two separate reviews, and reviewing them together means doing neither properly.
- Claim only what you verified, and name the check. "52/52 bun tests pass" beats "tests pass"; "did not run the behavioral leg" beats silence.

## Reporting bugs

Include the pstack version, the Claude Code (or Codex) version, and the reproduction steps. [#22](https://github.com/michael-denyer/pstack-claude/issues/22) is the model to copy: it named versions, gave numbered steps, and included the experiment that isolated the cause.

Reproduce the bug on the latest release before you file it, because only that release receives fixes. The [bug report form](.github/ISSUE_TEMPLATE/bug_report.yml) asks for each of these fields. An issue filed through `gh` or the API skips the form, so give the same fields in the same order.
