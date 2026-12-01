# Increment 1 — Definitions core: implementation gate

Two rounds, both by fresh fenced workflow-reviewer sessions with the
four-question envelope.

## First round (2026-11-30) — CONCERNS, one major finding

**Verdict: CONCERNS.** Everything else verified: the built-ins match the
companion catalogue verbatim; both disclosed mid-run corrections (the
name-vs-file check moved last; user-tier containment retargeted to the
user root per §2.1's exemption) are real and correct; mechanics
consistent (55 tests, all named surfaces exported, paths/commands in the
policy's allowed set, counts reconcile).

The finding: the `artifact` rule's nested spec was the only schema level
without unknown-field rejection — `{ artifact: { role: "contract",
nonempty: true, bogus: 1 } }` and `{ artifact: {} }` were both accepted,
contradicting companion §4's "unknown fields are rejected at every
level." The locked suite's unknown-field test covers only top-level and
stage levels, so it did not catch this.

Correction applied (validator only, no suite change): the artifact
branch gained the same Object.keys allow-list loop as its
written_before/diff_budget siblings (role, path, nonempty, sections) and
a requirement for exactly one of role or path. Suite unchanged at
149/149, 493 assertions.

Two interpretation notes recorded by the reviewer, standing as written:
- For `extends` children the pin hash is over the child file bytes, not
  the merged definition; this follows the locked suite's explicit
  full-file-hash assertion, and correcting it would conflict with a
  locked test.
- Companion §2.1 also names the policy and contract as files subject to
  the same read hardening; the pre-existing policy.ts reads are outside
  this increment's additive changes and unpinned by A6.

## Second round (2026-11-30, follow-up to the same session) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No outstanding findings.**

The resolved finding, path-traced by the reviewer:

- Requirement: companion §4 "Unknown fields are rejected at every
  level", plan Increment 1 bullet 2, and the reviewer's minimum
  correction.
- Evidence: `definition.ts:346-350` rejects any spec key outside role,
  path, nonempty, sections; `definition.ts:352-354` requires exactly one
  of role/path.
- Path trace, bogus key: keys role/nonempty pass the allow-list, `bogus`
  fails at the allow-list loop → DefinitionError. Rejected.
- Path trace, empty spec: neither-present fires → DefinitionError.
  Rejected.
- Sanctioned shape: `{ artifact: { role: "contract", nonempty: true } }`
  (the only locked fixture using artifact) remains valid.

Not assessed or missing evidence (verbatim from the reviewer):

- Cannot re-run the suite or verify hashes/git state (read-only); the
  supplied 149/0/493/7 result stands, and the evidence file discloses
  that a runtime probe was blocked by the author session's shell fence —
  verification here is static, consistent with the prior gate.
- Minor bookkeeping only, non-blocking: the evidence file's line count
  for definition.ts was stale after the fix; corrected to 866.
- The two interpretation notes (extends-child pin hash follows the
  locked full-file-hash assertion; policy/contract §2.1 hardening is
  pre-existing out-of-scope code) stand as written, per the envelope.

Outcome: Increment 1's implementation gate closes. The increment is
complete per the plan's ritual: RED suite locked (A6) → implementation →
independent review of the implementation.
