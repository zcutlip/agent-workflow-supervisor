# Increment 9 — Write log, classifier, `written_before`: amendment gate (A22)

One round, by the same fenced workflow-reviewer session (third
round on this increment) with a four-question envelope.

## (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. One minor, non-blocking.**

Both rewrites pin the mode split the graded-strictness contract
requires, the fixtures exercise the real blind spot, the header
matches the implementation's role-set semantics, and the 19-line
growth is fully accounted for. No other test file moved.

- **Non-role test** — pinned in both modes (`unknown` unenforced,
  `fail` enforced, no filename on the fail side). A wrong
  implementation treating `docs/notes.md` as first-role would
  return `pass`, failing both assertions.
- **Flagged-path test** — `test/gen.mock.ts` in exactly the
  flagged+existing+role-matching+eventless configuration with an
  observed then-change. Both modes pinned with the file named.
- **Header** — states role-matching flagged paths join their role
  sets, no-role flagged paths are irrelevant, eventless ones are
  unobserved. Matches the implementation exactly.
- **Scope** — +19 lines accounted for precisely; the other nine
  tests and all positions unchanged. The old expectations would
  fail for the stated reason (vacuous-pass on the role-less
  fixture; unknown-under-enforce contradicting the strict branch).

One minor recording gap (fixed at re-lock): the evidence note
called the re-capture "comment and fixture-only" when both tests
gained assertions — reworded to "assertions, fixtures, and
header". The contract record was already accurate.

Not assessed or missing evidence (verbatim from the reviewer):

- "332/332 with 1160 assertions" is taken as stated per the
  envelope; only "332/332 on the amended suite" appears in
  readable files — "1160" is not present in any supplied
  document. Read-only tools cannot re-run the suite.
- Hashes cannot be recomputed with read-only tools.
- Raw pre-fix and post-fix run output not supplied; the "failed
  pre-fix" and green claims are accepted from the record and
  checked only for consistency against the code.
- Git state (only the named files touched) taken from supplied
  status; read-only tools cannot verify it.
- Pre-existing and out of scope: the suite header still says "No
  implementation exists" although chronology.ts now exists; this
  line is unchanged from the prior round and is not part of A22.

Outcome: the amended suite re-locks under A21/A22. The
implementation gate follows.
