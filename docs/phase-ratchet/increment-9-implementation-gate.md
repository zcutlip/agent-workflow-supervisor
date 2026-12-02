# Increment 9 — Write log, classifier, `written_before`: implementation gate

One round, by the same fenced workflow-reviewer session (fourth
round on this increment) with the four-question envelope.

## (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. Two minors, non-blocking.**

Every pinned behavior delivered and exercised; the three
high-risk concerns (ancestor-fallback containment, mutex
placement with verification inside the lock, missing-marker
fail-safe) resolve in the implementation's favor. No dead
scaffolding: every export is called on a live path.

- **Minor 1** — the write-log verifier skips the ledger's
  duplicate-top-level-key scan, so "same verification" overstates
  by one check (any tamper still breaks the prevHash chain, which
  is what fails closed). Closed by wording: the implementation
  header now states both divergences explicitly (no dup-key scan;
  read-path incidents without the mutex).
- **Minor 2** — incident-log writes on the read path bypass the
  state mutex (diagnostic O_APPEND writes; observable behavior
  correct, crash-cut test green). Closed the same way: stated as
  a deliberate divergence in the implementation header, not
  rebuilt.

Standing verifications from the round: resolveLogPath walks
`..`-remainders and symlink out-and-backs to null; the mutex
serializes the 20-concurrent case with dense seqs; the missing
marker pushes rule-level unknown/fail, never throws; markers on
every stage entry with first-marker lookup returning the true
cycle start; unknown persisted into transition.json and rule
evidence and non-denying in both outcome modes; all three build
corrections plus A22 accurately described and present; A20/A22
amendment descriptions match the record.

Not assessed or missing evidence (verbatim from the reviewer):

- GREEN run (332/332, 1160 assertions, 18 files) and suite
  hashes accepted as stated; read-only tools cannot re-run or
  recompute hashes.
- Git state (only the named files touched; state.ts change
  limited to adding export on acquireMutex) accepted from
  supplied status; no prior revision available to diff.
- Raw run output not supplied; the green claim is checked only
  for consistency against the code and locked suites.
- Pre-existing and out of scope: suite headers retain RED-born
  "No implementation exists" lines, acknowledged in the GREEN
  evidence.

Outcome: Increment 9's implementation gate closes. The increment
is complete per the plan's ritual: RED suite locked (A21,
re-locked under A22) → implementation → independent review of
the implementation.
