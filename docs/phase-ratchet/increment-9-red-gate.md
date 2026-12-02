# Increment 9 — Write log, classifier, `written_before`: RED gate

Two rounds, by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS.** One blocking, one major, two minor findings:

- **Blocking** — the writes fixtures contradicted the suite's own
  rule: relative `path:` fixtures throughout while pinning that
  non-absolute paths record nothing. No single implementation
  could turn all 13 green.
- **Major** — no test asserted the `at` timestamp, so an
  implementation omitting time-as-metadata would pass a suite
  whose plan bullet requires it.
- **Minor** — the writes header claimed 14 tests for a 13-test
  file.
- **Minor** — the classifier header claimed the diff backstop
  catches test-run writes while the chronology header admits the
  diff misses ignored files: the justification overstated
  coverage.
- Standing rulings: unknown-rides-to-granted matches the
  permissive rollout (fail-closed preserved in enforce and on
  corruption); cross-cycle ordering excluded by cycle scoping;
  the A20 tests pin outcomes that force log-reading and
  changed-set computation, but who writes markers/stats
  paths/computes the set is assumed wiring, not independently
  pinned.

Corrections applied pre-lock: every recordWrite fixture absolute
under the worktree (relative expectations unchanged; the
non-absolute rejection pin kept); whole-seconds `at` asserted on
both write entries and the shell entry; header count corrected;
header reworded to name the residual blind spot with the no-verbs
decision intact.

## Second round (2026-12-01, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

All four resolved with line citations: absolute-only fixtures
except the deliberate rejection pin; `at` in the companion's
whole-seconds format matching the host `utcNow`; 13 blocks;
blind-spot named without weakening any test. Chronology and
transitions byte-identical to the prior round; the line growth
(188→192, 104→108) accounted for exactly by the corrections.
RED shape holds (293/39, all 39 on missing modules — the
`expect()` count unchanged because every new test throws at its
dynamic import).

Not assessed or missing evidence (verbatim from the reviewer):

- Hashes cannot be recomputed with read-only tools; stated as
  re-captured, accepted per supplied status.
- Raw RED output was not supplied; shape and failure
  decomposition verified by inspection of the suites and the
  evidence note, not by re-running.
- Git state (only the four named files touched) taken from
  supplied status; read-only tools cannot verify it.

Outcome: all four suites are locked (A21 in the contract's lock
record). Implementation — `writes.ts`, `classify.ts`,
`chronology.ts`, the transitions.ts `written_before` branch, the
`enterStage`/`startInstance` cycle markers — follows acceptance.
