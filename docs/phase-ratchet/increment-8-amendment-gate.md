# Increment 8 — Locks: amendment gate (A18)

One round, by the same fenced workflow-reviewer session (third
round on this increment) with the four-question envelope.

## (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

By question, as verified:

- **Fidelity** — the policy param is genuinely needed (the re-take
  consumes it; the manifest carries roles and hashes only) and the
  staleness objection to stored globs is real. Required, not
  optional, is the right strictness.
- **Completeness of the amendment** — exactly the four
  `completeReopen` calls plus the mechanical const hoisting; the
  three negative tests throw before policy use, so their pinned
  behavior is unchanged. Nothing else moved.
- **Satisfiability, demonstrated** — throw order verified
  (reopening → manifest → instance → edge → outcome → policy use),
  so the negative tests reject for their intended reasons; the
  composition drives the real path end to end; both build
  corrections accurately described and correctly fixed. The gate
  could not re-execute the green run; static inspection found no
  vacuity.
- **Mechanics** — the transitions.ts locks branch is the A16
  replacement delivered as implementation; its shapes satisfy the
  four locked A16 assertions and 290/290 green confirms no locked
  expectation broke.

One minor recording gap (fixed at re-lock): the contract's hash
line still carried the A17 locks hash; updated to `e59b2f19…` with
transitions unchanged.

Not assessed or missing evidence (verbatim from the reviewer):

- Hashes, expect counts, run time, and the 290/290 result are
  asserted in the evidence/envelope; read-only tools cannot
  recompute or re-run them. Static attribution and flow only were
  verified.
- "No other locked file modified" and the exact diff against A17
  cannot be verified by diff read-only; the supplied status and
  line-by-line comparison against the prior-round text stand.
- Residuals carried unchanged from the RED gate (skip isolation,
  post-completion second violation, §6.2 override as RED evidence)
  are acknowledged in the GREEN evidence and are outside this
  amendment's scope.

Outcome: the amended suite re-locks under A17/A18. The
implementation gate follows.
