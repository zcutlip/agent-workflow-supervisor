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

**Superseded 2026-11-30 (Amendment A6):** the independent audit found
two tests that could never go green — an async rejects-matcher around
the synchronous parseWorkflowPolicy, and a reload fixture that was
itself invalid — plus three coverage gaps this gate never asked about
(hash isolation, real user-tier precedence, four missing negatives).
The verdict above verified fidelity and mechanics only; the
satisfiability and completeness questions were not in its assignment,
and it did not ask them. The suite is amended per A6 in the contract's
lock record; the re-review below governs.

## Post-A6 re-review (2026-11-30)

Reviewed by a fresh fenced workflow-reviewer session with the
four-question envelope (fidelity, completeness, satisfiability,
mechanics). Assignment: break the suite, not bless it.

**Verdict: SUPPORTS_TRANSITION. Findings: none.**

By question, as verified:

- **Fidelity — supported.** The four deep-equal constants match
  workflow-format.md §10 field-for-field; schema, pins, extends, parts,
  and hardening assertions trace to companion §§2.1, 2.2, 2.3, 4, 5, 8;
  the header's divergences match the contract §§2–4.
- **Completeness — supported.** Reverse walk of the nine plan bullets
  (workflow-supervisor-phase-4-plan.md:78-96): every bullet has a test
  or assertion; none lacks one. Config-free runtime equivalence is
  explicitly deferred to increment 10 per the plan.
- **Satisfiability — supported.** The five A6 corrections hold.
  Matcher audit: every `.rejects` wraps an async function; every sync
  `toThrow` wraps a sync function. Fixture audit: `customFlow()` is
  valid under §§4/5/8; every override is a deliberate
  single-violation error or a valid variant. The negative policy test
  fails on its command assertion first, so RED is for the intended
  missing-validation reason.
- **Mechanics — supported.** definition.ts absent from the plugin
  directory (51 import failures); the parser's allowed-field set
  excludes paths (2 live PolicyErrors); counts reconcile (53 fail =
  51 + 2; 96 pass = 94 + 2 guards; 149 total); imports are bun:test,
  node builtins, and contract-support helpers only; the A6 hash is
  identical in the evidence file and the lock record.

Not assessed or missing evidence (verbatim from the reviewer):

- Working-tree provenance (three tracked files modified, no locked
  suite modified, evidence file gitignored) cannot be verified with
  read-only tools; rests on the supplied provenance.
- Suite sha256 `3b9a3097…2e0` cannot be recomputed without running a
  hash command; only cross-document consistency was checked.
- The raw run (149/96/53, 387 expect() calls) was not re-executed;
  only static decomposition and mechanism checks were performed.
- User-tier files are assumed exempt from §2.1 containment (needed
  for the two-tier fixture to be valid); this is explicitly allowed
  by §2.1 and therefore satisfiable.

Outcome: the amended suite (A6) is the locked baseline for
implementation.
