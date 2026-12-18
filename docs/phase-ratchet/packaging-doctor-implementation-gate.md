# Packaging increment 1 — Doctor implementation gate review

Date: 2026-12-18.
Reviewer: registered `workflow-reviewer` agent (read-only fence), fresh
session `ses_d74b1c72effe2PvIA0Gm4LGCeu`.
Gate: implementation review for packaging increment 1 (Doctor).
Contract: `docs/phase-ratchet/workflow-supervisor-packaging.md`.
Suite: `src/plugins/workflow-supervisor/doctor.test.ts` (locked, 15
tests, sha256 `ca9e992867ae226c43b94f81de6a2d84e7ebc6a698c8a5de231b2006a6ae7c54`).
Implementation files: `src/plugins/workflow-supervisor/doctor.ts`,
`src/plugins/workflow-supervisor/index.ts`.
Evidence: `.opencode/workflow-review/doctor-implementation-evidence.md`,
`.opencode/workflow-review/doctor-implementation.diff`,
`.opencode/workflow-review/doctor-green.xml`,
`.opencode/workflow-review/doctor-full-green.xml`,
`.opencode/workflow-review/doctor-live-pass.txt`,
`.opencode/workflow-review/doctor-live-fail.txt`.

## Verdict (verbatim)

Mode: full

Verdict: SUPPORTS_TRANSITION

Summary: The implementation satisfies the locked doctor contract: exact report text, event payload/fingerprint, all three checks (including session-dir resolution with fallback and read-only state handling), feature-detected command registration, and no scope drift. Raw green JUnit (15/15, 69 assertions; full 453/453 over 24 files, 438 baseline + 15 doctor, authority 29/29) and the live-host transcripts support the substantive behavior claims. One minor evidence-wording defect does not affect any contract requirement or the gate decision.

Checklist basis (all four pass):
- **Fidelity:** `doctor.ts` reproduces the contract strings, order, summary, event `{ code: "doctor_failed", message, fingerprint }`, metadata, and state-dir branches exactly; `index.ts:774-808` registers `workflow-doctor` additively through `ctx.command?.transform` feature detection, resolves `session.location?.directory` with `ctx.location.directory` fallback, and emits only on failure.
- **Completeness:** All nine acceptance items are implemented and pinned by `doctor.test.ts` (15 tests match the locked line map 238–459); the suite's strings match the contract verbatim.
- **Satisfiability:** The locked authority fake ctx has no `command`/`agent`/`plugin` (`authority.test.ts:168-224`), so the feature-detect guard is the required behavior and authority stays 29/29. Behavior tests drive production `setup`; filesystem cases use real temp dirs; green JUnit confirms 0 failures.
- **Mechanics:** Full-suite accounting verified from `doctor-full-green.xml`: 24 file suites sum to 453 = 15 doctor + 438 baseline, 0 failures, authority 29/29. The tracked diff is purely additive to `index.ts`; grep finds doctor wiring only in `doctor.ts`, `index.ts`, and the suite. RED/green test names and line numbers agree with the current suite; contract body is unchanged since the RED gate (gate citations map at exactly +3 lines, matching the Status-header lines added when the gate outcome was recorded).

Findings:
- Severity: minor
  Requirement: Claim integrity — live-host assertions must be backed by observable artifacts, not an unrecorded host response.
  Evidence: `.opencode/workflow-review/doctor-implementation-evidence.md:56-57` and `:69-70` state the live command "returned HTTP 204". The transcripts (`doctor-live-pass.txt:2`, `doctor-live-fail.txt:4`) record only `command code 0 err` / `doctor command code 0 err`, and the probe scripts print the `opencode api` process exit code (`doctor-probe/live-doctor-verify.ts:27-33,48`; `doctor-probe/live-doctor-fail.ts:38-44,66`), not an HTTP status. No supplied artifact records HTTP 204.
  Deviation: An unobserved HTTP status is reported as observed. The material claim (command executed and appended the expected synthetic message) is supported: pass transcript shows correct text/metadata with a 4863→5247 byte delta for one appended message; fail transcript shows 1 matching synthetic message in a fresh session whose `.opencode/workflow-state` is a regular file.
  Minimum correction: Reword the two live entries to "the `opencode api` CLI exited 0" (or capture the status code in the transcript). No code or test change needed.

Not assessed or missing evidence:
- Suite hash `ca9e9928…` and authority hash `3bd954b7…` cannot be recomputed with read-only tools; `authority.test.ts` matches the hash recorded in the authority-repair docs, and `doctor.test.ts`'s content and line map match the RED artifact.
- `git status --short`, `git diff --check`, and implementation file sha256s are supplied but not independently verifiable read-only.
- Fresh test execution was not performed by this reviewer; counts are read from the supplied JUnit artifacts.
- Live host did not exercise missing-agent, duplicate-plugin, or `configurationError` emit/toast (disclosed; unit-pinned only). The live pass project has `workflow.jsonc`, so no-policy behavior is unit-pinned only; host version v2.6.4 is not recorded in the transcripts.
- Pass transcript's "matching messages 3" is cumulative across prior probe invocations in the reused session; the before/after byte delta supports exactly one message appended by the reviewed invocation.
- Bookkeeping note: contract Status still says "Implementation not started"; presumably updated when the increment closes.

## Resolution of minor

Evidence file reworded after the review: both live entries now say the
`opencode api` CLI exited 0 (`command code 0` / `doctor command code 0`
in the transcripts), not HTTP 204. No code or test change; suite hashes
and GREEN artifacts are unchanged. Bookkeeping status updated in the
contract; the increment closes on the SUPPORTS_TRANSITION verdict above.
