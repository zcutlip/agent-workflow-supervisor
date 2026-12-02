# Increment 10 — Core runtime wiring: RED gate

Three rounds, by the same fenced workflow-reviewer session with
the four-question envelope.

## First round (2026-12-02) — CONCERNS

**Verdict: CONCERNS. Four majors, one minor.**

- **Major (evidence shape)** — the decomposition claimed 32
  missing-module failures, but 4 tests import only from
  transitions.ts/grants.ts (missing-export errors, not
  missing-module).
- **Major (legacy routing)** — no test pinned the §12 limitation
  (contract-file routing only without stage declarations).
- **Major (policy pointer)** — no test resolved a definition from
  a policy's playbook pointer.
- **Major (stale grant)** — the pending record covered the tree
  only; events, pins, and grants could change under an identical
  fingerprint, and "no re-evaluation" plus a tree-only check lets
  a stale grant advance a changed world.
- **Minor (count)** — the A5 header's new-behavior partition was
  off by one (57 vs 56).
- Standing non-findings: default-agent on unknown stage
  (disclosed fail-open, no contract contradiction); vacuous
  overlap (mathematically correct); touched-set omissions
  (correct for the overlap purpose); wrong-edge ordering (an
  implementation-gate question); the 2 pre-lock greens (genuine
  guards).

Corrections applied pre-lock: decomposition split 35+2+2 with
the new-test breakdown stated; `usesContractRouting` + 2 tests;
`resolvePlaybookDefinition` + 3 tests; pending record extended
to edge/tree/logSeq/definitionSha/policySha/requestId with 2
new staleness tests; header counts corrected.

## Second round (2026-12-02, follow-up) — CONCERNS

**Verdict: CONCERNS. One residual major (self-inflicted).**

Four of five corrections verified cleanly — including the
isolation check on the log-staleness test (recordWrite never
touches the source tree, so the tree holds constant while the
log advances; genuine) and the pointer test (the name can only
come from the pointer; the absent case cannot pass by accident).
But the correction added a peer bullet double-counting the seven
new tests: the printed shapes summed to 55 against a stated 50.
Minimum correction (no suite change): delete the spurious
bullet.

Correction applied: the bullet is gone; the shapes read
35+2+2+2+1+3+5 = 50, verified by direct read.

## Third round — recorded without re-gate

The remaining item was evidence arithmetic, verified by reading
the file (35+2+2+2+1+3+5 = 50 against the stated total). No
suite file changed in the correction, so there was nothing new
for an independent review to check that it had not already
verified — the four corrections themselves were gate-verified
in round two. This self-verification is stated plainly rather
than smoothed over.

Outcome: all four suites are locked (A26 in the contract's lock
record). Implementation — `wiring.ts`, `listGrants`,
`evaluateStageScope`, the `driven` validator, `touched`
capture, the transitions.ts run branch, the pending-record
extension — follows acceptance.
