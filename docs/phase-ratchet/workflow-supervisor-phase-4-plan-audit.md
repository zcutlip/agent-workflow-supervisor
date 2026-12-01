# Workflow Supervisor — Phase 4 Build Plan Audit

Status: **NOT READY TO ACCEPT yet — close, and the cleanup is verified, but two gate/sequencing defects remain.** Second-pass review of the revised plan and supersession changes, audited 2026-11-30. This report supersedes the first-pass findings and resolution annotations.

Scope: review the revised `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md`, its contract amendment, the superseded-suite disposition, and the claimed resolutions in the first-pass audit.

## Baseline verified

- `bun test src/plugins/workflow-supervisor`: **94/94 pass, 383 assertions, 6 files, 0 failures**. Four non-failure reviewer-archive log lines were emitted.
- Both superseded suites are moved out of the runner into `docs/phase-ratchet/superseded/`.
- All seven first-attempt scaffold modules are deleted.
- `policy.ts` and `reviewer.ts` are unchanged in this revision, as the supersession text claims.
- `git diff --check` is clean.

## Blocking findings

~~1. **The implementation-review gate does not require the implementation as evidence.** “Both gate types” receive only suite files, contract sections, and raw RED output (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:29-40`). An implementation reviewer also needs the implementation diff/commit, raw GREEN/full-suite output, and any required live-verification evidence. Both gates also appear to use the same `<increment>-gate.md` path, risking the implementation review overwriting the RED review.~~
   - ~~**Minimum correction:** define separate RED and implementation input lists and separate artifacts, such as `<increment>-red-gate.md` and `<increment>-implementation-gate.md`.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Plan now defines separate input lists (RED vs implementation diff, GREEN output, live evidence) and separate gate files.

~~2. **Increment 10 is now the big-bang integration the plan was meant to avoid.** It wires all previous increments, changes stage routing, verifies every preserved runtime behavior, and runs the full end-to-end gate (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:206-224`). Meanwhile Increment 7 already requires a live supervised grant path before that integration exists (`:163-177`), so the sequencing is internally inconsistent.~~
   - ~~**Minimum correction:** split Increment 10 into at least core runtime wiring and end-to-end verification; either move Increment 7’s live grant verification into that integration work or explicitly give Increment 7 its own minimal production wiring.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Increment 10 split into core wiring and new increment 11 (end-to-end gate plus live grant verification); increment 7 internal-only, its live verification owned by 11.

## Major findings

~~3. **Increment 4 accidentally stops excluding `written_before`.** Its title says “deterministic rules (except `run`)” (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:119-133`), and amended contract step 4 repeats that wording (`docs/phase-ratchet/workflow-supervisor-phase-4.md:136-137`), but `written_before` is deferred to Increment 9.~~
   - ~~**Minimum correction:** say “except `run` and `written_before`” in both places.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Both titles now read “except `run` and `written_before`.”

~~4. **The supersession amendment is not recorded where the plan’s own rules require it.** The plan calls it a contract amendment “recorded here” (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:49-63`), but the contract’s lock record still ends at A1 (`docs/phase-ratchet/workflow-supervisor-phase-4.md:179-198`). Rule 6 requires amendments in the contract with original wording, new wording, reason, and fresh RED evidence (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:24-27`).~~
   - ~~**Minimum correction:** add an A2 supersession entry to the contract’s lock record with the old/new disposition and reason, and state explicitly why a fresh RED run is not applicable to a retired suite; include the verified 94/94 baseline instead.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** A2 supersession recorded in the contract lock record with old/new disposition, reason, and the 94/94 baseline in place of a RED run.

~~5. **The acceptance criteria still leave room for simplified primitives.** Increment 4 omits `changed.min_files`, `committed.min_files`, and `diff_budget.roles` (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:127-131`); Increment 5 describes `expect` only as “exit code,” not `"pass" | "fail" | integer` (`:139-145`). The built-in “exact” port names stages/rules/locks but not roles, scope, or descriptions (`:69-74`). These are all part of the adopted companion primitives (`docs/claude-port/workflow-format.md:389-396`).~~
   - ~~**Minimum correction:** add the full parameter sets and exact built-in roles/scope/descriptions to the relevant RED-suite requirements.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Full parameter sets (`min_files`, `roles`, `expect` union) and roles/scope/descriptions now required in increments 1, 4, 5.

## Minor findings

~~6. **The new final increment is misnumbered as step 8 in three places.** `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:207` and `:228-230`, plus `docs/phase-ratchet/workflow-supervisor-phase-4.md:124-127`, call runtime integration step 8 although it is Increment 10.~~
   - ~~**Minimum correction:** use “Increment 10” or “new final increment” consistently.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Final increments numbered 10 and 11 in both documents; contract §15 amended to the 11-increment order.

~~7. **Two contract references remain stale.**~~
   - ~~`docs/phase-ratchet/workflow-supervisor-phase-4.md:3` still says “Nothing here is built,” while the playbook policy field and reviewer verified-rules line intentionally remain.~~
   - ~~`docs/phase-ratchet/workflow-supervisor-phase-4.md:164` still maps authoring `(g)` to §15 step 1; it is now Increment 2.~~
   - ~~**Minimum correction:** qualify the status line as “implementation has begun; the first-attempt scaffolding is removed,” and change `(g)` to §15 step 2.~~
  - **Resolved:** 2026-11-30 19:26
  - **Resolution:** Status line carries the begun/scaffolding-removed wording; `(g)` maps to §15 step 2.

## First-pass findings verified resolved

- The RED/green boundary contradiction is fixed: the full suite is green at increment boundaries, with only the new increment’s tests allowed to fail during RED.
- The superseded suites are out of the runner, the seven scaffold modules are deleted, and the resulting 94-test baseline passes.
- Schema fidelity, pin re-resolution/mismatch/reload, negative transition and grant tests, exact built-in expectations, and the fresh-RED amendment rule are now present.
- Contract §12 has an explicit owner in the runtime-integration increment.
- The timeout, unattended-operation, lock-date, and upgrade-path wording mismatches are corrected.

## What should remain unchanged

- One increment at a time, with no next increment before the previous implementation review.
- Independent review both before implementation (RED suite) and after implementation.
- Locked tests with recorded amendments and no silent rewrites.
- Real state-directory verification rather than fakes alone.
- Real host-side command execution rather than a fake executor alone.
- Supervised-session approval verification across badge, report, ledger, and builder isolation.
- Restart-survival verification for the durable write log.
- Explicit exclusion of unattended operation, mixins/multiple inheritance, expanded authoring catalogue, and automatic live-project migration.
