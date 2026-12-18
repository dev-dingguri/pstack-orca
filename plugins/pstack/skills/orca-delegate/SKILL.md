---
name: orca-delegate
description: "Apply delegation policy and file delivery rules to supervised Orca workers. Use for explicit $orca-delegate calls, explicit supervised Orca worker requests, the run-role skill's cross-provider entries, or Orca coordinator-managed execution. Not for worktree creation with native subagents or full ownership handoffs."
---

# Orca Delegate

Check [run-role's agent-path rules](../run-role/SKILL.md#2-decide-the-path-per-dispatch) before loading Orca execution guides. Creating an Orca worktree and using subagents does not select this skill. Same-provider work uses native subagents unless the user explicitly selects an Orca worker or terminal agent. An existing Orca coordination contract still governs its assigned workers.

This skill defines delegation policy and file delivery. Read and follow the installed `orca-cli` skill to select the executable and the installed `orchestration` skill for execution, observation, completion accounting, and recovery. Locate them through the host's skill catalog; do not assume they are bundled with pstack. Follow those skills' guide-loading instructions, including any version-matched guides and conditional references they require. References to the built-in guide below mean the guide loaded through those skills. Do not maintain a separate command reference or lifecycle here. Use `orca-cli` for full ownership handoffs.

A bare request to review, implement, or diagnose does not invoke this skill. A request for an Orca subagent whose result the caller will collect is supervised delegation. The pstack `run-role` skill is such a caller: it supplies the provider, model, mode, and work location for every entry whose provider is not the host. Reading this skill to edit or discuss it does not start a worker.

## Caller and worker

For a standalone delegation, identify the target from the request and available state, use its current HEAD as the fixed point when applicable, and supervise one fresh worker. Honor the requested work location. If no provider is specified, a Claude Code caller uses Codex and a Codex caller uses Claude Code.

For coordinator-managed work, the caller supplies the work location, provider, fixed point, concurrency limit, access restrictions, and retention requirements. The caller owns scheduling, questions, and result acceptance. These choices override standalone defaults. Use user-selected model and reasoning effort first, then explicit calling-contract settings; leave unspecified values unset. Check requested settings against the launch receipt and disclose unsupported settings or provider substitutions under the caller's fallback policy.

When the caller supplies both model and effort, pass them as `--model` and `--effort` using the installed orchestration skill's launch procedure. Keep them in the contract as well; prompt text alone does not configure reasoning effort. If the receipt cannot confirm a setting, report it as unconfirmed rather than applied.

Give the worker the objective, authority boundaries, acceptance evidence, and context it cannot access. Let it choose discovery, implementation, and validation methods within that scope. Do not copy parent execution identifiers or lifecycle commands into the contract; the worker follows Orca's injected preamble. Delegation does not expand authority or concurrency limits. Do not concurrently edit source or mutate shared check resources while another worker or review uses them. This binds the caller too: while a worker runs in a worktree, including a `consult` worker, leave that worktree's source and shared check resources unchanged. Make needed edits after the worker settles or in a separate worktree.

Tell the worker in its contract that it starts no Orca workers and runs no `arena`, `interrogate`, or `thermos`, and that it puts the same limit in every native brief it writes. It may use its own provider's native subagents. When a step of its work needs another provider or one of those skills, it skips that step, records the skipped step in the result, and continues the rest of the work. Nobody could answer a nested worker's questions or failed start, and its completion messages would reach the wrong session.

Preserve the parent's poteto-mode state and role-specific instructions in the worker contract under [run-role's propagation policy](../run-role/SKILL.md#carry-poteto-mode-into-the-brief). Apply that policy to standalone delegations too. Before launch, read the contract back and check that it carries the state, the nesting limit, the applicable instructions, and worker-readable skill paths when required. A launch receipt confirms dispatch, not that the worker read or followed the skill.

## Communication language

Use English by default for agent-to-agent task specs, contracts, questions, replies, status updates, completion summaries, and internal result files. Include this rule in the worker contract so it applies in both directions. Use another language when explicitly requested or needed for the task, and preserve quoted source text. User-facing deliverables follow the user's requested language; a Korean user conversation alone does not change the language of internal coordination.

## Availability

Only a real worker start attempt decides whether a provider and its Orca launch path are available. Judge from that attempt and its launch receipt, not from indirect signals. `orca account list` reports the accounts registered with `orca account add`; that registration is not required to start a Codex or Claude Code worker, so an empty list is not evidence that the provider is unavailable. A version command, a missing configuration entry, or an absent account likewise establishes nothing.

Do not start a probe worker. Dispatch the real work and treat its start failure as the availability result.

Report the start outcome to the user in one line as soon as it is known, whether it succeeded or failed. On success, name the provider, launch path, and worker or task identifier from the receipt. On failure, give the attempted command and the error, then name the fallback or substitution and the resulting limits. Do not skip the line because the start succeeded, and do not report a provider as unavailable without this evidence.

## Submission check

Check the receipt immediately after `worker-start`, even on a nonzero exit. A `ready` worker has started even at stage `input_accepted`. Send nothing and skip the helper. Check submission when the receipt shows `outcome_unknown` with `turn_start_unobserved`. Never resend the prompt or send a second Enter. For a failed or revoked Dispatch, a remote worker, or a worker without a confirmed local terminal, follow the built-in recovery guide by Dispatch ID without terminal input.

For a supervised local Codex terminal, run [submit_codex.py](scripts/submit_codex.py) in the same shell step as the launch. Pass the selected executable, the receipt's exact IDs, and the original contract directory.

```sh
python -B <skill-directory>/scripts/submit_codex.py <orca-executable> <dispatch-id> <terminal-handle> <call-directory>
```

The helper polls `worker-show` for a turn, sends one bare Enter only if needed, then polls again. Keep its `codex-enter-<dispatch-id>.claim` file with the contract through recovery. If the helper fails or cannot run, report the start failure with both IDs. Inspect the Dispatch before recovery. Never follow the helper with a manual Enter.

For other local terminal agents, read the exact worker once with `worker-read`. If no turn has started, send one bare Enter with the selected executable's `terminal send --terminal <handle> --text "" --enter`. Continue under the built-in guide.

Codex supervised start, observed 2026-12-12 with Orca 1.4.256 and Codex CLI 0.173.0 on Windows over six `worker-start --agent codex` launches. Three reached `ready`. Three ended `outcome_unknown` with `turn_start_unobserved`; the read showed the prompt still in the composer, and the submission check's one Enter started the turn. All six finished with `worker_done`. `--worktree current` resolved to the coordinator's checkout instead of the caller's worktree twice, so pass `--worktree path:<worktree>`. The `agent_readiness` timeout seen on 2026-10-30 with Orca 1.4.243 and Codex CLI 0.160.0 did not recur.

## Modes and authority

- `consult`: No source or external-state changes. Allow designated result files, local scratch files, check outputs, caches, and required evidence outside the reviewed change, subject to the contract's access and storage restrictions.
- `execute`: Use when the original request or calling contract authorizes implementation, modification, or execution. Stay within that authorization, including for commits, pushes, PRs, deployment, and external messages. Honor existing approvals without asking again; the skill itself grants no additional authority.

Follow user-specified budgets, deadlines, and stopping conditions. This skill adds no warning interval or supervision time cap. Apart from the submission check above and native subagent collection below, waiting and recovery follow the current built-in guide. A user limit does not itself authorize stopping or releasing a worker.

## Delivery and results

Read [file-delivery.md](references/file-delivery.md) before preparing a contract. It defines storage, access checks, result transport, retention, and cleanup. For a standalone task, finalize the contract before `worker-start`; use the built-in guide's separate Task creation path only when the work requires it, such as dependency planning. Keep a concise, self-contained Task spec with target, objective, constraints, ownership, acceptance evidence, and the absolute contract path. Put detailed requirements only in the contract file.

As a native subagent, never run `orca orchestration check` or read the Run inbox. This applies if the host's subagent tool started you or your brief identifies you as a native subagent. Start every Orca worker through [Unsupervised launch](#unsupervised-launch), not `worker-start`. You share the session's terminal, so Orca would deliver a supervised worker's `worker_done` to the session, which would be woken for mail it has nothing to do with. Before launch, require a fresh result file even for a same-provider worker. Tell the worker in its contract to skip `ask` and follow [Questions without a reply](#questions-without-a-reply).

As the native subagent, use the result file in place of the completion message. Watch the result file and run `orca terminal wait --for tui-idle` on the worker's terminal until the file appears, the turn ends without it, or the terminal closes. Confirm an idle signal with a terminal read and keep waiting if the worker is still working. If the worker has no usable local terminal, watch the file and use `orca orchestration worker-show --dispatch <id>` and `orca orchestration worker-read --dispatch <id>` instead. Neither consumes mail. If the turn ends or the terminal closes without the file, report the missing result to the Run owner.

As the Run owner, follow [run-role's owner rule](../run-role/SKILL.md#steps) and, in a headless Claude Code session, its [rule to stay in the turn](../run-role/SKILL.md#6-collect). For your own dispatches, match each completion message to the expected Task and Dispatch. Follow the built-in guide for acknowledgment and terminal disposition, and the file-delivery reference for cleanup.

Read the complete result and verify it against the original request. Compare consultation claims with sources, or inspect execution changes and validation evidence. The caller accepts or rejects the work and handles questions within existing authority. Judge completeness from the required result content and evidence, plus the matched completion message when you own the Run. No report terminator is required. Follow the caller's response format and use the user's requested language for the final user-facing report. Disclose uncertainty, failed validation, or retained resources when they affect the outcome or subsequent work.

### Questions without a reply

Nobody answers the worker's questions, so the contract says how it handles them. It decides open questions within its assigned scope and records each decision in the result. [Delegation does not expand authority](#caller-and-worker), so it does not settle a question outside the caller's authority, such as product or requirement behavior, an interface it was not assigned, or anything the contract reserves for the user. It records that question in the result and stops that part of the work. A role whose job is to decide, such as an arena candidate choosing its design, still makes that decision.

## Unsupervised launch

Use this path for every worker a native subagent starts, and otherwise only when the user chooses it after a failed start, as run-role step 5 offers. It starts the agent through Orca's agent launch instead of `worker-start`, so Orca records no Task or Dispatch. The worker sends no heartbeat, `ask`, or `worker_done`, and the caller cannot answer its questions or release it through orchestration. Say in the start line that the worker runs unsupervised and why.

- After a failed start, release the failed Dispatch's terminal first, as its receipt names.
- Prepare the contract as [file-delivery.md](references/file-delivery.md) describes. With no Run, use a unique call ID such as `unsupervised-20261030T041200Z-<work-key>`.
- Keep the contract's result location, and replace its lifecycle instructions. The worker runs no `orchestration` command, writes the complete result to a draft file in the same folder as the result path and, as its last action, renames the draft to the result path in one step, so that the file's appearance marks completion. It then replies with a short summary and stops. The result needs no terminator line.
- Include [Questions without a reply](#questions-without-a-reply) in the contract.
- Launch with the installed `orca-cli` skill's `agent launch`. Pass the agent, `--model` and `--effort` when the caller supplies them, `--surface terminal`, `--worktree` when the work location is not the current worktree, and a short `--prompt` that names the absolute contract path. Write paths in `--prompt` with forward slashes. A `prompt.outcome` of `handed-to-terminal` or `journaled` means the brief arrived. The receipt does not echo the model or effort. Wait with `terminal wait --for tui-idle` and a short timeout, such as `--timeout-ms 15000`, then read the terminal once and confirm the model and effort from the agent's status line, or report the ones it shows when none was passed, before you report the start line. An empty composer in that read is not a failed delivery. Never resend the prompt.
- Start several workers one at a time, and confirm each start line before the next launch. When a start ends in a model-capacity error, or the agent stays without a reply at 0% context, do not type into it: input sent during a running turn joins that turn. Close that terminal and launch a fresh one with the same contract.
- Start the wait in the same turn as the launch. Report whichever comes first: the result file appears, the agent's turn ends without it (`terminal wait --for tui-idle`), or the terminal closes. Never wait on the file alone: that wait never ends when the agent stops without writing it. When the turn ends without the file, read the terminal once; if it still shows the agent working, the idle signal came early, so wait again; otherwise report that the worker stopped. Verify the result as for a supervised worker. Do not judge progress from the elapsed time in a screen read, which can lag.
- To send a follow-up after the agent's turn has ended, send it once with `terminal send --enter --wait-submit`. If no turn starts, send one bare Enter, as the submission check does. Never send the text again: a send that started no turn is submitted together with any resend, even when the composer looks empty.
- After accepting or rejecting the result, close the terminal with `terminal close`; it is not an orchestration resource, so the release rules do not apply. When a close returns `ok: false` or `tab_not_found`, check with `terminal list` that the terminal still exists and close it again. Stop when a close returns `ok: true` or the terminal is gone, and delete the contract directory only then, since no release receipt will come.

Launch delivery, observed twice on 2026-11-27 with Orca's `agent launch` and Codex CLI 0.170.0 on Windows. Right after the receipt showed `handed-to-terminal`, an immediate terminal read showed an empty composer, yet Codex submitted the prompt seconds later. A resend ran the prompt twice. A Windows path sent in `--prompt` from a POSIX shell lost the backslash before `.`, so `ALPDF5\.git` arrived as `ALPDF5.git`.

Worker handling, observed on 2026-11-30 with Orca 1.4.256 and Codex CLI 0.170.0 on Windows, over 21 unsupervised Codex workers, about a dozen running at once. One start sat in reconnect after `Selected model is at capacity`, and another stayed at `Working (30s)` with 0% context for several minutes; a fresh launch with the same contract started normally. A follow-up sent with `--wait-submit` returned only `input_accepted`, started no turn, and did not show in a screen read of the composer; a later bare Enter submitted it together with an earlier send that had not started a turn either. The first `terminal close` on a finished worker often returned `ok: false`, and a repeat returned `ok: true` with the process killed.

Wait and close, observed on 2026-12-09 with Orca 1.4.256 on Windows (Codex CLI version not recorded; 0.173.0 was installed on 2026-12-10). Twice a `terminal wait --for tui-idle` returned right after launch, before Codex started its turn, while Codex was still starting its MCP servers. The first `terminal close` sometimes answered `tab_not_found` instead of `ok: false`.
