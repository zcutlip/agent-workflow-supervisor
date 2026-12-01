# Workflow Supervisor — Phase 4 Build Plan

Status: proposed, not accepted. The execution order for the Phase 4
contract (`workflow-supervisor-phase-4.md`). Written 2026-11-30 after the
implementation audit found the first GREEN attempt was scaffolding that
passed its own weak tests: one bundled suite, one bundled implementation,
no per-step gates.

## The rules for every increment

1. One increment at a time. No step starts until the previous one's
   implementation review lands.
2. Each increment runs the full ritual: RED suite → independent review →
   lock (hashes recorded) → implementation → independent review of the
   implementation.
3. No bundling. A suite pins one increment's behavior; an implementation
   commit implements one increment.
4. No self-verification. The builder never grades its own work; every gate
   is an independent review.
5. The full suite stays green throughout (94 pre-existing tests plus every
   locked new test). Locked tests change only by recorded amendment.
6. Amendments are recorded in the contract with original wording, new
   wording, and reason — never silent rewrites.

The bundled 30-test RED suite (`definition.test.ts`,
`transition.test.ts`, locked 2026-11-29) is superseded by the per-step
suites below. It stays on disk as an integration sketch, but no new work
is gated on it and no implementation may cite it as its specification.
Its lock record stands as history.

## Increment 1 — Definitions and policy
Contract: §§2–4 (relevant parts), §15 step 1.

- Definition loading: built-in catalogue (all four), file resolution by
  name, unresolvable-name behavior (absent below `enforce`, fail closed
  in `enforce`).
- Validation: stages, initial, transitions, rule primitives; unknown
  targets and primitives named in the error.
- Pins: full resolved-definition hash (not name-and-stages), policy hash,
  tier/path/source, overrides recorded.
- `extends`: one parent, no transitive chains; resolution stays flat and
  deterministic.
- Role bindings: playbook roles bound to host agents (implementer, reviewer,
  test runner, committer); fixed mapping only as host defaults.
- Policy: `playbook` pointer accepted; `paths`/`commands` bindings;
  config-free behavior unchanged (equivalent review, no built-in loaded,
  no instance started).
- Authoring: skill draft with user approval before pins; catalogue of the
  four built-ins as validated fixtures.
- Config-read hardening: containment, regular-files-only, size cap, UTF-8,
  hash-over-bytes.

Done when: RED suite for the above is locked, implementation passes it
plus the full suite, and an independent review confirms the implementation
against the contract (not just the tests).

## Increment 2 — Instances, snapshots, ledger
Contract: §§5, 15 step 2.

- Instance lifecycle: start (baseline, pins, start rules/locks, enter
  `initial`, cycle 1); terminal end stops supervision with explicit
  review still available; restart only by user command; `current`
  tracking; starting while active is refused.
- Stage-entry snapshots: manifest of paths plus content hashes, read and
  hashed as file bytes by the plugin; diff since entry, not since HEAD.
- State: mutex, atomic writes, exclusive-create claims, hash-chained
  ledger; checkpoint-ID formula kept (`cp-`-prefixed) as recorded.

Done when: same ritual as increment 1, with persistence verified against
real state directories (not fakes alone).

## Increment 3 — Transitions and deterministic rules (except `written_before`)
Contract: §§6–7, 15 step 3.

- Transition requests with evaluation order: every deterministic rule
  runs, every failure recorded; review fires only if scope, locks, and
  every rule passed.
- `changed` (cycle-scoped), `diff_budget` (stage-since-entry with numbers),
  `artifact` (exists plus constraints, never a diff), `committed`
  (tracked, identical, none untracked or modified, plus `since: "stage"`).
- `run`: the plugin executes the pinned command (600 s aligned default,
  environment still draft-to-confirm), persists exit/duration/output
  keyed by rule ID with truncation marked. First-hand execution is
  authoritative; task-history correlation is for builder claims only.

Done when: same ritual; command execution verified against a real
host-side run, not a fake executor alone.

## Increment 4 — Informed advisory
Contract: §9 (relevant parts), §15 step 4.

- Same evaluation code with `enforced: false`; stage rubrics to the
  reviewer envelope; non-enforcing scope evaluation with persisted
  results on every informed checkpoint.
- Envelope lists mechanically verified rules.
- Contracted markers: exact marker from a contracted emitter flips state;
  echoes suppressed, malformed treated as absent.

Done when: same ritual.

## Increment 5 — Review and approval primitives
Contract: §§9–10, 15 step 5.

- `review` primitive with the reviewer contract as built.
- `approval` primitive: user-only command, ledger record with source,
  optional per transition; narrow overrides (reviewer-failure denials
  only); clean auto-advance with recorded results as the deliberate
  divergence it is.

Done when: same ritual, with the grant path verified end to end on a
supervised session (badge, report, ledger entry; builder hears nothing).

## Increment 6 — Locks
Contract: §11, §15 step 6.

- Hash manifest at lock time, write-deny through the permission hook,
  re-verified at every transition against the manifest (not the stage
  snapshot).
- Sanctioned reopen: user authorization, scoped temporary write
  permission, stage/cycle reset to RED entry, RED evidence required,
  replacement manifest written.

Done when: same ritual.

## Increment 7 — `written_before` and the durable write log
Contract: §8, §15 step 7. Last and heaviest, deliberately.

- Durable hash-chained log under `.opencode/workflow-state/`, verified on
  read, ordering by sequence number with time as metadata.
- Shell-write classifier as the first capture net (turnstile exclusion
  list included); unobserved paths grade `unknown` below `enforce`,
  deny in `enforce`.
- The `written_before` rule over the log, cycle-scoped.

Done when: same ritual, with restart survival verified (kill the host
mid-cycle, show the log intact and the chain verifying).

## What is explicitly not in this plan

- Unattended operation (open question; parks-safely is the current
  posture, full autonomy undecided).
- Mixins and multiple inheritance (deferred; single parent only).
- The authoring skill's catalogue beyond the four built-ins.
- Migration tooling for the two live projects beyond the one-pointer
  upgrade path (manual, when they opt in).
