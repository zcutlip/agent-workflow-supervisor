# Increment 8 — Locks: RED gate

Two rounds, by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS.** Mechanically sound RED (24 missing-module
failures, satisfiable fixtures) but two findings:

- **Major** — the sanctioned reopen's RED-entry reset lived in the
  test, not the API: the composition test called `enterStage`
  itself, so an implementation could omit the reset and still pass.
  The plan lists the reset under increment 8, and the primitive
  exists — a fragmentation of the acceptance item, not an
  increment-10 deferral.
- **Minor** — the amended A11 header still said "31 tests" for a
  33-test file.

Standing rulings from the same round: vacuous pass is correct
vacuity (every positive test takes locks explicitly); the
missing-manifest throw is fail-closed and disclosed; the
deterministic-only composition pins the validation surface, not
real-flow grantability; hook registration stays the disclosed
increment-10 deferral; releaseLock is necessary machinery, not
scope creep; the §6.2 override path as RED evidence is unpinned
but not required.

Corrections applied pre-lock: `requestReopen` takes the definition
and performs the RED-entry reset itself via the relocated
`enterStage` (moved to instances.ts to avoid a
locks→transitions→locks cycle; transitions.ts keeps a compat
re-export); a new test asserts stage/cycle/snapshot after the API
call with no intervening `enterStage`; the composition test calls
only the API; the A11 header count corrected 31 → 33.

## Second round (2026-12-01, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

Both resolved with line citations: the reset test asserts stage,
cycle, and empty diff on the instance record after the API alone;
the composition flow contains no manual reset; the move is
identical logic with no import cycle. The header count is 33 with
fresh hashes.

Residuals, recorded not hidden: skip isolation to a single
reopened lock unpinned (no two-concurrent-lock test); no
post-completion second violation pinned (inferred from mark-cleared
plus standalone violation tests); §6.2 override as RED evidence
unpinned; hook registration deferred to 10. None contradicts an
explicit contract item.

Not assessed or missing evidence (verbatim from the reviewer):

- Hashes, counts, and run figures asserted in the evidence;
  read-only tools cannot recompute them. Static decomposition
  only was verified.
- Git state and "no other locked file modified" cannot be
  verified read-only; the supplied status stands.
- "§6.2 override as RED evidence" and skip-isolation / no-holiday
  behavior: not pinned by any test; recorded as residual, not
  findings.

Outcome: both suites are locked (A17 in the contract's lock
record). Implementation — `locks.ts`, the transitions.ts locks
branch, the `enterStage` relocation — follows acceptance.
