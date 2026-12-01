# Increment 1 — Definitions core: RED gate

Reviewed 2026-11-30 by the workflow-reviewer (fresh fenced session,
read-only). Assignment: does the new 51-test suite correctly pin the
increment's contracted behavior, failing only on missing surfaces and
the two designed live-policy failures, with no implementation smuggled
in and no locked test touched?

**Verdict: SUPPORTS_TRANSITION. No findings.**

Verification performed (static, against files rather than claims):

- Test count confirmed: exactly 51 tests; 7 files total, consistent
  with the 145-test full-suite RED run.
- All four built-in deep-equal constants match
  docs/claude-port/workflow-format.md §10 field-for-field.
- Schema/validation assertions map to companion §§2.1, 2.2, 2.3, 4, 5,
  and 8; the four disclosed divergences (.opencode/workflows/ paths,
  the no-config floor, single-parent extends, host-bound parts,
  by-primitive-type overrides within (m)) are consistent with the
  contract §§2–4.
- Failure mechanisms confirmed statically: `definition.ts` absent from
  the plugin directory (47 missing-module failures); `policy.ts`'s
  allowed-field set excludes `paths` (2 live PolicyError failures at the
  parser).
- The two regression guards are genuinely green on the current tree.
- Decomposition holds: 94 + 51 = 145; 96 pass = 94 + 2 guards; 49 fail
  = 47 + 2, matching the raw RED evidence at
  .opencode/workflow-review/increment-1-red.txt.
- No implementation smuggled: the suite imports only bun:test, node
  builtins, and the shared contract-support helpers.

Not independently verified (reviewer is read-only, no git): the
working-tree provenance claim (only the new file untracked, locked
files unmodified) rests on the supplied provenance; the suite run was
verified statically, not re-executed.

Outcome: suite locked. See the contract's lock record (Amendment A5)
for the hash and RED counts.
