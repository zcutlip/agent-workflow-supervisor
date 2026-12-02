# Increment 5 — Run execution: RED gate

Three rounds, by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS.** RED mechanics sound (all 17 failing on the
missing module, fixtures satisfiable, timer bound robust) but two
acceptance sub-items unpinned plus three overstated-or-constant-only
claims. Blocked by five findings:

- **Major** — persistence keyed by rule ID: no test asserts
  exit/duration/output land under `rules/<rule-id>.json`; the
  header's "rides increment 4's machinery" was false (that machinery
  writes a deferred stub for `run`).
- **Major** — `output_matches` on the full/combined output: the only
  truncation test used a passing expect (trivially true), and no
  pattern lived past the cut or in stderr only.
- **Minor** — stdout-then-stderr order documented as a pinned
  decision, but no fixture distinguishes interleave.
- **Minor** — the 64 KiB cap pinned as a literal with no design
  authority.
- **Minor** — the 600 s default pinned as a constant only, never
  applied; authority correlation undisputed but untestified.

Satisfiability cleared: POSIX fixtures, `tr`/`head` byte behavior,
one-sided timeout bound, and `exit 3` all judged sound.

## Corrections (pre-lock)

Keyed write-path test (via `persistRuleEvidence` extracted from
transitions.ts during implementation); NEEDLE-past-cut and
stderr-only matching tests; concatenation demoted to
recorded-not-pinned; Amendment A12 authorizing the 64 KiB cap and
confirming authority as increment-10 wiring; behavioral
default-timeout test via the record's `timeoutMs`. Suite grew 17 →
21 tests.

## Second round (2026-12-01, follow-up) — CONCERNS

**Verdict: CONCERNS.** Four of five resolved; the new persistence
test was itself unsatisfiable — it built an instance via
`startInstance` on a bare temp dir with no git, dying in the locked
`listWorktreeFiles` setup path on any correct implementation.

Fixed by passing a stable arbitrary instance ID straight to the
write path (the test is about persistence, not setup) — the
reviewer's own minimum correction.

## Third round (2026-12-01, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

The blocking fixture resolved: no `startInstance` or
`resolveDefinition` remains in the persistence test; the path needs
no live instance (the write helper creates parents); RED uniformity
holds (every test reaches the `./run.ts` import first or via an
already-built module). All four prior resolutions undisturbed.

Not assessed or missing evidence (verbatim from the reviewer):

- "No locked suite touched" rests on the supplied git status;
  read-only tools cannot verify git state.
- The re-gate SHA-256 (`a56bec…`) is stated as computed; it cannot
  be recomputed with read-only tools, nor can the suite be re-run.
  Counts and failure shapes are taken from supplied evidence.
- Minor wording nuance, not a finding: the evidence text says
  "every test imports `./run.ts` first," but the three lookup tests
  import the already-built `definition.ts` before `run.ts`.
  Uniformity at `run.ts` is unaffected because `definition.ts`
  exists.

Outcome: the suite is locked (A13 in the contract's lock record).
Implementation — `run.ts` plus the `persistRuleEvidence` extraction —
follows acceptance.
