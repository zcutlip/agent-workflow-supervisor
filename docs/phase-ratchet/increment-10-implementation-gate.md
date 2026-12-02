# Increment 10 — Core runtime wiring: implementation gate

Three rounds plus a fenced closing verification. Rounds 1–3 ran
through a general agent carrying a prose fence — a process defect
(the registered workflow-reviewer's fence is mechanical) — so the
final re-verification below ran through the registered agent.

## Round 1 (2026-12-02) — CONCERNS

**Verdict: CONCERNS. Three majors, one supporting minor.**

- **Major (dead exports)** — five pinned decisions (stageDriven,
  stageSuppressesAutomatics, usesContractRouting,
  shouldRunInformedScope, isPathWritable) plus the
  verifyRunOverlap re-export had no live caller; the host never
  consulted them. Partially credited: request/grant core and the
  run branch were wired.
- **Major (silent capture)** — every capture failure was
  `.catch(() => {})`; the operator could not distinguish "no
  writes" from "capture broken".
- **Major (A27 race narrowed, not closed)** — the pid-scan
  deleted an unparseable file's lock when it held no
  recoverable pid (empty or truncated-before-pid), still letting
  two holders in; two sequential reads were TOCTOU.
- Supporting: the run branch's re-read-then-write preserves the
  A10 atomic-writes guarantee (SUPPORTS on that question).

## Round 2 (corrections) — CONCERNS, two new blockers

Corrections landed: capture incidents (write_capture_failed
naming tool/path/error), dead-only reclamation (a waiter deletes
the mutex file only when it parses to a provably dead pid), five
decisions wired live. The reviewer's re-read caught what my
correction round broke:

- **Blocking (fence parse)** — the "permission.ask" handler was
  textually nested inside the prompt-hook callback: invalid
  syntax, index.ts could not parse, and nothing imports the
  entrypoint so the 390-green suite was blind to it.
- **Blocking (unrecorded amendment)** — the empty-file mutex
  test entered the A9-locked suite with no amendment, and the
  contract still described the superseded pid-scan.
- **Major (usesContractRouting still test-only)** — the live
  routing duplicated its predicate inline instead of calling it.
- **Major (verifyRunOverlap re-export still test-only)**.

## Round 3 (second corrections) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. All four resolved, no new defects.**

- The fence is a standalone registration on the documented V2
  surface — `ctx.permission.hook("evaluate")`, deny via
  `event.effect` + `event.message`, disposed in teardown; the
  V1-shaped nesting is gone and Bun.Transpiler parses index.ts
  (the check that caught what the suite could not).
- usesContractRouting carries the live stage-presence check; the
  inline duplicate is gone.
- The re-export is dropped; the three overlap tests import from
  run.ts, recorded in A28 with the suite re-locked
  (wiring.test.ts f6e40a2e…).
- A28 records the dead-only supersession of the A27 scan, the
  empty-file case, and the import correction; both affected
  suites re-locked (instances.test.ts b78a28d4…).

Not assessed, stated honestly: the reviewer executes nothing —
390/390 and the parse check are the builder's witnessed record;
hashes were content-matched, not recomputed; live host proof
(hook fires, stage skip, routing flip, envelope) is the
done-criterion step in filament, the supervised project.

## Fenced closing verification (2026-12-02)

Rounds 1-3 above ran through a general agent — a process defect
disclosed when caught. The closing verification ran through the
registered workflow-reviewer (mechanical read-only fence):

- First run: all four questions verified on the final tree with
  line citations, no findings — but Verdict: NOT_REQUESTED,
  because the envelope named no gate. The envelope's fault, not
  the reviewer's (the A16 lesson, repeated).
- Re-ask with the gate named ("Increment 10 RED → GREEN
  acceptance gate"): **Verdict: SUPPORTS_TRANSITION, no
  findings.** The three unused static imports in wiring.ts
  (stat, evaluateStageScope, listGrants) are lint-level, affect
  no pinned behavior, no lint gate exists in this repo — they
  ride to increment 11's cleanup, not blocking acceptance.

Gate closed 2026-12-02, on the fenced verdict.
