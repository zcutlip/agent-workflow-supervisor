# Increment 2 — Definition authoring and catalogue: implementation gate

Two rounds, both by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-11-30) — CONCERNS

**Verdict: CONCERNS.** Fidelity, mechanics, and completeness for
bullets (b)–(e) verified: `tdd.jsonc` checked field-for-field against
its in-code constant with the suite's deep-equal round as mechanical
proof for all four; the skill present at its pinned path with all six
obligation substrings; the new files pure data/prose with no imports;
no runtime wiring claimed, matching the plan's acceptance.

One major finding: the skill's drafting guidance was unexecutable as
written — it told readers to override parameters by primitive type "in
the project policy", but the engine has no such mechanism reachable
from the policy: `parseWorkflowPolicy` rejects an `overrides` key as an
unknown field, and the by-primitive-type patching (`applyOverrides`)
rides `resolveDefinition`'s internal `overrides` input only. A user
following the sentence gets a `PolicyError`. The only definition-file
override is the shallow top-level merge, which replaces whole sections
— the very restating the sentence told readers to avoid.

Correction applied (prose only, no suite change): the passage now
states the three mechanisms as they are — the shallow merge in the
definition file (named fields replace the parent's; restating a
section replaces it wholesale), parameter-level overrides as an engine
resolution mechanism recorded alongside the pin whose user-facing
entry point arrives with the runtime wiring, and the policy carrying
only the playbook pointer plus `paths`/`commands` bindings. All six
pinned substrings intact; suite unchanged at 155/155, 517 assertions.

## Second round (2026-11-30, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

The resolved finding, with every mechanism claim traced to engine lines
by the reviewer: shallow merge at definition.ts:634-635; applyOverrides
patching at :677-693, called only from resolveDefinition's
input.overrides at :729/:761; overrides recorded in pins at :784-798;
`overrides` rejected as an unknown definition-file key at :398-400; the
policy carrying no overrides field with unknown keys rejected at
:190-204. The deferral of the user-facing entry point to runtime wiring
matches the plan's increment 10 sequencing. Six substring pins confirmed
present at SKILL.md:8, 11, 44, 46, 53, 59. No new defects introduced by
the correction.

Not assessed or missing evidence (verbatim from the reviewer):

- Suite not re-run (read-only). The supplied 155 pass / 0 fail / 517
  assertions / 8 files, unchanged after the prose fix, stands as
  stated; the six substring pins were verified statically to survive
  the rewrite.
- Git state not independently verified; "nothing else changed" stands
  as supplied and is consistent with the files read.

Outcome: Increment 2's implementation gate closes. The increment is
complete per the plan's ritual: RED suite locked (A7) → implementation
→ independent review of the implementation.
