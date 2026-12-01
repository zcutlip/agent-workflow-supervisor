# Workflow Supervisor — Phase 4 Build Plan Audit

Status: **NOT READY TO ACCEPT yet — the substantive corrections landed, but the 11-increment renumbering is only half applied.** Third-pass review, audited 2026-11-30. This report supersedes the second-pass findings and resolution annotations.

Scope: review the latest changes to `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md` and `docs/phase-ratchet/workflow-supervisor-phase-4.md` against the remaining second-pass findings.

## Baseline verified

- No code changed in this revision; the previously verified **94/94 tests, 383 assertions, 6 files** baseline remains applicable.
- `git diff --check` is clean.
- The superseded suites remain outside the runner and the seven first-attempt scaffold modules remain deleted.

## Blocking finding

~~1. **The contract still specifies 10 increments while the plan and Amendment A3 specify 11.** The §15 header says “7 steps → 10” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:124-127`), and its body still combines runtime integration and the end-to-end gate in step 10 (`:147-151`). Amendment A3 says there are 11 (`:217-222`), matching the plan’s separate Increments 10 and 11 (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:216-246`).~~
   - ~~**Minimum correction:** change the §15 header to 11 increments and split its body into step 10 core runtime wiring and step 11 end-to-end gate plus live grant-path verification.~~
  - **Resolved:** 2026-11-30 19:36
  - **Resolution:** Contract §15 header and body now specify 11 increments (step 10 wiring, step 11 end-to-end gate).

## Major findings

~~2. **Increment 10 is labelled “Internal-only” despite explicitly requiring production wiring.** It says “Internal-only” at `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:216-218`, then requires behavior reachable from the running server at `:230-231`.~~
   - ~~**Minimum correction:** remove “Internal-only”; label it production integration with live wiring verification, reserving the full supervised end-to-end gate for Increment 11.~~
  - **Resolved:** 2026-11-30 19:36
  - **Resolution:** Increment 10 labeled production integration with live wiring verification; full gate reserved for 11.

~~3. **The plan’s §15 references are off by one throughout Increments 2–9.** The plan now has 11 increments, but its contract references still use the old numbering:~~
   - ~~Increment 2 → currently step 1, should be step 2 (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:103-104`).~~
   - ~~Increment 3 → step 2, should be step 3 (`:114-115`).~~
   - ~~Increment 4 → step 3, should be step 4 (`:129-130`).~~
   - ~~Increment 5 → step 3, should be step 5 (`:145-147`).~~
   - ~~Increment 6 → step 4, should be step 6 (`:160-162`).~~
   - ~~Increment 7 → step 5, should be step 7 (`:173-175`).~~
   - ~~Increment 8 → step 6, should be step 8 (`:189-190`).~~
   - ~~Increment 9 → step 7, should be step 9 (`:201-203`).~~
   - ~~**Minimum correction:** update every reference to its current increment number; Increment 1’s reference is already correct.~~
  - **Resolved:** 2026-11-30 19:36
  - **Resolution:** Every increment reference updated to its current step number (2→2 through 9→9; 10 and 11 named directly).

## Minor finding

~~4. **The contract’s opening status still contradicts its new Status section.** Line 3 says “Nothing here is built” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:3`), while `:180-184` says implementation has begun and the first-attempt scaffolding is removed. The second-pass resolution annotation claimed this was fixed, but only the new section was added.~~
   - ~~**Minimum correction:** replace the opening sentence with the begun/scaffolding-removed wording, or remove the duplicate status statement.~~
  - **Resolved:** 2026-11-30 19:36
  - **Resolution:** Opening line now reads as design-only; Status section carries the implementation state. No contradiction remains.

## Second-pass findings verified resolved

- RED and implementation gates now have separate inputs and separate report paths.
- Increment 7 is internal-only, with live grant verification moved to Increment 11.
- `written_before` is excluded from Increment 4 in both documents.
- Full primitive parameters and exact built-in roles/scope/descriptions are now required.
- Amendments A2–A4 are recorded in the contract.
- The timeout, unattended-operation, lock-date, upgrade-path, and `(g)` mapping corrections are present.

## Earlier findings still verified resolved

- The full suite is green at increment boundaries, with only the new increment’s tests allowed to fail during RED.
- The superseded suites are outside the runner and the seven scaffold modules are deleted.
- Schema fidelity, pin re-resolution/mismatch/reload, negative transition and grant tests, exact built-in expectations, and the fresh-RED amendment rule are present.
- Contract §12 has an explicit owner in the runtime-integration increment.

## What should remain unchanged

- One increment at a time, with no next increment before the previous implementation review.
- Independent review both before implementation (RED suite) and after implementation.
- Locked tests with recorded amendments and no silent rewrites.
- Real state-directory verification rather than fakes alone.
- Real host-side command execution rather than a fake executor alone.
- Supervised-session approval verification across badge, report, ledger, and builder isolation.
- Restart-survival verification for the durable write log.
- Explicit exclusion of unattended operation, mixins/multiple inheritance, expanded authoring catalogue, and automatic live-project migration.
