# workflow-supervisor

<!-- OpenCode brand guidelines: https://opencode.ai/brand -->
<a href="https://opencode.ai"><picture><source media="(prefers-color-scheme: dark)" srcset="https://opencode.ai/brand/badges/opencode-built-with-a-dark-20.svg"><img alt="Built with OpenCode" src="https://opencode.ai/brand/badges/opencode-built-with-a-light-20.svg" height="20"></picture></a>
<a href="https://opencode.ai"><picture><source media="(prefers-color-scheme: dark)" srcset="https://opencode.ai/brand/badges/opencode-works-with-a-dark-20.svg"><img alt="Works with OpenCode" src="https://opencode.ai/brand/badges/opencode-works-with-a-light-20.svg" height="20"></picture></a>

Independent-reviewer supervision for coding-agent workflows: per-turn checkpoints, badge verdicts, opt-in steering and gates.

> [!WARNING]
> **Under active development — not usable yet.** This repository is a
> build in progress: APIs, policy schema and state layout change without
> migration paths, install steps are manual and version-coupled to one
> host build, and live validation is still underway. Nothing here is
> released or supported. Watch the repository rather than installing it;
> this notice will change to name exactly what works when any of it is
> dogfood-able by someone other than the author.

- Every completed turn in an enabled project gets an automatic checkpoint, judged by a fresh-context reviewer against the project's agreed contract — never by the builder's own summary.
- The verdict (`clean`, `concerns`, `insufficient`, `supports`) sticks on the footer badge with the checkpoint id; full reports live under `.opencode/workflow-state/checkpoints/`.
- `advisory` observes and reports (with a workflow definition, transition rules are evaluated and recorded non-enforcing); `steer` adds finding delivery and wakes idle sessions; `enforce` refuses transitions that fail a rule or scope check. Locks deny writes in every mode.
- Global install, per-project opt-in: the plugin is inert where no `.opencode/workflow.jsonc` exists.

## Layout

- `src/plugins/workflow-supervisor/` — the plugin (server, TUI, RPC); its `README.md` covers semantics.
- `src/agents/workflow-reviewer.md` — the reviewer agent: read-only, evidence-bound, advisory only.
- `src/commands/workflow-review.md` — manual `/workflow-review` trigger.
- `docs/glossary.md` — the project's vocabulary: one meaning per term, words to avoid.
- `docs/phase-ratchet/` — design history: phases, amendments, challenges, gap audit.

## Install (global)

In `~/.config/opencode/opencode.jsonc`, point `plugins` at this checkout:

```jsonc
{
  "plugins": [
    "/Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor"
  ]
}
```

Until the plugin registers them itself, install the companions by hand: copy `src/agents/workflow-reviewer.md` to the global `agents/` dir and `src/commands/workflow-review.md` to the global `commands/` dir. The workflow policy/state fence is config, not code — keep the `.opencode/workflow.jsonc` and `.opencode/workflow-state/**` deny rules in global config. Load exactly one copy of the plugin: remove the old `opencode-config` source once this one is live.

## Enable per project

Add `.opencode/workflow.jsonc` at the repository root:

```jsonc
{
  "enabled": true,
  "mode": "advisory", // off | advisory | steer | enforce
  "workflow": "tdd",
  "version": 1,
  "contract": "docs/contract.md"
}
```

Missing policy, `enabled: false`, or `mode: "off"` is inert.

## Using it

- `/ws` — supervision panel: recent checkpoints, verdicts, steering deliveries.
- `/ws-start` — start a workflow instance in this project (the policy's `workflow` must resolve to a definition).
- `/ws-transition <stage>` — request a transition: the gate evaluates scope, locks, the declared rules (including the pinned test command), review and approval, then grants cleanly, parks for your grant, or denies.
- `/ws-review` — request a review of the current session now; never spends a prompt, report-only. `/ws-review <question>` asks the reviewer that question directly; the builder never sees it.
- `/ws-collab` — toggle collaboration episode: per-turn reviews suspend while you shape the work with the builder; flip back to delegate for supervised execution.
- `/ws-mute` — mute the current session (e.g. commit sessions); muted turns skip review.
- Footer badge — `reviewing` while a review runs, then `review:<outcome> <checkpoint-id>` until the next one; attempts and escalation toasts when findings refuse to die.
- Latest verdict and full report: `.opencode/workflow-state/checkpoints/<id>/report.md`.
