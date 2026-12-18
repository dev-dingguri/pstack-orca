---
name: run-role
description: "Dispatch one pstack role to its configured model entries: natively when an entry's provider is the host, as a supervised Orca worker otherwise. Use for /run-role, or whenever a pstack skill says to run a role."
---

# Run role

On Codex, read the [platform mapping](../poteto-mode/references/codex-tools.md), including its per-skill notes, before following this skill.

Every pstack skill that fans work out names a role (`arena runners`, `interrogate reviewers`, `swarm workers`). This skill turns a role into running agents. It is the one place that decides native subagent versus Orca worker. The calling skill owns the prompts, the review of results, and the authority the workers act under; this skill adds none.

## Inputs

The calling skill hands over a list of dispatches. Each dispatch is one agent to run and names:

- The role label, exactly as it appears in the [Roles](#roles) table.
- The entry to run it on, chosen by the caller from the role's resolved entries (step 1). A caller may repeat one entry (`swarm` runs N workers on the one `swarm workers` entry), map entries one to one (an adversary per `interrogate reviewers` entry), or pick a single entry (arena's cross-judge).
- The brief: the task, file pointers rather than inlined context, and what to report. The calling skill writes it. Where the caller assigns an output location per agent (arena candidates, interrogate adversaries, swarm workers), the brief names it.
- Whether the caller is following poteto-mode for this task. Reading the skill to discuss or edit it does not activate it.
- The reasoning effort the caller chose for the job, if any, as poteto-mode's Match the model to the job rule sets it.

## Steps

Include `You are a native subagent.` in every native brief. A native subagent inherits the session's Orca terminal handle. Only the session owns the Run. As the Run owner, acknowledge `worker_done` and any other message for a dispatch you did not start yourself without relaying it. Leave that dispatch's files to the caller.

### Carry poteto-mode into the brief

State `Parent poteto-mode: active` or `Parent poteto-mode: inactive` in every Orca contract. Native subagents get the mode the way the calling skill already briefs them. Resolve this from the caller's instructions, not from the provider, model, or presence of an installed skill. Do not rely on conversation inheritance or a session-start hook.

When active, include instructions appropriate to the assigned work:

- Implementation and modification workers: read the [poteto-mode skill](../poteto-mode/SKILL.md) in full before working and follow it within the assigned scope.
- Reviewers, investigators, explorers, judges, and designers: follow the assigned role's skill and prompt. The parent's active mode does not require the full poteto-mode playbook or additional delegation for this role.

Use the assigned work to choose these instructions, not `consult` or `execute` alone. Include a skill path the worker can read, resolving its installed copy or transferring required skill files through orca-delegate's file-delivery procedure. Preserve the assigned authority, output requirements, and delegation limits, including orca-delegate's [nesting limit](../orca-delegate/SKILL.md#caller-and-worker).

When inactive, do not add a poteto-mode activation instruction. This records the parent's state without disabling instructions that independently apply to the worker.

### 1. Resolve the entries

Read the role line from the runtime's override sheet, the host sheet (`<config>/pstack-models.md` on Claude Code, `<codex-home>/pstack-models.md` on Codex, as the setup skill resolves them). Without a line, use the default entries in the [Roles](#roles) table. For a role on the `default`, `strongest`, or `worker` tier, substitute the host provider's model for that tier only when that provider has a row in the Providers table. If no native provider is known or no row exists, keep the Roles table entries and route them through Orca as step 2 prescribes.

An explicit model or agent-count request for this invocation takes precedence over the sheet. Keep the role's mode unchanged. A `panel` role runs one agent per entry, so the panel length sets the count; more agents need an explicit request or a longer override list. A pool is the exception, see below.

Aliases inherit the actual parent model.

Resolve each dispatch's effort in this order: an effort the user explicitly requests for this invocation, the effort the caller chose for the job, the entry's effort suffix, the sheet's `default effort` line, then `session`. `session` sets no effort, so the dispatch keeps the runtime's setting.

The host sheet decides the panel: which roles fan out, how many agents run, and which providers sit in it. A dispatch whose provider is not the host takes its model and effort from that provider's own sheet. Find that sheet at the path the setup skill's [runtime table](../setup-pstack/references/runtimes.md) gives for that provider's runtime. Read the same role line there and use its entry of that provider. That entry's effort suffix and that sheet's `default effort` line take the place of the host sheet's in the effort order above. Use the host sheet's entry when that sheet, that role line, or an entry of that provider is missing. When that line has more than one entry of that provider, it is ambiguous: use the host sheet's entry and say so in the result. When a caller gives a role to a provider its host line has no entry for, such as a Claude Code session handing a bug fix to Codex, use that provider's sheet line for the role the same way. Without one there, use that provider's default for the role: its Roles table entry, or else its model for the role's tier in the Providers table. The rule runs both ways: a Codex session that dispatches a Claude entry reads the Claude Code sheet.

Each entry is one of the following, optionally followed by a space and an effort level (`opus@claude @xhigh`). Strip the level before reading the entry.

- `model@provider`, a model and the provider that runs it natively. A Claude model is a family name, such as Opus or Fable, written in lowercase. An older sheet may name a full `claude-*` ID; run it as its family name and report the entry as unconfirmed.
- A bare model. Look its provider up in the setup skill's Models section. A bare model listed nowhere has no provider; stop and ask the user which provider runs it (`AskUserQuestion` on Claude Code, a plain question on Codex), then continue.
- `inherit-parent` or `auto`. The entry runs natively on the parent session's model; omit `model` on the call.

A model family is a provider. Two entries are in different families only when their providers differ; another tier or effort of the same provider is the same family and counts as reduced diversity, which the result must say. Resolve an alias to the actual model before comparing providers. Where a skill says "different model family", it means this rule.

A role whose label ends in `pool` is a candidate list, not a fan-out, and an override line for it is still a candidate list whose length sets no count. The calling skill names the comparison target (arena compares with the parent, the trail review with the model that did the work) and selects exactly one entry whose provider differs from that target. When every configured entry shares the target's provider, select one entry and say in the result that diversity was reduced.

### 2. Decide the path per dispatch

The host provider is `claude` on Claude Code and `codex` on Codex. On another runtime no native provider is known: aliases run natively, and every real entry goes through Orca.

Choose the agent path separately from worktree management, before loading Orca execution guides. A request to create an Orca worktree and use subagents selects Orca for the checkout only. It does not request a terminal agent, a supervised Orca worker, or a full ownership handoff.

For a same-provider dispatch, use the native path below even inside an Orca-managed worktree. Reuse an existing requested checkout. When a new checkout is requested, use the installed orca-cli skill to create it without agent-launch flags. Put the checkout's absolute path in the native brief. Tell the worker to perform file operations and shell commands in that checkout; do not assume its initial working directory changed. Do not launch a TUI or load orchestration merely because orca-cli was used. Apply the Orca guide's handoff and agent-first launch instructions only after selecting that execution path here. If native execution cannot access the checkout, report that limitation instead of silently changing the agent path.

An explicit request for a terminal agent, supervised Orca worker, or full ownership handoff overrides the same-provider default. Follow orca-delegate for supervised workers and orca-cli for full handoffs. Mere mention of Orca, another worktree, or subagents is not that override.

- Provider equals the host: native. On Claude Code, one `Agent` call with `run_in_background: true` (`false` in a headless session, as step 6 says), `model` set to the entry's family name, `effort` set to the resolved effort, and the `subagent_type` the calling skill prescribes. On Codex, one `spawn_agent` with the entry's model. Pass `model` and `reasoning_effort` only when the exposed `spawn_agent` schema has each field, as the [Codex mapping](../poteto-mode/references/codex-tools.md) says, and report a missing field instead of claiming that setting.

The `Agent` tool's `model` accepts only a family name and rejects a full model ID. The family name selects that family's current model. The `Agent` tool has no `readonly` parameter; drop a prescribed `readonly` and state step 3's `consult` limit in the brief instead.
- Provider differs from the host: an Orca worker. Under orca-delegate's [nesting limit](../orca-delegate/SKILL.md#caller-and-worker), carried in a contract or a native brief, record the dispatch as skipped in the result instead of launching it. Otherwise read the bundled [orca-delegate skill](../orca-delegate/SKILL.md) and its [file delivery reference](../orca-delegate/references/file-delivery.md), then follow them with the provider from the entry, the model as the user-selected model, the mode from the [Roles](#roles) table, and the work location and result location from step 3. The contract carries the brief. A native subagent runs every Orca entry through orca-delegate's [Unsupervised launch](../orca-delegate/SKILL.md#unsupervised-launch), so the session gets no completion mail for it. A Codex entry also runs that way while that section lists a known Codex start failure.

Pass the resolved effort through the native tool's effort parameter (`effort` on Claude Code's `Agent`, `reasoning_effort` on Codex's `spawn_agent`) or Orca's `--effort` together with `--model`. On Codex, use a fresh task with `fork_turns: "none"` when selecting model or effort explicitly, and provide the brief and required file paths. Do not invent native tool parameters or treat prompt wording as an effort setting. If the native tool cannot set effort, disclose that it inherits the runtime setting; do not switch transports solely to force it. For Orca, verify requested model and effort against the launch receipt. Report unsupported or unconfirmed settings without claiming they took effect; a rejected launch follows step 5.

Never substitute a native model for a cross-provider entry on your own, and never start a probe worker. Only a real start decides availability.

### 3. Mode, work location, and result location

- `consult`: the worker changes no source and no external state. It writes only to its result location. Reviewers, investigators, explorers, judges, and design sketches run this way.
- `execute`: the worker may change source within the authorization the calling skill already holds, in the worktree the brief assigns. When the caller assigns no worktree, the worker uses the current one. It commits only on that worktree's branch. Merging into another branch, pushing, and opening a PR stay with the caller unless the calling contract authorizes them.

The result location is the output location the brief names when the caller assigns one. Otherwise this skill names it: `result.md` inside the call directory that orca-delegate's contract helper creates for the dispatch. Write that path into the contract, and state in the contract that its result-file permission overrides any "do not write files" line in a prompt template the brief carries verbatim.

While any Orca worker, `consult` included, runs in the current worktree, leave that worktree's source and shared check resources unchanged until it settles; make edits afterwards or in another worktree.

### 4. Prepare and launch

Prepare every Orca dispatch first: reserve its call directory, write its contract, and read the contract back. Then launch the whole role in one message: every native call and every Orca start side by side. For supervised Codex launches, run the [submission check](../orca-delegate/SKILL.md#submission-check) before reporting success. Treat a failed check as a failed start under step 5. For other Orca launches, follow orca-delegate's submission check or its unsupervised terminal read. Report one line as soon as the start outcome is known: the provider, launch path, and worker or task identifier on success; the attempted command and the error on failure.

### 5. An Orca start that fails

In a headless Claude Code session, do not ask: step 6 drops the dispatch.

The other dispatches keep running; do not stop them. For the failed one, do not retry silently and do not fall back. Report the attempted command and the error, then ask the user to choose one of:

- Retry the start.
- Run this dispatch natively on the host provider's `default` model from the Providers table, noting in the result that diversity was reduced.
- Drop the dispatch and continue with the rest, noting the dropout.
- Run this dispatch unsupervised through Orca's agent launch, as orca-delegate's [Unsupervised launch](../orca-delegate/SKILL.md#unsupervised-launch) describes. It keeps the entry's provider and model but has no completion report and cannot take questions.

When the error matches a known start failure in that section, say so and leave the retry out.

Wait for the answer before the calling skill synthesizes, judges, or ships anything that depends on that dispatch.

### 6. Collect

In a headless Claude Code session, an ended turn emits a result that the caller may read as final. Claude Code sets `CLAUDE_CODE_ENTRYPOINT` to `sdk-cli` for `claude -p` and to another `sdk-` value under the Agent SDK, so check that variable with a shell command before you launch. In such a session, launch native calls with `run_in_background: false`, side by side in one message, so they still run at the same time. Stay in the turn until every Orca dispatch settles too, waiting in short foreground waits with the orchestration guide's blocking `check` wait, or for an unsupervised launch the wait orca-delegate prescribes. Nobody can answer step 5 there, so a failed start counts as dropped: report the attempted command and the error, and note the dropout so the calling skill does not treat the role as having run. If no blocking wait is available, report the pending dispatches and withhold every conclusion that depends on them.

Native results arrive in the call's response. For Orca workers, follow [Delivery and results](../orca-delegate/SKILL.md#delivery-and-results) for your role as native subagent or Run owner. For an unsupervised launch, the result file replaces the completion message. Hand the calling skill every result labelled by its entry so verdicts and synthesis notes can name the model and provider.

## Roles

Stamped from `plugins/pstack/models.json` (edit there, rerun `tools/generate.mjs`). A matching role line in the override sheet replaces the default entries; the mode is fixed per role. The default entries of a role on the `default`, `strongest`, or `worker` tier are the `claude` host's. Without a sheet line, substitute the host provider's model for the role's tier only when that provider has a row in the Providers table. If no native provider is known or no row exists, keep the Roles table entries and route them through Orca. A `panel` role keeps its mixed default on every host and runs one agent per entry, except a pool (`arena cross-judge pool`, `trail reviewer pool`), from which the calling skill selects one entry per dispatch under the pool rule in step 1.

| Role | Skill | Mode | Tier | Default entries |
| --- | --- | --- | --- | --- |
| feature, refactoring | poteto-mode | execute | default | `opus@claude` |
| bug-fix | poteto-mode | execute | default | `opus@claude` |
| perf-issue | poteto-mode | execute | default | `opus@claude` |
| hillclimb | poteto-mode | execute | default | `opus@claude` |
| judgment and prose | poteto-mode | consult | default | `opus@claude` |
| strongest judgment | poteto-mode | execute | strongest | `fable@claude` |
| arena runners | arena | execute | panel | `opus@claude`, `gpt-6.2-astra@codex` |
| arena cross-judge pool | arena | consult | panel | `opus@claude`, `gpt-6.2-astra@codex` |
| swarm workers | swarm | execute | default | `opus@claude` |
| interrogate reviewers | interrogate | consult | panel | `opus@claude`, `gpt-6.2-astra@codex` |
| thermos reviewers | thermos | consult | default | `opus@claude` |
| no-comments reviewer | no-comments | consult | default | `opus@claude` |
| trail reviewer pool | show-me-your-work | consult | panel | `opus@claude`, `gpt-6.2-astra@codex` |

### Providers

| Provider | Native host | `default` | `strongest` | `worker` |
| --- | --- | --- | --- | --- |
| `claude` | Claude Code | `opus@claude` | `fable@claude` | `sonnet@claude` |
| `codex` | Codex | `gpt-6.2-sol@codex` | `gpt-6.2-astra@codex` | `gpt-6.2-sol@codex` |
