# Workflow Supervisor — Phase 4 Build Plan Audit

Status: **NOT READY TO ACCEPT — the structure is much better, but the plan still has process contradictions and uncovered contract areas.** Audited 2026-11-30.

Scope: review of `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md` against the Phase 4 contract, companion workflow format, and the preceding implementation audit. The seven-increment shape, per-increment reviews, and real host/state/restart checks are the right direction.

## Blocking findings

1. **“Full suite stays green throughout” contradicts the RED ritual.** `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:20-21` requires green throughout, while `:13-15` requires a locked RED suite before implementation. A locked RED suite is failing by definition.
   - **Minimum correction:** require the full suite green **at every increment boundary**; during RED, only the new increment’s tests may fail and all pre-existing tests must remain green.

2. **The superseded suite and old implementation have no recorded disposition.** The plan supersedes the 30-test suite but leaves it on disk (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:25-29`). In its current location, `bun test` will still run it, contradicting both “no new work is gated on it” and the 94-test baseline. The plan also says nothing about whether the `e504f87` modules are replaced, removed, or reused.
   - **Minimum correction:** record a contract amendment for the supersession, move the old tests out of the runner or delete them, declare the old modules unaccepted scaffolding to be replaced or removed, and state the resulting baseline test count.

3. **There is still no production-wiring or final integration gate.** Each increment’s “Done when” requires tests and review, but none requires the behavior to be reachable from the running plugin. That was the largest defect in the previous attempt.
   - **Minimum correction:** for every increment, name the production integration point or explicitly label it internal-only with a later integration dependency. Add a final end-to-end gate covering policy → definition → instance → transition → review/approval → locks/write log, plus proof that config-free projects remain unchanged.

4. **Contract §12 has no implementing increment.** The plan covers definitions through the write log, but no increment owns stage-driven `driven: user | agent` routing, legacy-only contract-file routing, automatic collab reset at transitions, or the rest of the runtime mapping (`docs/phase-ratchet/workflow-supervisor-phase-4.md:103-111`).
   - **Minimum correction:** add a runtime-integration increment, or assign each §12 behavior explicitly to existing increments with its own acceptance tests.

## Major findings

5. **Increments 1 and 3 are still multi-deliverable bundles.** Increment 1 combines schema/loading, all four built-ins, validation, pins, inheritance, actor roles, policy bindings, authoring, catalogue fixtures, and read hardening (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:31-55`). Increment 3 combines the transition engine, four rule families, and real command execution (`:72-87`).
   - **Minimum correction:** at least split authoring/catalogue out of Increment 1 and plugin-executed `run` out of Increment 3; each resulting increment should have one coherent acceptance surface.

6. **Independent review is required but not operationalized.** The rules say a review “lands” (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:11-19`) but do not name the reviewer, report location, required inputs, verdict format, or how findings reach the builder who must act on them.
   - **Minimum correction:** define a review artifact for both RED and implementation reviews, its required evidence, and its delivery path into the next assignment; do not make the user relay reports.

7. **The amendment rule omits the mandatory fresh RED run.** Amendments currently require original wording, new wording, and reason (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:22-23`), but not re-running the RED gate from scratch against the amended tests.
   - **Minimum correction:** require a fresh RED run, new hashes, and recorded results after every locked-test amendment, before implementation resumes.

8. **Increment 1 does not explicitly pin schema fidelity or pin lifecycle.** It lists validation and full hashes (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:34-51`) but never says the companion schema is adopted nearly whole, nor requires per-event re-resolution, mismatch fail-closed behavior, or reload recording old→new pins (`docs/claude-port/workflow-format.md:91-128`).
   - **Minimum correction:** add exact companion-schema acceptance, including unknown fields and unbound required roles, plus re-resolution, mismatch, and reload tests.

9. **Several specific audit defects are not carried into acceptance criteria.** Transition requests do not explicitly require validating the target against the current stage and declared edges (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:75-77`); approval does not explicitly require grants bound to the exact instance/transition (`:104-108`); built-ins are required only as “all four,” not as exact companion-catalog ports (`:34-35`).
   - **Minimum correction:** add negative tests for unknown/non-current transitions, wrong-transition grants, and exact built-in stages/rules/locks rather than presence-only assertions.

## Minor findings

10. **The 600-second timeout changes status silently.** The plan treats it as the default (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:81-84`), while the contract still marks it proposed/draft-to-confirm (`docs/phase-ratchet/workflow-supervisor-phase-4.md:65`).
    - **Minimum correction:** mark it proposed in the plan or settle it in the contract before locking Increment 3’s tests.

11. **Three small wording mismatches need correction.**
    - The old suite was locked **2026-11-30**, not 2026-11-29 (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:26`; `docs/phase-ratchet/workflow-supervisor-phase-4.md:161`).
    - Unattended operation is a **deferred deliberate divergence**, not an open Phase 4 question (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:140-141`; `docs/phase-ratchet/workflow-supervisor-phase-4.md:11`).
    - The upgrade path is **one pointer plus required bindings**, not merely “one-pointer” (`docs/phase-ratchet/workflow-supervisor-phase-4-plan.md:144-145`; `docs/phase-ratchet/workflow-supervisor-phase-4.md:41`).

## What should remain unchanged

- One increment at a time, with no next step before the previous implementation review.
- Independent review both before implementation (RED suite) and after implementation.
- Locked tests with recorded amendments and no silent rewrites.
- Real state-directory verification rather than fakes alone.
- Real host-side command execution rather than a fake executor alone.
- Supervised-session approval verification across badge, report, ledger, and builder isolation.
- Restart-survival verification for the durable write log.
- Explicit exclusion of unattended operation, mixins/multiple inheritance, expanded authoring catalogue, and automatic live-project migration.
