# Increment 6 — Informed advisory: RED gate

Two rounds, by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS.** Mechanically sound and satisfiable (14
failures decomposing 9 + 4 + 1, 4 guards genuinely green, fixtures
validating), but one pinned decision contradicted the contract.

- **Major** — the suite pinned the companion's pending rule for the
  clean informed case ("granted and denied both become pending"),
  contradicting the recorded §10 divergence: clean no-approval
  transitions advance on recorded results. Would have forced
  Increment 7 to amend a locked test for its own agreed behavior.

Standing rulings from the same review: pending authorized generally;
validation-denied carve-out sound; marker wiring deferred to 10 is
the plan's staging; locks-declared informed stays deferred.

Correction applied pre-lock: clean no-approval test pins granted;
new approval-rule test pins pending (declared rule routes there);
outcome mapping denied > pending-on-fail-or-approval > deferred >
granted, per §10. No contract change — the suite now matches §10
as written. Suite grew 18 → 19 tests.

## Second round (2026-12-01, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

The clean/approval pins mutually consistent under the mapping
(fail-plus-approval hits pending twice, never deferred/granted);
the approval test pins nothing increment 7 owns (enforced:false and
outcome only, never grant semantics); RED uniformity holds (15 fail
on missing imports/surfaces, 4 guards green).

Residual, cleaned before lock (non-blocking): the suite preamble
still described the companion pending rule the decisions override;
reworded to state the §10 override up front. Comment-only change;
RED shape identical, hash re-captured.

Not assessed or missing evidence (verbatim from the reviewer):

- Suite hash stated as computed; cannot be recomputed with
  read-only tools. Raw counts likewise taken from supplied
  evidence, corroborated by exact static decomposition.
- Git state supplied, not independently verifiable.

Outcome: the suite is locked (A14 in the contract's lock record).
Implementation — `enforced` in transitions.ts, rubric in the
envelope, markers.ts — follows acceptance.
