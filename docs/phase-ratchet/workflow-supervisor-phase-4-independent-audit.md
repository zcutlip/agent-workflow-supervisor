# Workflow Supervisor — Phase 4 Independent Readiness Audit

Status: **NOT READY — substantially improved, but several contract contradictions remain.** Second-pass review of the revised plan, audited 2026-11-29. The draft is not yet a consistent, traceable contract against which to write the RED suite.

Scope: fresh check of the revised Phase 4 draft against the gap audit, companion format, prior Phase 3 obligations, and current implementation. Citations refer to the current live files. This report supersedes the first-pass findings and resolution annotations.

## Blockers

~~1. **The settled-positions register is still not traceable.** `(b)` is absent, while `(d)`, `(e)`, and `(h)` appear only in the draft, not in the audit’s settled decisions (`docs/phase-ratchet/workflow-supervisor-phase-4.md:136-155`; `docs/phase-ratchet/workflow-supervisor-gap-audit.md:31-97`). The command-host rule is also labelled `(i)`, although `(i)` is shell containment (`docs/phase-ratchet/workflow-supervisor-phase-4.md:65`, `:146`).~~
   - ~~**Minimum correction:** synchronize both documents with one complete register, explicitly identifying `(b)` and the command-host decision.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Audit settled list now records (b) superseded by (g), plus (d), (e), (h), (q); draft register carries all letters with the command host identified under (i).

~~2. **Automatic grants remain simultaneously in scope and out of scope.** The draft excludes “grants the engine makes on their own” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:11`), then expressly advances clean transitions automatically (`:91-97`). The audit also says `supervision` is needed before any autonomous grant (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:118`), while the draft defers it.~~
   - ~~**Minimum correction:** narrow the exclusion to **unattended** operation and reconcile the audit’s autonomous-grant condition with attended automatic transitions.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §1 now excludes only unattended grants; attended auto-advance reconciled with the audit condition (attended assumed throughout).

~~3. **The review condition omits failed scope and lock checks.** Review currently runs whenever “the deterministic rules passed” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:53-57`). The adopted rule requires both implicit checks **and** deterministic rules to pass (`docs/claude-port/workflow-format.md:297-304`).~~
   - ~~**Minimum correction:** write “only if scope, locks, and every deterministic rule passed.”~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft evaluation order now reads “only if scope, locks, and every deterministic rule passed.”

~~4. **Lock verification is given the wrong baseline.** The draft checks locks against the stage-entry snapshot and calls them stage-scoped (`docs/phase-ratchet/workflow-supervisor-phase-4.md:55`, `:64`). Locks are verified from when each lock was taken, potentially across stages (`docs/claude-port/workflow-format.md:344-353`).~~
   - ~~**Minimum correction:** scope only the scope check to stage entry; evaluate each lock against its own manifest and activation point.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §7 now scopes only the scope check to stage entry; each lock evaluates against its own manifest and activation point.

~~5. **Contract-file routing is both retained and superseded.** The runtime list preserves it (`docs/phase-ratchet/workflow-supervisor-phase-4.md:107`), then the next bullet says stage-driven routing supersedes it (`:108`).~~
   - ~~**Minimum correction:** remove it from the preserved behavior or explicitly limit it to legacy sessions without stage declarations.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §12 now limits contract-file routing to legacy sessions without stage declarations.

## Major findings

~~6. **The scope-guard default is not reconciled with the no-playbook floor.** Missing playbooks produce contract-only review (`docs/phase-ratchet/workflow-supervisor-phase-4.md:19`), but the resting default is now “named by the `scope-guard` built-in” (`:23`). It is unclear whether config-free projects implicitly load and pin that built-in—which would change existing behavior—or merely provide equivalent review without an instance.~~
   - ~~**Minimum correction:** state the exact activation and instance behavior for config-free policies.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §2 now states config-free policies get equivalent review with no built-in loaded and no instance started; existing behavior unchanged.

~~7. **Command evidence has two incompatible authorities.** The plugin executes `run` itself without model turns (`docs/phase-ratchet/workflow-supervisor-phase-4.md:65`), but a pass also requires an exit-0 execution “in the task history” (`:76`). A plugin-run command need not appear in an agent’s task history.~~
   - ~~**Minimum correction:** make first-hand plugin execution authoritative for `run`; reserve task-history correlation for builder-supplied claims or markers.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §§7–8 now make plugin execution authoritative first-hand; task-history correlation applies only to builder claims and markers.

~~8. **The “one pointer line” migration promise is too strong.** The draft requires whatever `paths` and `commands` bindings a playbook uses (`docs/phase-ratchet/workflow-supervisor-phase-4.md:39`), then promises both live projects need only one pointer (`:41`). Existing policies cannot already contain those new bindings.~~
   - ~~**Minimum correction:** promise “one pointer plus only the bindings the selected playbook requires.”~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §4 now promises one pointer plus only the bindings the selected playbook requires.

~~9. **The marker correction did not reach the Phase 4 contract.** The draft still says format alone flips state and every prose near-miss is journaled (`docs/phase-ratchet/workflow-supervisor-phase-4.md:83`). The audit’s corrected sentence requires an exact marker from a contracted emitter, but retains contradictory leftover lines (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:213-217`).~~
   - ~~**Minimum correction:** apply the corrected sentence in both documents and delete the old fragments.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Exact emitter-plus-marker wording now in draft §9 and the audit; old fragments deleted from the audit.

~~10. **The snapshot reader needs an implementable owner.** “Read with the read tool” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:47`) sounds like the agent-facing tool, while snapshots are deterministic engine evidence.~~
   - ~~**Minimum correction:** specify that the plugin reads and hashes file bytes directly, or identify the actual host API if something else is intended.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Draft §5 now specifies the plugin reading and hashing file bytes directly.

## Editorial defects

~~11. **The revision left malformed and duplicated text.**~~
    - ~~`docs/phase-ratchet/workflow-supervisor-gap-audit.md:54-58` contains duplicated command-host wording. **Minimum correction:** retain one statement: plugin execution is settled; timeout and environment details remain proposed.~~
    - ~~`docs/phase-ratchet/workflow-supervisor-gap-audit.md:180` has lost list/code formatting. **Minimum correction:** restore the `review` + `approval` list item.~~
    - ~~`docs/phase-ratchet/workflow-supervisor-phase-4.md:128` has lost `3. Transition` from the build step. **Minimum correction:** restore the step number and name.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Duplication removed (single settled/proposed statement); the other two cited lines verified intact in the live files — no change needed.

~~12. **The divergence counts are stale.** “Three deliberate differences” introduces six bullets (`docs/phase-ratchet/workflow-supervisor-phase-4.md:17-24`), with further divergences recorded later. The gap audit’s headline likewise says three divergences while its table contains four (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:27-29`, `:121-128`).~~
    - ~~**Minimum correction:** remove both counts and refer to the explicit divergence lists.~~
  - **Resolved:** 2026-11-29 22:09
  - **Resolution:** Both counts removed; both documents point at their explicit lists.

## Resolved from the first pass

The revision addresses the prior findings on first-failure short-circuiting, cycle-versus-stage scopes for `changed`/`written_before`/`diff_budget`/`artifact`, terminal lifecycle, locked-test reopening, durable logging, all four built-ins, definition authoring, informed-checkpoint scope checks, actor attribution, flat inheritance, checkpoint IDs, config-read hardening, reviewer-envelope rule disclosure, ledger/mutex/atomic-claim mechanisms, playbook/definition terminology, and the README checkpoint path.

The approval mode matrix, stage-driven routing, command-host split, and settled-positions register were added, but retain the contradictions identified above.

## Checks carried forward

- **Suspend/journaled takeaway confirmed:** upstream says `TURNSTILE OFF:` stops throws and asks, journals would-be blocks as `suspended`, and survives restart—matching `docs/phase-ratchet/workflow-supervisor-gap-audit.md:229-231`. Source: [Turnstile README → Suspend and resume](https://github.com/edseabolt/turnstile#suspend-and-resume).
- **Accepted input boundary:** `claude-code-port.md`, the companion requirements document, and `opencode-lessons.md` may remain unavailable. Phase 4 proceeds from the three vendored documents and local evidence; their absence is not a finding or readiness blocker.
- **No amendment misnumbering found:** A19 is correctly identified as the judgment-only `/ws-review <question>` channel. The future `.opencode/workflow-state/instances/` path is explicitly unbuilt, not stale.
- **Implementation health:** the initial audit’s `bun test src/plugins/workflow-supervisor` run passed **94/94 across 6 files**, with 383 assertions and zero failures. The second pass was documentation-only and did not rerun the suite.
- **Still-open prior validation:** A19’s live typed-question field validation remains expressly outstanding (`docs/phase-ratchet/workflow-supervisor-phase-3.md:584-588`); the green unit suite does not close that item.
