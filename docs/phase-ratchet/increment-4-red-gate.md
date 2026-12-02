# Increment 4 — Transitions and deterministic rules: RED gate

Two rounds, both by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS.** Fidelity sound (scope in 4, no-locks→pass,
deferred-result vocabulary, `unknown` deferred to 9) and RED mechanics
verified (module absent, every test failing at its first import, no
locked file touched). Blocked by four findings:

- **Blocking** — four tests evaluated a `green → green`
  self-transition out of a terminal stage, which the suite's own
  validation contract denies before any rule runs. They could only
  pass under undisclosed target-based semantics contradicting
  §5.6/§6.1 — the simplification class the supersession record
  rejects.
- **Major** — the `lines` limit had no failing test: the only lines
  budget sat in a passing test, so an implementation that never
  counts lines would pass everything.
- **Major** — the no-write-on-validation assertion used
  `Bun.file(dir).exists()` on a directory, which this runtime answers
  false to unconditionally (A10). Vacuous: it passes whether or not
  the implementation writes.
- **Minor** — the header attributed `enterStage` to instances.ts while
  every suite import names `./transitions.ts`.

Standing rulings from the same review: the review positive-half
asymmetry is the correct internal-only shape (negative half pinned,
owner increment 7 disclosed); window-not-tree `changed` semantics are
specified behavior; the 1.1 s sleep crosses the git `--since`
boundary.

Corrections applied pre-lock (the suite was never locked): the four
tests rewritten to the declared `red → green` edge from the current
stage, measured against red's entry snapshot, plus a new test pinning
denial of an undeclared edge between two existing stages
(`red → done` with no such edge); a lines-over-budget failure test
with numbers in evidence; a stat/ENOENT no-write assertion; and the
placement decision recorded — `enterStage` lives in transitions.ts
(transition application reusing instances.ts records and snapshot
internals), `listWorktreeFiles` stays in instances.ts exported for
reuse.

## Second round (2026-12-01, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No open findings.**

All four resolved, verified with line citations: no `enterStage` call
and no `from: "green"` remains in the four rewritten tests (the only
`from: "green"` is the intentional non-current-from denial test);
the undeclared-edge flow validates under the increment-1 schema;
the lines failure must come from line counting (one file changed, four
lines over three); the stat assertion is non-vacuous (a writing
implementation yields `"exists"`); the header matches the suite's
imports. Prior rulings undisturbed.

Not assessed or missing evidence (verbatim from the reviewer):

- Suite hash `79e1c69a…c40c4716` is stated at evidence line 57;
  SHA-256 cannot be recomputed with read-only tools.
- The fresh run was not witnessed; 174/31/809/205/1390 ms come from
  the supplied evidence file, corroborated statically where possible.
- Git state (no locked file modified) is supplied, not independently
  verified.

Outcome: the suite is locked (A11 in the contract's lock record).
Implementation — `transitions.ts` plus the additive instances.ts
exports — follows acceptance.
