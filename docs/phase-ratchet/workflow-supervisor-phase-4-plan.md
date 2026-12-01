# Workflow Supervisor — Phase 4 Build Plan

Status: proposed, not accepted. The execution order for the Phase 4
contract (`workflow-supervisor-phase-4.md`). Second revision, written
2026-11-30 after the plan audit found process contradictions, missing
integration, and re-bundled increments in the first version.

## The rules for every increment

1. One increment at a time. No increment starts until the previous one's
   implementation review lands.
2. Each increment runs the full ritual: RED suite → independent review →
   lock (hashes recorded) → implementation → independent review of the
   implementation.
3. No bundling. A suite pins one increment's behavior; an implementation
   commit implements one increment. An increment has one coherent
   acceptance surface.
4. No self-verification. The builder never grades its own work; every gate
   is an independent review.
5. The full suite is green at every increment boundary (94 pre-existing
   tests plus every locked new test). During an increment's RED phase,
   only that increment's new tests may fail; everything else stays green.
   Locked tests change only by recorded amendment.
6. Amendments are recorded in the contract with original wording, new
   wording, and reason — never silent rewrites — plus a fresh RED run
   against the amended tests, new hashes, and recorded results before
   implementation resumes.

## Review gates, operationalized

The two gate types share a reviewer and a verdict shape but differ in
inputs and artifact path. A RED gate reviews a test suite; an
implementation gate reviews built code against the tests it had to
satisfy. They never share a path, so one review can never overwrite the
other.

- Reviewer: an independent reviewer session (fresh context, read-only),
  never the builder, never this session reviewing itself.
- RED inputs: the increment's suite files, the exact contract sections
  it pins, and the raw RED run output (counts plus failure shapes).
  Artifact: `docs/phase-ratchet/<increment>-red-gate.md`.
- Implementation inputs: the implementation diff or commit, the locked
  suite files, the exact contract sections pinned by the increment, the
  raw GREEN/full-suite output (counts), and any required live-verification
  evidence (real state directories, host-side runs, supervised sessions)
  — with raw outputs or session references, not summaries.
  Artifact: `docs/phase-ratchet/<increment>-implementation-gate.md`.
- Verdict shape, both gates: written verdict (`SUPPORTS_TRANSITION |
  CONCERNS | INSUFFICIENT_EVIDENCE`) with per-finding
  Severity/Requirement/Evidence/Minimum-correction.
- Delivery: findings are filed as the next assignment's evidence in the
  gate file itself. No user relays reports.

A RED gate that returns CONCERNS stops the increment until the minimum
corrections land and the gate re-runs. An implementation gate that
returns CONCERNS sends the implementation back; the RED suite stands
unless the gate explicitly faults it.

## Supersession disposition (contract amendment, recorded here)

The bundled 30-test RED suite (`definition.test.ts`,
`transition.test.ts`, locked 2026-11-30) is superseded by the per-step
suites below: one suite cannot pin seven increments, and the attempt
produced tests that certified simplified shapes instead of the contract.
Both files are moved out of the test runner into
`docs/phase-ratchet/superseded/` as reference only; no new work is gated
on them and no implementation may cite them as its specification. The
seven first-attempt modules (`definition.ts`, `instance.ts`,
`transition.ts`, `rules.ts`, `run.ts`, `locks.ts`, `writelog.ts`) are
unaccepted scaffolding and are removed; per-step implementation recreates
whatever it needs. The `policy.ts` playbook-pointer field and the
`reviewer.ts` verified-rules line stay — additive, covered by the old
suite, and genuinely needed. Resulting baseline: 94 tests across 6 files.

## Increment 1 — Definitions core
Contract: §§2–4 (relevant parts), §15 step 1. Internal-only; integration
lands in increment 10.

- Built-in catalogue ported exactly: `tdd`, `bug-fix`, `scope-guard`,
  `contract-lock` with the companion's stages, rules, locks, roles,
  scope, and descriptions — not presence-only assertions.
- Companion schema adopted nearly whole: format marker, roles map,
  stages map with `next`/`terminal`/`starts_cycle`, scope, locks, start
  rules. Unknown fields rejected; unbound required roles rejected.
- File resolution by name; unresolvable name is absent below `enforce`,
  fail-closed in `enforce`.
- Pins: full resolved-definition hash, policy hash, tier/path/source,
  overrides recorded. Re-resolution detects mid-flight change (mismatch
  fails closed); reload records old→new.
- `extends`: one parent, no transitive chains; flat deterministic
  resolution.
- Role bindings: playbook roles bound to host agents.
- Policy: `playbook` pointer accepted; `paths`/`commands` bindings.
- Config-free behavior unchanged: equivalent review with no built-in
  loaded and no instance started.
- Config-read hardening: containment, regular-files-only, size cap,
  UTF-8, hash-over-bytes.

Done when: RED suite locked, implementation passes it plus the full
suite, and an independent review confirms the implementation against
the contract (not just the tests).

## Increment 2 — Definition authoring and catalogue
Contract: §2 (authoring), §15 step 2.

- Skill drafts from the nearest built-in; user approves before pins;
  hand and third-party authoring stay valid.
- Catalogue of the four built-ins as validated fixtures.
- Authoring contract documented (what the agent may draft, what the
  user must approve, what the validator enforces).

Done when: same ritual as increment 1.

## Increment 3 — Instances, snapshots, ledger
Contract: §§5, §15 step 3. Internal-only; integration lands in increment 10.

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

## Increment 4 — Transitions and deterministic rules (except `run`, `written_before`)
Contract: §§6–7, §15 step 4. Internal-only; integration lands in increment 10.

- Transition requests validated against the current stage and declared
  edges; unknown transitions and non-current stages denied with the rule
  named.
- Evaluation order: every deterministic rule runs, every failure
  recorded; review fires only if scope, locks, and every rule passed.
- `changed` (cycle-scoped, `min_files`), `diff_budget` (stage-since-entry
  with numbers, `roles`), `artifact` (exists plus constraints, never a
  diff), `committed` (tracked, identical, none untracked or modified,
  `min_files`, plus `since: "stage"`).
- Per-rule evidence persisted, keyed by rule ID.

Done when: same ritual as increment 1.

## Increment 5 — Run execution
Contract: §7 (`run`), §15 step 5. Internal-only; integration lands in
increment 10.

- The plugin executes the pinned command: lookup by bound command role,
  proposed 600 s timeout, `expect` (`"pass" | "fail" | integer`) and
  `output_matches` evaluation, truncation marked.
- Exit code, duration, and output persisted as rule evidence keyed by
  rule ID.
- First-hand plugin execution is authoritative; task-history correlation
  applies only to builder-supplied claims or markers.

Done when: same ritual, with command execution verified against a real
host-side run, not a fake executor alone.

## Increment 6 — Informed advisory
Contract: §9 (relevant parts), §15 step 6. Internal-only; integration
lands in increment 10.

- Same evaluation code with `enforced: false`; stage rubrics to the
  reviewer envelope; non-enforcing scope evaluation with persisted
  results on every informed checkpoint.
- Envelope lists mechanically verified rules.
- Contracted markers: exact marker from a contracted emitter flips
  state; echoes suppressed, malformed treated as absent.

Done when: same ritual.

## Increment 7 — Review and approval primitives
Contract: §§9–10, §15 step 7. Internal-only; production wiring lands in
increment 10 and live verification in increment 11.

- `review` primitive with the reviewer contract as built.
- `approval` primitive: user-only command, ledger record with source,
  optional per transition; narrow overrides (reviewer-failure denials
  only); clean auto-advance with recorded results as the deliberate
  divergence it is.
- Negative tests: grants bound to the exact instance and transition; a
  grant for one transition never satisfies another; builder-originated
  text never satisfies approval.

Done when: same ritual as increment 1; the live grant-path verification
below is owned by increment 11, not this one.

## Increment 8 — Locks
Contract: §11, §15 step 8. Internal-only; integration lands in increment 10.

- Hash manifest at lock time, write-deny through the permission hook,
  re-verified at every transition against the manifest (not the stage
  snapshot).
- Sanctioned reopen: user authorization, scoped temporary write
  permission, stage/cycle reset to RED entry, RED evidence required,
  replacement manifest written.

Done when: same ritual.

## Increment 9 — `written_before` and the durable write log
Contract: §8, §15 step 9. Last and heaviest, deliberately.
Internal-only; integration lands in increment 10.

- Durable hash-chained log under `.opencode/workflow-state/`, verified
  on read, ordering by sequence number with time as metadata.
- Shell-write classifier as the first capture net (turnstile exclusion
  list included); unobserved paths grade `unknown` below `enforce`,
  deny in `enforce`.
- The `written_before` rule over the log, cycle-scoped, driven by role
  bindings — never filename heuristics.

Done when: same ritual, with restart survival verified (kill the host
mid-cycle, show the log intact and the chain verifying).

## Increment 10 — Core runtime wiring
Contract: §12 (routing, proxy limit, collab auto-off), §15 step 10.
Production integration with live wiring verification (behavior
reachable from the running server, not wired fakes alone).

- Wire every increment into the running plugin: policy pointer through
  resolution, instance tracking on events, transition evaluation on
  triggers, gates enforcing in `enforce`.
- Stage-driven routing: declarations gain `driven: user | agent`;
  contract-file routing limited to legacy sessions without stage
  declarations; collab switches off automatically at stage transitions.
- Preserved runtime behavior, each with acceptance tests: chore-turn
  skip, no-op claims judging, episodes, mute, wakes, verdict badge,
  settle/defer honesty, incident log.

Done when: same ritual as increment 1, against live plugin wiring
(behavior reachable from the running server, not wired fakes alone).

## Increment 11 — End-to-end gate and grant path
Contract: end-to-end verification, §15 step 11.

- Live grant-path verification: the approval grant verified end to end
  on a supervised session (badge, report, ledger entry; builder hears
  nothing).
- End-to-end gate: policy → definition → instance → transition →
  review/approval → locks/write log on a supervised project, plus proof
  that config-free projects remain unchanged (equivalent review, no
  instance, no behavior change).

Done when: same ritual, with the end-to-end pass witnessed on a live
supervised session.

## Contract amendment recorded here

Build order section 15 is amended from 7 steps to the 11 increments
above: authoring/catalogue split out, run execution split out, core
runtime wiring and the end-to-end gate added as final increments.
Reason: the audit showed bundled increments certify simplifications;
each increment needs one coherent acceptance surface. (The RED suite
lock for the bundled suite stands as history; it gates nothing.)

## What is explicitly not in this plan

- Unattended operation (deferred deliberate divergence; attended
  assumed throughout).
- Mixins and multiple inheritance (deferred; single parent only).
- The authoring skill's catalogue beyond the four built-ins.
- Migration tooling for the two live projects beyond the one-pointer
  upgrade path — one pointer plus only the bindings the selected
  playbook requires (manual, when they opt in).
