# Workflow Supervisor — Phase 4 Implementation Audit

Status: **NOT READY — the GREEN claim is true only against its own 30-test suite, and that suite certifies stubs rather than the Phase 4 contract.** Audited 2026-11-30. Commit `e504f87` does not wire the new modules into the plugin, does not execute commands, and leaves several core mechanisms as placeholders.

Audited commits, in order:

- `32529c3` — add the Phase 4 RED contract test suite.
- `7035d05` — record the RED suite lock.
- `9a14163` — correct two RED suite test defects (A1).
- `e504f87` — implement the Phase 4 GREEN playbook modules.
- `85eab9c` — record A1 and GREEN.

## Baseline verified

- `bun test src/plugins/workflow-supervisor`: **124/124 pass, 460 assertions, 8 files, 0 failures** (four non-failure reviewer-archive log lines).
- Current test hashes match Amendment A1 exactly: `definition.test.ts` `07f932…45e0a`, `transition.test.ts` `57f837…c49c6` (`docs/phase-ratchet/workflow-supervisor-phase-4.md:169-178`).
- The 30 new tests are collected (94 prior + 30 = 124), and the working tree is clean.
- `git diff --check 32529c3^ 85eab9c` reports no whitespace defects.

## Blocking findings

1. **The implemented schema is not the adopted companion schema.** `PlaybookDefinition` uses a bare `stages` array, a bare `transitions` array, and optional `pathRoles`/`commandRoles` (`src/plugins/workflow-supervisor/definition.ts:12-21`). The contract adopts the companion schema “nearly whole” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:15`), which has `format`, a roles map, a stages map with `next`/`terminal`/`starts_cycle`, scope, locks, and start rules (`docs/claude-port/workflow-format.md:225-255`). No such divergence is recorded.
   - **Minimum correction:** implement the companion schema, or record this simplification as a deliberate divergence in the contract and rewrite the RED suite against it.

2. **Nothing is wired into the running plugin.** `src/plugins/workflow-supervisor/index.ts:1-28` imports none of the new modules; a repo-wide search finds `definition.ts`, `instance.ts`, `transition.ts`, `rules.ts`, `run.ts`, `locks.ts`, and `writelog.ts` imported only by their tests. The policy parser accepts `playbook` (`src/plugins/workflow-supervisor/policy.ts:19-22`, `:198-199`, `:232`) but no production path resolves or uses it.
   - **Minimum correction:** integrate at least build step 1 (definition loading, pins, role bindings) before calling any of this GREEN, or relabel the modules as non-production scaffolding.

3. **The transition gate omits `run` and locks, and missing scope passes.** The deterministic list excludes `run` (`src/plugins/workflow-supervisor/transition.ts:16`), there is no lock input at all (`:29-47`), and `scope` fails only when explicitly supplied as false (`:36-38`). The contract requires scope, locks, and every deterministic rule before review (`docs/phase-ratchet/workflow-supervisor-phase-4.md:53-58`).
   - **Minimum correction:** add `run` and a lock result to the gate, fail closed when scope or lock evidence is absent, and validate that `target` is a transition declared from the instance’s current stage.

4. **`run` never executes a command.** `run.ts` only formats caller-supplied exit/output values (`src/plugins/workflow-supervisor/run.ts:14-29`). There is no command lookup, spawn, timeout, `expect`, or `output_matches`, despite the contract making plugin execution the settled mechanism (`docs/phase-ratchet/workflow-supervisor-phase-4.md:65`; `docs/claude-port/workflow-format.md:391`, `:406-411`).
   - **Minimum correction:** implement plugin-side command execution against the bound command role, with the proposed timeout and persisted evidence.

5. **Definition loading is unsafe and not hardened.** The loader parses a `.jsonc` file with bare `JSON.parse` (`src/plugins/workflow-supervisor/definition.ts:112-113`), accepts any nonempty `name` without the companion’s name grammar or containment check (`:69-70`, `:134-155`), and `stat` follows symlinks without checking regular-file, size, UTF-8, or real-path containment (`:73-80`). The existing `normalizeJsonc` helper in `policy.ts:65-157` is unused here.
   - **Minimum correction:** validate the name grammar, reuse `normalizeJsonc`, resolve with `realpath` inside the worktree, require a regular file ≤ 1 MiB, and hash bytes as read (`docs/claude-port/workflow-format.md:64-81`).

6. **Pins do not pin the definition.** `recordPins` hashes only `name` and `stages` (`src/plugins/workflow-supervisor/definition.ts:157-163`). A changed transition, rule, scope, lock, or override leaves the definition hash unchanged, and tier/path/source are not recorded. The adopted pinning requirement records tier, path, and full-file hash (`docs/claude-port/workflow-format.md:116-123`).
   - **Minimum correction:** hash the complete resolved definition bytes and record tier/path alongside the policy hash.

7. **Instance lifecycle and snapshots are absent.** `startInstance` discards its directory and returns only stage/cycle/time/policyHash (`src/plugins/workflow-supervisor/instance.ts:14-27`); there is no adoption baseline, definition pin, start-rule evaluation, start locks, stage-entry snapshot, persistence, `current`, active-instance refusal, or restart. `enterTerminal` ends on any supplied stage without checking that it is terminal (`:29-33`). The contract requires all of these (`docs/phase-ratchet/workflow-supervisor-phase-4.md:47-48`).
   - **Minimum correction:** implement persisted instance state with baseline, pins, snapshot, start rules/locks, terminal verification, `current`, and restart refusal.

8. **Lock reopening is a placeholder.** `reopenLock` ignores the existing manifest, performs no temporary permission grant, and writes replacement hashes as the literal `"pending-red"` (`src/plugins/workflow-supervisor/locks.ts:40-53`). The contract requires a user-authorized reopen, scoped temporary write permission, RED evidence on the amended set, and a replacement manifest (`docs/phase-ratchet/workflow-supervisor-phase-4.md:101`).
   - **Minimum correction:** hash the amended files, gate the replacement manifest on recorded RED evidence, and scope the temporary write permission to the locked paths.

9. **The write log is neither durable nor order-authoritative.** `writelog.ts` appends to an in-memory array only (`:21-37`) with no disk persistence, restart survival, tamper verification, or shell-write classifier; `firstWriteOrder` compares timestamps rather than the numbered `seq` (`:39-53`). The contract requires a durable, hash-chained, numbered log (`docs/phase-ratchet/workflow-supervisor-phase-4.md:72-76`).
   - **Minimum correction:** persist entries under `.opencode/workflow-state/`, verify the chain on read, and order chronology by `seq`, using time only as metadata.

## Major findings

10. **The built-ins diverge sharply from the adopted catalog.** The implemented `tdd` is `scaffold → red → green` with one `run: test, expect: pass` transition (`src/plugins/workflow-supervisor/definition.ts:40-48`). The companion `tdd` is `red → green → refactor → done`, with changed/run/review rules, `written_before`, scope, and a tests lock with release (`docs/claude-port/workflow-format.md:948-990`). The other built-ins are similarly reduced.
    - **Minimum correction:** port the four built-ins from the companion catalog, or record the reductions as deliberate divergences.

11. **Rule parameters are ignored.** `artifact` checks only existence and ignores `sections`/`nonempty` (`src/plugins/workflow-supervisor/rules.ts:31-33`); `changed` has no `min_files`; `committed` has no `min_files` or `since: "stage"`; `written_before` classifies paths with a hardcoded regex and treats any non-test path as implementation (`:46-67`) instead of using the declared `first`/`then` path roles (`docs/claude-port/workflow-format.md:392-396`).
    - **Minimum correction:** implement the full primitive parameters from the companion table and drive `written_before` from role bindings, not filename heuristics.

12. **Overrides are recorded but never applied.** `resolveDefinition` merely stores an `overrides` object (`src/plugins/workflow-supervisor/definition.ts:140-154`); no built-in parameter is changed by it. Decision (m) requires overridable parameters, not just a recorded blob.
    - **Minimum correction:** merge overrides into the resolved definition’s parameter fields and pin the effective values.

13. **Role bindings are fixed and ignore the playbook.** `resolveRoles(_definition)` always returns the same four agents (`src/plugins/workflow-supervisor/definition.ts:166-173`), while the contract says a playbook names parts and the engine does not invent agents (`docs/phase-ratchet/workflow-supervisor-phase-4.md:26-35`).
    - **Minimum correction:** parse the playbook’s role declarations and bind only those; keep the fixed mapping only as host defaults.

14. **Policy still cannot express required bindings, and `enforce` remains advisory.** Only `playbook` was added (`src/plugins/workflow-supervisor/policy.ts:19-22`); `paths`/`commands` bindings from the contract are absent (`docs/phase-ratchet/workflow-supervisor-phase-4.md:39`), and `resolveWorkflowPolicy` still maps `enforce` to effective mode `advisory` (`src/plugins/workflow-supervisor/policy.ts:327-328`).
    - **Minimum correction:** add role bindings to the policy schema and give `enforce` its own effective mode once the gate is integrated.

15. **Approval grants are not transition-bound.** `approvalSatisfied` checks only `source === "tui"` and ignores `grant.transition` (`src/plugins/workflow-supervisor/transition.ts:18-27`), so a grant for one transition can satisfy another. No user-only command surface exists.
    - **Minimum correction:** require the grant’s transition ID to match the requested transition and implement the user-only approval channel from §10 of the contract.

16. **The RED suite is too weak to detect the defects above.** In particular: `passEvidence` omits `run` and locks (`src/plugins/workflow-supervisor/transition.test.ts:16-25`); the instance test checks only `policyHash` and `typeof startedAt` (`definition.test.ts:164-174`); the terminal test uses `"done"`, a stage absent from the loaded `tdd` definition (`:176-186`); `artifact` supplies sections but never asserts a missing section fails (`transition.test.ts:111-115`); lock reopening only asserts `replacementManifest` is defined (`:180-187`); run testing only formats supplied values (`:139-162`); the write-log test checks one `prevHash` link but no persistence or tamper detection (`:189-196`); approval testing never tries a grant for the wrong transition (`:74-86`); and built-in assertions stop at `length > 0` (`definition.test.ts:40-47`, `:107-117`).
    - **Minimum correction:** deepen the suite to the contract before the next GREEN claim, starting with the exact gaps listed here.

## Minor findings

17. **The contract status line is now stale.** `docs/phase-ratchet/workflow-supervisor-phase-4.md:3` still says “Nothing here is built,” while commits `e504f87` and `85eab9c` build and record GREEN for the suite.
    - **Minimum correction:** change it to say implementation has begun and the contract remains the governing specification.

18. **The build-order ritual was not followed stepwise.** §15 requires each step’s RED suite, review, lock, and implementation separately (`docs/phase-ratchet/workflow-supervisor-phase-4.md:124-134`), but `32529c3` locks one 30-test suite spanning 11 and `e504f87` implements shallow pieces of steps 1, 2, 3, 5, 6, and 7 in one commit.
    - **Minimum correction:** either split the work back into the declared steps with their own gates, or amend the contract to describe this all-at-once scaffolding increment.

## What genuinely passes

- The suite is green exactly as recorded, with no skipped or failing tests.
- Existing behavior is preserved: the policy and reviewer changes are optional/additive, and because the new modules are unwired, live projects remain unaffected.
- Single-parent inheritance and transitive-chain rejection work (`definition.ts:110-126`).
- Unresolvable definitions are absent below `enforce` and fail closed in `enforce` (`definition.ts:134-155`).
- Reviewer effort is correctly skipped on a supplied scope or deterministic failure (`transition.ts:29-47`).
- The reviewer envelope renders `verifiedRules` when supplied (`reviewer.ts:108-135`).
- Lock verification catches missing, changed, and added files within the supplied set (`locks.ts:18-38`).
