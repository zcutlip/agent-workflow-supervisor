# Increment 11 — End-to-end live pass: closing gate

Three rounds, the registered workflow-reviewer, four-question
envelopes.

## What increment 11 was

The live end-to-end pass on a real project (filament): every earlier
increment pinned by unit tests, this increment proved the assembled
runtime against real work, and fixed what the live run broke.

## Live run evidence (the pass)

- `/ws-start` minted the instance: complete definition pin
  (builtin tdd: tier/path/sha256), non-null contract hash, stage
  red, adoption baseline at `63b6918`, cycle 1.
- red → green: the plugin executed the pinned `bun test` itself and
  captured 47 KB of first-hand output (224 pass / 41 fail, all
  not-implemented — the RED state the rule required). The reviewer
  judged the rubric (ledger `review-judged: pass`, seq 4) and the
  transition auto-advanced (seq 5) — no user grant needed on a
  clean gate.
- green → refactor: run rule captured exit 0 / 265 pass; the
  `written_before` chronology rule PASSED live (tests-before-impl
  from the write log — the project's namesake claim, proven); the
  scope rule failed on a user-authored `AGENTS.md` amendment, the
  gate parked for the user's informed grant (pending record with
  `results: ["green -> refactor#scope"]`), and the user granted via
  `/ws-transition` (ledger seq 7 `grant`, source `user-command`;
  seq 8 `stage-advanced`) — increment 7's parked grant path,
  verified live.

## Live-found defects fixed during the pass

1. `resolvePlaybook` read `policy.playbook` off the resolved object
   (nested at `policy.policy`) — null for every live caller.
2. Transition tool + grant handler passed the resolved policy where
   the raw shape is read — commands/paths unreadable to rules.
3. Fence + informed scope read the same wrong shape.
4. Write capture read event fields this host never delivers;
   rebuilt on `session.step.ended data.files` and
   `session.tool.called data.input.command`.
5. `startInstance` got the slim playbook result — the strict reader
   rejected the written record (badge blind, flow unreadable).
6. The advance path never took/released declared locks — wired into
   `advanceStage`.
7. Deterministic fail below enforce had no override path (A32);
   reviewer effort fired on failed gates.
8. Badge/gate desync — the badge now carries `gate:<outcome>` from
   the newest transition record; TUI failures toast.
9. A33 (closing-gate finding): A32's park also caught clean
   approval-declared edges, skipping their review before the grant;
   fixed (park requires an actual failure; review verdicts ride the
   pending record), pinned by a new combined review+approval test.

## Gate rounds

- Round 1: CONCERNS — the A32/approval-edge finding (major, real;
  §6 review-before-approval) → fixed with A33 (code + test +
  re-locked wiring.test.ts 46 tests) and doc wording.
- Round 2: CONCERNS — the wording fix produced the literal inverse
  ("only fires"); one-word correction.
- Round 3: SUPPORTS_TRANSITION, no findings — all four sharp
  questions supported; the record statement now matches the code.

## Limits, stated

Two items remain unproven-live, named as limits in the accepted
record: the lock take at red → green with an active manifest and
the fence denial naming it (this cycle's lock moment passed before
the `advanceStage` wiring landed — it rides filament's next cycle),
and the footer's `gate:` render (the filament TUI has not
restarted since the field landed).

Suite through the round: 392/392 (1293 assertions), 19 files;
`wiring.test.ts` re-locked at A33 (4960f4cd…).

Gate closed 2026-12-03 on the fenced verdict.
