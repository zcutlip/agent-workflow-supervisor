# Increment 2 — Definition authoring and catalogue: RED gate

Two rounds, both by the same fenced workflow-reviewer session with the
four-question envelope (fidelity, completeness, satisfiability,
mechanics).

## First round (2026-11-30) — CONCERNS

**Verdict: CONCERNS.** The catalogue half verified sound: all six tests
satisfiable, failing only on the missing shipped files, counts matching
the RED evidence (155 total, 149 pre-existing green, 6 fail), imports
confined to the established surfaces. Blocked by:

- **Major** — the plan's third acceptance bullet ("Authoring contract
  documented — what the agent may draft, what the user must approve,
  what the validator enforces") had no pin at all, and two bullet-1
  clauses were partial (timing without approver identity; third-party
  without hand). Three substrings were not adequate pinning for an
  enumerated documentation contract.
- **Minor** — the suite header cited a recalled reviewer-instructions
  precedent for the shipping paths that the repo does not contain; the
  plan names no paths, so placement is the suite's chosen acceptance
  surface, not a recorded decision.

The reviewer's not-assessed section also caught an invented explanation
in the evidence file: the claimed "readFile then cp" double-throw cause
for the 12-ENOENT grep count contradicted the suite's actual code (cp
lstats its source once; no readFile on the source). The count was
grep-verified; the cause was fabricated.

Corrections applied pre-lock (the suite was never locked, so no
amendment): the skill test pins all six obligations (the three
documentation pins plus "The user approves the definition before it is
pinned" and "Hand-written and third-party definitions remain fully
valid"); the header's authority is the plan text alone; the evidence
file records the verified decomposition — 6 throws (1 scandir, 4 lstat
from cp, 1 open), each printing ENOENT twice, hence 12 grep hits — and
names the earlier explanation as invented.

## Second round (2026-11-30, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

Both findings resolved, verified with line citations: every enumerated
plan obligation now has a pin (:65-:72), none satisfiable vacuously —
the three documentation pins are distinct enumeration phrases tied to
specific nouns, the clause pins are sentence-level with the obligation
semantics embedded; the header's authority claim is the plan text
alone; the evidence file's corrected decomposition matches the suite's
code paths (readdir → scandir, cp → lstat, readFile → open).

Static re-verification held: the shipped workflows/ and skills/
directories remain absent (26-entry listing unchanged), all six tests
throw before any expect, counts internally consistent (149 + 6 = 155,
493 assertions), imports unchanged.

Not assessed or missing evidence (verbatim from the reviewer):

- Raw bun output is not supplied. The syscall decomposition
  (`scandir`/`lstat`/`open`) and the "12 grep hits = 2 prints per
  throw" claim are the author's reading of that output; the 1:1 mapping
  to code paths and the assertion count are statically confirmed, but
  the raw text is not.
- Suite sha256 `3ad9c812…` and git state (only `authoring.test.ts`
  untracked, no locked file modified) cannot be computed or checked
  with read-only tools; both stand as supplied.

Outcome: the suite is locked (A7 in the contract's lock record).
Implementation — the four catalogue fixtures and the authoring skill —
follows acceptance.
