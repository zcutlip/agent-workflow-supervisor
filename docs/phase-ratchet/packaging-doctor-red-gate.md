# Packaging increment 1 — Doctor RED gate review

Date: 2026-12-18.
Reviewer: registered `workflow-reviewer` agent (read-only fence), fresh
session `ses_d74ba3659ffeImJtu1hGGs6rv2`.
Gate: RED review for packaging increment 1 (Doctor).
Contract: `docs/phase-ratchet/workflow-supervisor-packaging.md`.
Suite: `src/plugins/workflow-supervisor/doctor.test.ts` (new, 15 tests,
sha256 `ca9e992867ae226c43b94f81de6a2d84e7ebc6a698c8a5de231b2006a6ae7c54`).
Evidence: `.opencode/workflow-review/doctor-red-evidence.md`,
`.opencode/workflow-review/doctor-red.xml`,
`.opencode/workflow-review/doctor-full-red.xml`.

## Verdict (verbatim)

Mode: full

Verdict: SUPPORTS_TRANSITION

Summary: The RED suite at `src/plugins/workflow-supervisor/doctor.test.ts` encodes the draft contract's nine acceptance items with exact report/event strings, and the captured artifacts support every claim in the evidence file. The 14 RED failures are the absent `workflow-doctor` registration (genuine missing behavior, not setup noise), the 1 passing test deliberately pins no-command-API compatibility, and the full-suite run shows all 438 baseline tests green.

Findings:
No findings.

Checklist basis (all four pass):
- **Fidelity:** Test strings match contract lines verbatim — pass report (`doctor.test.ts:261-269` vs contract 42-50), absent state-dir line (`:289` vs 91-92), missing-agent line with install hint (`:307` vs 73-74), zero-registration line (`:340` vs 82-83), not-a-directory line (`:372` vs 94-95), unreadable regex (`:386` vs 96-97), failure summary (`:311`, `:412` vs 56 and acceptance 6), event payload `{ code: "doctor_failed", message, fingerprint }` (`:316-320`, `:416-420` vs 30-31, 59-62), report order reviewer-agent/plugin-registration/state-dir, `metadata: { workflowDoctor: true }` (`:273`), session-dir resolution with context fallback (`:423`, `:434` vs 22-25). No non-goal is touched; no implementation exists (`index.ts` has zero `doctor` references; only test file matches `*doctor*`).
- **Completeness (reverse walk of the nine acceptance items):** 1 → `:238` (name/description/execute via `editor.add`) + `:248` (no-command compatibility); 2 → `:256` (exact report, one synthetic, metadata, no event, snapshot) + `:278` (absent state dir not created); 3 → `:299`; 4 → `:323` (unrelated ignored), `:335` (zero), `:350` (two, count + both sources); 5 → `:256` readable, `:278` absent, `:367` file, `:379` unreadable; 6 → `:394` (three `[fail]` lines, exact `0/3 checks passed; failed: reviewer-agent, plugin-registration, state-dir.`, one synthetic, one event naming all ids); 7 → `:423`, `:434`; 8 → `:444`; 9 → `:256`, `:278`, `:459` (snapshot before/after, passing and failing). Every item lands on named assertions.
- **Satisfiability:** Fake host matches the contract's verified v2.6.4 shapes and the locked authority-suite pattern (`authority.test.ts:67-68`, `168-229`); `setup` returns a disposer function (`index.ts:1460-1468`) matching `host.dispose()`; registry errors and session errors are injected via promise rejection the implementation can catch; temp-dir filesystem states are constructible (mode 000 restores in `finally`). No test contains an internal contradiction; the two-matching-id fixture is multi-valued only in the count and never inner text that cannot be produced.
- **Mechanics:** `doctor-red.xml` reports `tests="15" assertions="15" failures="14" skipped="0"`; decomposition matches exactly (13 failures at `doctorCommand` `:206` from listed lines, 1 at `:241`, 1 pass guard at `:248`). `doctor-full-red.xml` reports `tests="453" assertions="1478" failures="14"`, 24 files; the 23 non-doctor files sum to 438 tests with 0 failures (verified by reading each file-level `testsuite` count), and all 14 `<failure>` elements are in `doctor.test.ts`. Locked `authority.test.ts` passes 29/29 with a ctx lacking `command`/`agent`/`plugin`, so the no-command guard claim is supported.

Not assessed or missing evidence:
- Suite hash `ca9e9928…` and the git-state claims (`git status`, `git diff --check`, "untracked only") cannot be independently verified by a read-only reviewer (no hash or git access). The visible tree corroborates the no-implementation state; envelope and evidence agree consistently.
- Live-host acceptance (evidence "Later live-host acceptance") is disclosed as post-implementation and not unit-pinned; it lies outside the nine unit-pinned acceptance items, so I treat it as a recorded residual, not a gate defect.
- Minor wording note, not a finding: the multi-id event message separator (`, `) and fingerprint separator (`,`) are pinned by `doctor.test.ts:416-420` but only implied by the contract's single-id example plus "comma-joined" wording; compatible, so no correction is needed before locking.

## Outcome

SUPPORTS_TRANSITION; no findings. RED suite locked at sha256
`ca9e992867ae226c43b94f81de6a2d84e7ebc6a698c8a5de231b2006a6ae7c54`.
No implementation written; gate passed with the one disclosed live-host
residual above.
