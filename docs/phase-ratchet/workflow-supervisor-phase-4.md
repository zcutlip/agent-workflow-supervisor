# Workflow Supervisor — Phase 4 Contract (deterministic gates)

Status: draft, not accepted. This is the design the Phase 4 RED suite is written against.

Inputs: the companion workflow format (adopted nearly whole), our settled positions (a) through (p) in `workflow-supervisor-gap-audit.md`, and the turnstile lessons verified against upstream. Where this document and the companion format disagree, the audit names the divergence and this document follows the audit.

## 1. What Phase 4 is

Today the supervisor observes, reviews, and steers, but the user is the only gate: grants happen by chat, backed by nothing mechanical. Phase 4 adds a gate the plugin enforces — a transition the engine refuses until its rules pass — while leaving everything advisory exactly as it is. Projects without a playbook feel nothing; projects with one get mechanical transitions in `enforce` and informed grants everywhere else.

Out of scope: grants the engine makes on its own while unattended (the design assumes the user is present; the companion's `supervision` attended/unattended field is deferred as a deliberate divergence — attended operation is assumed throughout), mixins and multiple inheritance (single parent only, per (o)), and any change to the observation and steering layers beyond the mapping in §12.

## 2. Playbooks (definitions)

A playbook is a machine-readable file naming a project's stages, the order they run in, the rules each transition checks, and the commands that prove each gate. We adopt the companion schema, primitives, evaluation order, transition records, pins, ledger shape, and all four built-ins (`tdd`, `bug-fix`, `scope-guard`, `contract-lock`) nearly whole.

Deliberate differences, all settled:

- Below `enforce`, a missing or unresolvable playbook is not an error. Review falls back to contract-only with no transitions and the user as the whole gate (a). A playbook that is present upgrades advisory to informed (a2).
- State and policy live under `.opencode` (`workflow.jsonc`, `workflow-state/`), not `.workflow`. The contract carries the one-line mapping.
- Built-in parameters are overridable, recorded alongside the pin (m). Inheritance is one parent with no transitive chains; resolution stays flat and deterministic (o).
- Terminology: this contract says playbook where the companion says definition; they name the same file. Recorded as a deliberate divergence from the adopted glossary.
- The resting default is scope-guard (c): contract-only review with optional off, named by the `scope-guard` built-in. Config-free policies get the equivalent review with no built-in loaded and no instance started; existing behavior is unchanged.
- Authoring follows (g): the skill drafts from the nearest built-in, the user approves before pins, and hand or third-party authoring stays valid. The skill and its catalogue ship as a build step with its own contract tests.

## 3. Roles (who plays each part)

A playbook names parts; the engine does not invent agents. The binding for this host:

- implementer → `build` (the default primary; same session throughout, per (j))
- reviewer → `workflow-reviewer` (fresh context per review, unchanged)
- test runner → `test` (delegated runs as today)
- committer → `commit` (exclusive commit route as today)

No dedicated per-stage agents: one builder throughout, and the engine switches what that builder may do as stages change (j).

## 4. Policy and the upgrade path

`workflow.jsonc` stays exactly as today and keeps working with no changes — no flag day. A project opts into gates by gaining playbook fields: a pointer to its playbook plus `paths`/`commands` bindings, and only those a playbook requires. Config-free policies stay exactly as today.

The two live projects graduate the same way when they want gates: one pointer plus only the bindings the selected playbook requires — no rewrite of anything else. Filament's playbook follows its existing stage rules; rag-mcp's follows its issue-branch rules. Until then both run unchanged.

## 5. Instances, snapshots, and stage tracking

Enforcement state lives in `.opencode/workflow-state/instances/`, one record per playbook run, following the companion layout. A transition is requested against an instance, never against a bare session.

Every stage entry takes a snapshot: a manifest of file paths plus content hashes, taken by the plugin reading and hashing file bytes directly and stored in state. At transition time the engine compares the current tree against the entry manifest — that comparison is what scope checks and per-stage change budgets run on. It works across uncommitted RED→GREEN flows, where comparing against the last commit cannot tell one stage's changes from the next.
Instance lifecycle follows the companion: start records the adoption baseline, pins the definition and policy, evaluates `start` rules, takes `start` locks, enters `initial`, and begins cycle 1; entering a terminal stage sets ended and supervision stops with it — no turn checkpoints, while an explicit user-requested review still runs; restart happens only by the user start command with the ended instance kept on disk for audit; `current` names the most recent instance, and starting while one is active is refused.
Checkpoint IDs keep the existing `cp-`-prefixed NUL-joined formula for continuity with deployed state — a deliberate divergence from the companion's bare-hex JSON-array hash.

## 6. Transition requests and evaluation order

A transition is a request naming the instance, the target stage, and (for question-asks) nothing else the builder can touch. Evaluation runs in fixed order; every deterministic rule runs and every failure is recorded:

1. Scope and lock checks against the entry snapshot.
2. Every deterministic rule, each with its evidence persisted.
3. The independent review, but only if scope, locks, and every deterministic rule passed — reviewer effort never fires on an already-denied transition.
4. Approval, last, by the user, with every result in hand. Approval rules are optional per transition: clean transitions advance without summoning anyone (f).

The question-ask channel (`/ws-review <question>`, A19) is unchanged by all of this: a judgment-only request whose verdict lands report-only and never reaches the builder.

## 7. The deterministic rules

- `changed`: files in the role changed during the current cycle — one pass through a repeating part, e.g. one red-green-refactor loop; instance start begins cycle 1, transitions into `starts_cycle` stages begin the next, retries stay in-cycle. `diff_budget`: changes since stage entry against the entry snapshot. `artifact`: the file as it stands — exists and meets its constraints, never a diff. `committed`: tracked, identical to `HEAD`, none untracked or modified (plus the `since: "stage"` form). `written_before` is cycle-scoped with `changed`; the implicit scope check is stage-scoped since stage entry; each lock is evaluated against its own manifest and activation point, potentially across stages.
- `run`: the plugin itself executes the pinned command (no model turns), persists exit code, duration, and output keyed by rule ID, and truncates with the truncation marked. Settled: execution by the plugin's own server process (i). Proposed: 600 s aligned with the companion default, separate from the reviewer budget; environment details beyond that. Draft to confirm the proposed parts.
- `committed`: pairs with denying `git commit` in builder sessions, same project-local deny pattern as the existing fences. Records sign-off and gives later changes a baseline.
- `written_before` (tests-before-implementation): runs on the durable write log (§8), and only there. Builds last, after every rule above is green.

Strictness is graded with a permissive rollout (l): below `enforce`, an unprovable order records `unknown`, never failed; in `enforce` it denies; and the path to `enforce` is permissive first — journal what would block, then the teeth go on. Authoring warns shell-heavy projects before a chronology rule ever denies a cycle.
Actor identity never decides a rule: gates run on what changed and when, never who. Unattributed changes default to the stage owner with their origin disclosed; the user's own out-of-band work is exempt from audit.

## 8. The write log

Chronology needs a durable, hash-chained log of observed writes: which file, which session, in order, each entry numbered. Per-checkpoint captured events are not enough on their own. Settled: a durable log following the companion's journal shape; exact record layout is contract detail.

Two honest limits ship with it and stay: shell writes bypass observation, so an unobserved path yields `unknown`, never a guessed verdict; and the shell-write classifier (turnstile's writer check plus its exclusion list: output capture, `2>&1`, heredocs, `/dev/null`) narrows the blind slice as the log's first capture net without ever closing it. A builder-claimed pass counts only alongside a real exit-0 execution in its task history, with the opt-in check that the run touched the changed files; plugin-executed runs are authoritative first-hand and need no task-history correlation.

## 9. Review inside the gate

The reviewer keeps its current contract (read-only, evidence-bound, stopping rules) and gains the playbook's stage rubrics in its envelope when a playbook is present. Envelope discipline already settled stands: the typed question takes precedence, markings for follow-up and no-op turns keep their order, repeats are reported as previously steered, and unknown is never a violation.
Every informed-advisory checkpoint runs the scope evaluation non-enforcing with results persisted, so streams-crossed arrives as a finding with files named instead of requiring a diff walk (k). The reviewer envelope lists which rules were mechanically verified on each transition.

Marker discipline tightens in one place, learned from turnstile: an exact marker from a marker-contracted emitter flips state; echoes are suppressed and malformed markers are treated as absent. A machine-readable contract beats a tolerant parser — our two parser dead-letters are the receipt for why.

## 10. Approval

Requesting is not granting: the builder requests a transition; a separate authority grants it. Rule results and the verdict live on the badge and in the report before any decision; a grant lands as a ledger record with its source, never in the builder's ears.

Two grant paths:

- **User grant.** One word through the user-only command (`/ws-transition`), no confirmation step, no mid-gesture display. This is the path for informed approvals (approval rules), overrides, and decisions after a failure or missing evidence.
- **Automatic grant.** Gate code advances a transition whose required rules, review rules, locks and freshness checks all succeed, when the transition declares no approval rule — nobody is summoned to approve a clean gate (the deliberate divergence below).

Neither path gives the requesting builder authority over its own request. The host provides no authenticated subject or caller provenance, so no general user-only boundary is claimed: the authority RPCs refuse outside a private (`--standalone`) server argument shape (`server-mode.ts`), and the shell fence denies agents the opencode CLI (`cli-guard.ts`) — candidate operational guards against ordinary bypass paths, not proof of TUI identity. Same-user-writable inputs — loaded plugin code, policy, workflow definitions, static permission rules and state — limit every tamper-resistance claim; see `workflow-supervisor-authority-boundary.md`.

Overrides stay narrow (n): reviewer-failure denials only. An override that clears a lock or a failed run deletes the guarantee; everything else is fixed by work, re-pin, or re-run — all of which the user can always do outside the gate. Revisable later if too tight.

Authority by mode — who moves a transition forward:

- No playbook (`off`, or advisory/steer without one): transitions do not exist. The user grants by chat, as today; the supervisor observes, reviews, and reports.
- Informed advisory/steer (playbook present): transitions are requestable with recorded results. If the transition declares no approval rule and every check is clean, it advances without summoning anyone (automatic grant). Otherwise it is pending and the grant is the user's.
- `enforce`: same rule. The modes differ in what runs and what denies (advisory records, steer delivers, enforce refuses) — not in who may advance a clean gate.

Deliberate divergence: the companion requires explicit user approval for every transition outside `enforce`; we advance clean ones on recorded results. A grant with nothing to judge is the critical path this project exists to remove.

## 11. Locks

Hash manifest at lock time, write-deny through the permission hook, re-verified at every transition. Locks can be wrong, so reopening is sanctioned (p) through an explicit user-authorized reopen: the user authorizes, the engine grants a temporary write permission scoped to the locked paths, resets the stage/cycle to RED entry, requires the RED gate evidence on the amended set, and writes the replacement manifest. No silent edits, no side doors — the cost of fixing a bad lock is proving the new tests fail first.

## 12. The runtime layer around the gate

Everything built in Phases 3–3.1 keeps its place, mapped so the gate neither drops nor doubles it:

- Before any gate spends a review: chore-turn skip, no-op claims-only judging, contract-file routing (legacy sessions without stage declarations only). Mechanical filters, never a model call in the path.
- Stage-driven routing: stage declarations gain `driven: user | agent` (Phase 3 routing). User-driven stages suspend per-turn automatics with findings to the user channel; agent-driven stages keep queue and wake. This supersedes the contract-file routing proxy, which was explicitly interim (A7). Collab switches off automatically at every stage transition.
- Around delivery: collab/delegate episodes, per-session mute, the one-ride window, wake-on-findings, steering budget counting reviewer-marked repeats, re-arm on progress, visible escalation.
- Around visibility: settle/defer honesty with blocked-on-user naming, the retained verdict badge, toasts on escalation only.
- The incident log keeps recording what the machinery did and why, in live events rather than memory.

## 13. Shell containment

Unchanged from (i): shell stays everywhere except inside `enforce` stages that use the ordering rule, where writes must come through observed file tools and the supervisor runs the pinned commands. No global neutering; steady advisory and scaffold work keeps its shell.

## 14. Open mechanics (draft to confirm, not decided)

- Command host environment details beyond process and timeout.
- Whether prompt capture stays transcript-read (proposed: yes, until proven otherwise).
- Informed-state location (`instances/` as above).
- The companion's four carried questions are all settled: parameter overridability (m), override breadth (n), `extends` (o), lock reopening (p). Nothing carried forward undecided.

## 15. Build order (amended to 11 gated increments by A3; see the lock
record and the build plan for reasons)

1. Definitions core: loading, validation, pins, role bindings,
   `playbook` pointer and `paths`/`commands` bindings, scope-guard
   default behavior, config-read hardening (§§2–4).
2. Definition authoring and catalogue (§2).
3. Instance state + stage tracking with entry snapshots (§5); terminal
   lifecycle; state mutex, atomic writes, exclusive-create claims, and
   hash-chained ledger.
4. Transition requests + deterministic rules except `run` and
   `written_before`, with per-rule evidence (§§6–7).
5. `run` execution (§7: lookup, proposed 600 s timeout, `expect`
   `"pass" | "fail" | integer`, `output_matches`, truncation, per-rule
   evidence).
6. Informed advisory on the same evaluation code, `enforced: false`,
   rubrics to envelope.
7. `review` + `approval` primitives; the user-only grant surface (§10).
8. Locks (§11).
9. `written_before` + durable write log (§8) — last and heaviest,
   deliberately.
10. Core runtime wiring (section 12).
11. End-to-end gate and live grant-path verification.

Each increment runs the full ritual (RED suite, independent review,
lock, implementation, independent review of the implementation) and
leaves advisory-only projects untouched.

## 16. Settled-positions register

Traceability for the RED suite: every settled position and where this contract carries it.

- (a) no-config floor → §§2, 4 (missing playbook is not an error below `enforce`).
- (a2) informed advisory → §§2, 4, 9 (playbook upgrades the mode; rubrics to envelope; results `enforced: false`).
- (c) scope-guard resting default → §2 (`scope-guard` built-in; optional off).
- (f) approval surface → §10 (user-only command; ledger record; optional rules).
- (g) definition-authoring skill → §2 differences and §15 step 2.
- (h) judgment-only ask channel → §6 (unchanged A19; report-only).
- (i) stage-scoped shell containment, including supervisor-executed `run` commands (mechanism settled; timeout/env proposed) → §13 and §7 `run`.
- (j) no dedicated per-stage agents → §3.
- (k) advisory cross-stage help → §9 (non-enforcing scope on every informed checkpoint).
- (l) graded strictness + permissive rollout → §§7–8.
- (m) overridable built-in parameters → §2.
- (n) narrow overrides → §10.
- (o) single inheritance, flat resolution → §2.
- (p) sanctioned lock reopening → §11.
- (d) paths stay `.opencode` → §§2, 4, 5.
- (e) runtime layer around the gate → §12.
- (b) superseded by (g): no separate authoring agent track.
- (q) durable write log → §8.

## Status

This document remains the governing specification. The implementation
audit of 2026-11-30 removed the first scaffolding attempt (seven
unaccepted modules deleted, suites moved out of the runner); what
remains in the plugin are the additive playbook and verified-rules
fields plus this contract.

## Lock record

### Retired: the bundled suite (reference only)
Locked 2026-11-30: 30 tests, 0 pass, 30 fail (28 missing-module,
1 live PolicyError, 1 envelope assertion). Amended once (A1: two
test-side fixes, no contract change; GREEN 124/124, 460 assertions).
Then retired to `docs/phase-ratchet/superseded/` (A2) — one suite
cannot pin eleven increments. Hashes: `definition.test.ts`
`67d4a0225cf7746d7346e322aeae3627148dd761d9e46c5a80c82f13f56ed1bf` /
`07f9323579f3998ef30faa62d99d192e3079affa55a27bfcf5620367a5d45e0a`
(post-A1); `transition.test.ts`
`96fae5404a204e22104115fd8a35b8deeb1b71d29befdf75b52d9331ebbf0594` /
`57f837f10fb6863ac27221a7fc36536478f9ed2a196a505907bba722bb5c49c6`
(post-A1). Baseline after removal:
94 tests across 6 files, green.

### Plan amendments
- A3 (2026-11-30): 11 increments — authoring/catalogue and run
  execution split out; core runtime wiring (10) and the end-to-end
  gate with live grant-path verification (11) added; bundled step 8
  replaced (bundled increments certify simplifications).
- A4 (2026-11-30): authoring/catalogue mapped to §15 step 2 (`(g)`).
- A8 (2026-11-30): state mutex ported from the companion's flock to
  an exclusive-create PID-file lock (Bun's node:fs exposes no flock;
  FFI would add platform libc paths to an otherwise pure-TypeScript
  plugin). Same advisory semantics; tradeoff: liveness checks can wait
  out a pid-reuse window before failing closed. Recorded before the
  Increment 3 suite locked, so the suite pins the amended mechanism
  openly.

### Increment 1 — Definitions core — COMPLETE
Suite `src/plugins/workflow-supervisor/definitions.test.ts`
- Hash `3b9a3097f2bad1fbb6716be89d1a989f7cc238a228cabd0c6064c5a4293bc2e0`
  (A5 lock hash `a3a556d01096d9b9451bc90c5d3b5664a80a07480b4a102a49018b745736f954`).
- RED (A5 → A6): 55 tests, 53 fail (51 missing module + 2 live
  policy), 2 guards green; baseline 94 green (149 total, 96 pass,
  387 assertions).
- A6: five audit corrections (sync matcher form; valid reload
  fixture; same-file hash isolation; real two-tier precedence; four
  missing negatives) — details in the gate file.
- Gates: RED two rounds (SUPPORTS; SUPPORTS after A6) + audit READY
  → increment-1-red-gate.md. Implementation two rounds (CONCERNS →
  SUPPORTS) → increment-1-implementation-gate.md.
- Built: `definition.ts` (866 lines) + policy `paths`/`commands`.
  Green 149/149, 493 assertions.

### Increment 2 — Definition authoring and catalogue — COMPLETE
Suite `src/plugins/workflow-supervisor/authoring.test.ts`
- Hash `3ad9c812ddeb7d9829620fecf679b87ff15a321b39419878e26a029053df21b4`.
- RED (A7): 6 tests, all failing on the missing shipped files; baseline
  149 green (155 total, 149 pass, 493 assertions).
- Gates: RED two rounds (CONCERNS → SUPPORTS) →
  increment-2-red-gate.md. Implementation two rounds (CONCERNS →
  SUPPORTS) → increment-2-implementation-gate.md.
- Built: four catalogue fixtures + the definition-authoring skill.
  Green 155/155, 517 assertions.

### Increment 3 — Instances, snapshots, ledger — COMPLETE
Suite `src/plugins/workflow-supervisor/instances.test.ts`
- Hash `8574c7d2cdc99c86e68e1b7c28aabfc98a9c96314fd8e9d25bdd33263d8225dd`
  (A9 lock hash `f7b309aecf1d8da1adc20bad4add6b2a3c81c0c418914678058b47cc8e555a1b`).
- RED (A9 → A10): 19 tests, all failing on the missing modules;
  baseline 155 green (174 total, 155 pass, 517 assertions).
- A10: two environment corrections, test-only (stat/isDirectory;
  gpgsign off in-sandbox) — details in the gate file.
- Gates: RED two rounds (CONCERNS → SUPPORTS) →
  increment-3-red-gate.md. Implementation one round (SUPPORTS) →
  increment-3-implementation-gate.md.
- Built: `state.ts` + `instances.ts`. Green 174/174, 809 assertions.

### Increment 4 — Transitions and deterministic rules — COMPLETE
Suite `src/plugins/workflow-supervisor/transitions.test.ts`
- Hash `79e1c69a25b1342773d04c09204c7568ab20ec70a7c4d74307e7db84c40c4716`.
- RED (A11): 31 tests, all failing on the missing module; baseline
  174 green (205 total, 174 pass, 809 assertions).
- Gates: RED two rounds (CONCERNS → SUPPORTS) →
  increment-4-red-gate.md. Implementation one round (SUPPORTS) →
  increment-4-implementation-gate.md.
- Built: `transitions.ts` + snapshot blobs. Green 205/205, 888 assertions.

### Increment 5 — Run execution — COMPLETE
Suite `src/plugins/workflow-supervisor/run.test.ts`
- Hash `a56becde31863d251f0498c1f3c02b9d771cdcec871f66f30fe4147c4e8a4f62`.
- RED (A13): 21 tests, all failing on the missing module; baseline 205 green (226 total, 205 pass, 888 assertions).
- A12: output cap 64 KiB (bounded evidence; revisit); bullet (c) authority → increment 10.
- Gates: RED three rounds (CONCERNS → CONCERNS → SUPPORTS) → increment-5-red-gate.md. Implementation one round (SUPPORTS) → increment-5-implementation-gate.md.
- Built: `run.ts` + `persistRuleEvidence` extraction. Green 226/226, 940 assertions, no locked file touched.
Amendment A16 (2026-12-01, A11 locks tests evaluative; surfaced by
Increment 8 before its lock): the lock-time deferral ("declaring any
gets a deferred locks check naming increment 8") is replaced with
evaluation against active manifests — the exact replacement the
original test anticipated; no manifests taken means nothing active
(pass, vacuously). 1 test replaced, 2 added (taken-clean,
taken-violated). The no-locks test is untouched.
Amendment A18 (2026-12-01, completeReopen takes the policy; surfaced
during implementation before the suite locked green): the
replacement manifest needs role→glob mapping, so completeReopen
gains a required `policy` input mirroring takeLock — no stale-glob
hazard, single source of truth stays the current policy. 4 call
sites updated (3 negative-path, 1 composition); negative tests throw
before policy use, so their behavior is unchanged.
Amendment A19 (2026-12-01, reopening locks reject re-take and
release; surfaced by the implementation gate): while a lock is
reopening, takeLock and releaseLock reject naming the open reopen —
otherwise a re-take or release silently changes the locked set
without the granted RED evidence §11 requires. completeReopen is
the sole closer; no abandon path (none was asked for). Correction
round: the takeLock guard moved above the manifest write (a guard
that throws after writing is theater — verified by a new
manifest-unchanged assertion), and re-requesting reopen on an open
reopen rejects instead of silently re-entering RED entry and
advancing the cycle again. 3 tests added (all failed pre-fix, pass
post-fix).
Amendment A20 (2026-12-01, A11 written_before tests evaluative;
surfaced by Increment 9 before its lock): the lock-time deferral
("written_before defers naming increment 9") is replaced with
evaluation against the durable log — the exact replacement the
original test anticipated; the deferred-types test drops the rule
and asserts no written_before check is emitted. 3 integration
tests added (pass/unknown/deny on the log). The other deferred
types (run/review/approval) are untouched.
Amendment A22 (2026-12-01, chronology suite corrections; surfaced
during implementation before the suite locked green): the non-role
test asserted unknown under enforce, contradicting graded
strictness — now pins unknown below enforce and fail in enforce;
the flagged-path test used a role-less path that can never
participate — now pins a role-matching ignored first-file with an
observed then-change (the slice the diff backstop actually
misses). 2 tests rewritten, both failed pre-fix for the right
reason (wrong expectation, not wrong code).
Amendment A23 (2026-12-02, driven stage field; surfaced by
Increment 10 before its lock): stages gain optional driven
"user" | "agent" (contract §12) with absent defaulting to agent
at read time (no default filled — built-in deep-equals stay
byte-identical). Invalid values fail closed naming the stage with
an "invalid driven" message (not the generic unknown-field
rejection). 4 tests added to the locked A5 suite.
Amendment A24 (2026-12-02, run touched files + check_overlap;
surfaced by Increment 10 before its lock): executeCommand
snapshots the tree around the spawn and records content-hash
differences as touched (created/modified/deleted; identical
rewrite untouched). The opt-in check_overlap rule option verifies
the run touched the stage's changed files. 3 tests added to the
locked A13 suite; the run branch is wired in transitions.ts
(A25 below).
Amendment A25 (2026-12-02, run-branch wiring; surfaced by
Increment 10 before its lock): run rules execute via the run
module instead of deferring — the wiring the increment-5 suite
named. Unbound roles fail the check, never throw. 5 tests added
to the locked A11 suite; the deferred-types test drops run
(review + approval still defer).
Amendment A29 (2026-12-02, increment-11 prep; surfaced while
drafting the live pass): the write fence's scope denial is an
enforce-only tooth. Original: isPathWritable denied scope
violations in every mode whenever a playbook and instance were
active — an unrecorded choice that contradicted two settled
positions (denial machinery stays enforce-only; permissive
first, #714/#743-era decisions) and would have put teeth in
steer. New: locks deny in every mode (a locked file edited is
wrong in any mode — the lock's integrity purpose); scope denies
only when the policy's effectiveMode is enforce. Below enforce
the fence is silent on scope and the informed machinery reports
(incident + envelope + steering). Suite: the enforce scope test's
policy fixture gains effectiveMode: "enforce" (its semantics were
always enforce-intended — the fixture simply never said so); a
new test pins scope-below-enforce as writable; the lock test
unchanged now doubles as the locks-below-enforce pin. RED
confirmed (new test failed against the as-built fence), then
green 391/391 (1287 assertions). wiring.test.ts re-locked
424cc67d6ebc8304667148568556c5710226dc7b22fba699180c8daf43d22849.
Decision: user ruled (A) over keep-as-built 2026-12-02 — "(B)
seems insane given its ditching what we planned."
A29 amendment gate (2026-12-02): SUPPORTS_TRANSITION, no findings,
all four sharp questions supported with citations. The gate's
residual, verified in code: enforce is unreachable from config —
policy.ts:359 downgrades any requested enforce to advisory (a
Phase 3 relic; the entire enforce tooth, including A29's scope
denial, cannot fire live). Fix delivered as A30 below.
Amendment A30 (2026-12-02, enforce-mode resolution): the Phase 3
relic "enforce remains advisory until Phase 4" is retired —
Phase 4 has landed. Original: policy.ts:359 downgraded any
requested enforce to advisory (fail-invisible: a config saying
enforce got advisory behavior with no error); the locked Phase 2
test 16 pinned the downgrade as intended. New: the mode passes
through as resolved — steer steers, enforce enforces; the type
widens to "advisory" | "steer" | "enforce"; the observer harness
mirrors the real resolver. Test 16 amended (original expectation
{ steer: "steer", enforce: "advisory" } → { steer: "steer",
enforce: "enforce" }), RED confirmed pre-fix ("Received:
advisory"), green 391/391. contract.test.ts re-locked
3a494d2a180f6fd07236322bc24d58e1937d0e393c98ef036328585f888143f8;
contract-support.ts (harness mirror)
3a42e2e8b438c66722196a678118301adfc683aac538c32235cae123a34b0ff4.
Permissive-first note: the mode ladder IS the rollout — a
project sits in steer (informed, everything journaled) and
flips to enforce when satisfied; no extra switch needed.
Amendment A31 (2026-12-02, instance start lever): nothing on the
live host ever started an instance (startInstance had no caller
outside tests — the transition tool answered "no active
instance" forever). The contract's lifecycle (§14): instances
begin only by the user start command, refused while active, ended
kept on disk, restart only by that command. Delivered as
/ws-start: rpc.ts workflowStart (user-only), index.ts handler
(resolvePlaybook → startInstance with pinned policy hash and
contract path), tui.tsx command with refusal toast. Host-coupled
glue per the A26 disclosure: startInstance is A9-pinned; the
handler is live-verified in the filament pass.
A30/A31 amendment gate (2026-12-02): CONCERNS — two provable A31
runtime defects the suite cannot see (object passed to sha256Hex;
absolute contract path silently hash-missing at the baseline) and
one evidence-layer type residual → all three corrected (byte-shaped
hash per hashJson's form; worktree-relative contract path, the
A9-pinned shape; union widened) → re-gate SUPPORTS_TRANSITION, no
findings. Full trail: a30-a31-evidence.txt. Live-pass checks named
by the gate: /ws-start returns started:true with an instanceId;
the started instance records a non-null contractSha256.
Amendment A28 (2026-12-02, correction-round lockdown; surfaced by
the increment-10 implementation gate): (1) A27's pid-scan is
superseded — dead-only reclamation. A waiter may delete the mutex
file ONLY when it parses to a provably dead pid; an unparseable
file (empty, truncated, mid-write) is never deleted, because
deleting a possibly-live holder's file is what let two holders
in. The scan's residual hole (empty/truncated-before-pid deleted
from under a live holder) is closed rather than narrowed; a
second pinned case (empty file never reclaimed, waiters time out
loud) joins the A9 suite, which now carries 2 mutex-liveness
tests. (2) The wiring suite's 3 verifyRunOverlap tests import
from run.ts, its real home; the wiring.ts re-export was
test-only scaffolding and is removed. Test semantics unchanged.
Amendment A27 (2026-12-02, mutex liveness; surfaced during
Increment 10 implementation before its lock): acquireMutex's
reclaim path no longer deletes an unparseable file while its pid
is alive. A holder mid-write shows partial JSON; reclaiming on
the parse error alone deleted a live lock and let two holders
in, losing appends under concurrency (probe: 9/10 rounds lost
updates pre-fix, zero post-fix). Superseded by A28's dead-only
reclamation the same day.
Increment 10 implementation gate (2026-12-02): CONCERNS (dead
exports, silent capture, A27 narrowed) → correction round
CONCERNS (fence nested unparseably, unrecorded amendment,
two exports still test-only) → second corrections
SUPPORTS_TRANSITION, no findings →
increment-10-implementation-gate.md. Rounds 1-3 ran through a
general agent (prose fence — a process defect, disclosed); the
closing verification ran through the registered fenced reviewer:
NOT_REQUESTED on an unnamed-gate envelope (envelope's fault), then
named-gate re-ask SUPPORTS_TRANSITION, no findings. Residual:
three unused imports in wiring.ts ride to increment 11's cleanup.
Implementation 390/390
(1286 assertions, 19 files); A27/A28 amendment trail and the
re-locked hashes above are part of this gate's record. Live
host verification (fence fires, stage skip, routing flip,
informed envelope) is the done-criterion step in a supervised
project — increment 11's opening act.
Lock A26 (2026-12-02, Increment 10 RED suite + A23/A24/A25
amendment locks; wiring re-locked under A28): 50 tests (39 wiring
+ 4 driven + 3 touched + 5 run-branch, minus the narrowed
deferral), all failing on the missing modules, exports, fields,
and branches; baseline 333 green (383 total, 333 pass). SUPPORTS
after three rounds (CONCERNS five findings → CONCERNS evidence
double-count → SUPPORTS) → increment-10-red-gate.md.
`src/plugins/workflow-supervisor/wiring.test.ts` sha256
424cc67d6ebc8304667148568556c5710226dc7b22fba699180c8daf43d22849
(re-locked under A28: verifyRunOverlap imports from run.ts; re-locked
under A29: scope denial enforce-only, 45 tests).
`src/plugins/workflow-supervisor/instances.test.ts` sha256
b78a28d4c95188f08c044ed3bcf7ed738e426671056c0c688f83fcfc74ebd70f
(re-locked under A28: the second mutex-liveness case, empty file).
`src/plugins/workflow-supervisor/definitions.test.ts` sha256
9bb035d7ea175918af90103af5468d92ae30c76c0aa26cb6225ecad924b0510a.
`src/plugins/workflow-supervisor/run.test.ts` sha256
e78a4fc414598fb51cd7cb8815aac4d31285e192ae33f3b4621db2f6808e1e10.
`src/plugins/workflow-supervisor/transitions.test.ts` sha256
400f3bb583a981c8e56d0c506bd30308b20f4b28a819b384f50a2838ba019aea.
Lock A21 (2026-12-01, Increment 9 RED suite + A20 amendment lock,
re-locked under A22 after the amendment gate): 39 tests (13 writes
+ 12 classify + 11 chronology + 3 A20 integration), all failing on
the missing modules; baseline 293 green (332 total, 293 pass, 1079
assertions). SUPPORTS after three rounds (CONCERNS fixtures/at/
count/blind-spot → SUPPORTS → A22 SUPPORTS) → increment-9-red-gate.md.
`src/plugins/workflow-supervisor/writes.test.ts` sha256
ba6f66014f94ef03f092bb91981ae8e328fe0036dd235aa4770ae71cd15ca274.
`src/plugins/workflow-supervisor/classify.test.ts` sha256
d2b82b5ae6a676ea9dcd2dcc4de35e8f4ecff5b4e7ce557fdf3b9b3cb53496ba.
`src/plugins/workflow-supervisor/chronology.test.ts` sha256
3cc702a0ddd851be849d7f22304abcaedac3459cb8235c8cef125cf2e6f933bd
(re-captured under A22: non-role both-modes, flagged role-matching).
`src/plugins/workflow-supervisor/transitions.test.ts` sha256
a15a6f0bfe6e73d604d528f261afec797bf8382e7f53292032a5382065f32e95.

### Increment 6 — Informed advisory — COMPLETE
Suite `src/plugins/workflow-supervisor/informed.test.ts`
- Hash `238a9d18589efb6f71c63f6fcba957cb1441c99c0ae474ff5954923a0441d442`.
- RED (A14): 19 tests, 15 failing (9 missing module, 5 missing enforced surface, 1 missing rubric), 4 guards green; baseline 226 green (245 total, 230 pass, 957 assertions).
- Gates: RED two rounds (CONCERNS clean-case pending vs §10 → SUPPORTS) → increment-6-red-gate.md. Implementation gate one round (SUPPORTS, no findings) → increment-6-implementation-gate.md.
- Built: `enforced` in transitions.ts + rubric in envelope + markers.ts. Green 245/245, 977 assertions.

### Increment 7 — Review and approval primitives — COMPLETE
Suites `src/plugins/workflow-supervisor/review.test.ts` + `grants.test.ts`
- Hashes: review `2f8f7a601acaba92a137aeae9117fc17f7926da7b89f7816f311f651131911b4`; grants `08571a5efbc46dc081c52fdea97377c316002d75a8ebfd2a815bfede1190d239`.
- RED (A15): 21 tests, all failing on the missing modules (8 review + 13 grants); baseline 245 green (266 total, 245 pass, 977 assertions).
- Gates: RED one round (SUPPORTS, no findings) → increment-7-red-gate.md. Implementation one round (SUPPORTS, no findings) → increment-7-implementation-gate.md.
- Built: `review.ts` + `grants.ts`. Green 266/266, 1027 assertions, no locked file touched.

### Increment 8 — Locks — COMPLETE
Suites `src/plugins/workflow-supervisor/locks.test.ts` + amended A11 locks tests
- Lock A17 (2026-12-01, Increment 8 RED suite + A16 amendment lock, re-locked under A18/A19 after the amendment and implementation gates): 25-test locks suite; A11 locks describe amended (deferral replaced by vacuous-pass, taken-clean, taken-violated).
- Hashes: locks `dd42e4fd241c482ff7a63a4e9c82244d2ae38ea1510f9fb0296b9c234058fc92` (A18: +policy on 4 completeReopen calls; A19: +3 reopening-guard tests); transitions `59b242a05542a189c74f94b4e51cb0451b9031ce86cf27f76c69777c6d107819` (unchanged).
- RED: baseline 265 green (290 total, 265 pass, 1026 assertions); 25 fail as designed (24 missing-module + 1 amended expectation).
- Gates: RED two rounds (CONCERNS reset-unpinned + stale count → SUPPORTS) → increment-8-red-gate.md. Amendment one round (SUPPORTS) → increment-8-amendment-gate.md. Implementation three rounds (CONCERNS side-doors → CONCERNS placement + double-reopen → SUPPORTS) → increment-8-implementation-gate.md.
- Built: `locks.ts` + the transitions.ts locks branch + the `enterStage` relocation. Green 293/293, 1080 assertions, no locked file touched beyond the A18/A19 call sites.

### Increment 9 — Write log, classifier, `written_before` — COMPLETE
Suites `src/plugins/workflow-supervisor/writes.test.ts` + `classify.test.ts` + `chronology.test.ts` + amended A11 (A20)
- Gates: RED two rounds (CONCERNS fixtures/at/count/blind-spot → SUPPORTS) → increment-9-red-gate.md. Amendment one round (SUPPORTS) → increment-9-amendment-gate.md. Implementation one round (SUPPORTS, two wording minors closed without re-gate) → increment-9-implementation-gate.md.
- Built: `writes.ts` + `classify.ts` + `chronology.ts` + the transitions.ts `written_before` branch + cycle markers + `acquireMutex` export. Green 332/332, 1160 assertions, no locked file touched beyond the A20/A22 suites.

### Increment 11 — End-to-end live pass (in progress)

First live run in filament, 2026-12-02. Proven so far: `/ws-start`
minted the instance with a complete pin and non-null contract hash
(the start lever is user-only, refused while active); the badge
shows the stage and persists across restarts; the red→green gate
ran the full loop — the plugin executed the pinned `bun test`
itself and captured 47 KB of first-hand output (224 pass / 41 fail,
all `not implemented`), the reviewer judged the rubric (ledger
`review-judged: pass`), and the transition advanced on its own
(`stage-advanced red→green`, new entry snapshot). This is the
first gate in the project's life to judge a suite run it produced
itself rather than a claim.

Live-found defects, fixed during the pass (hot-loaded, suite green
391/391 after each):
1. `resolvePlaybook` read `policy.playbook` off the resolved object
   (nested at `policy.policy`) — returned null for every live
   caller; the whole playbook layer was dead live while the probe
   (raw shape) passed.
2. `workflow.transition` and the grant handler passed the resolved
   policy where the raw shape is read — `changed`/`run`/scope rules
   saw commands/paths as unbound/unassigned.
3. The write fence and informed scope read the same wrong shape
   (fence now gets raw + `effectiveMode` merged).
4. Write capture read event fields this host never delivers
   (`data.tool`/`data.path`); rebuilt on the proven shapes —
   `session.step.ended data.files` (writes) and
   `session.tool.called data.input.command` (shells).
5. `startInstance` received the slim playbook result, so
   `recordPins` wrote `workflow: {name}` only and the strict reader
   rejected the record (badge blind, flow unreadable) — now the
   full resolveDefinition result flows through.
6. The advance path never took or released the transition's
   declared locks (tdd's tests lock at red→green was never
   minted) — wired into `advanceStage`; this cycle's lock moment
   had passed pre-fix, so the fence-denial proof rides the next
   cycle.
7. Deterministic fail below enforce denied with no override path
   (live: green→refactor, scope failed on a user-authored
   `AGENTS.md` amendment; the flow fell through to the reviewer —
   effort on an already-failed gate — and the denial cited the
   review, not the actual blocker). Fixed as A32: a deterministic
   fail below enforce parks for the user's informed grant (pending
   record carries the failing rule ids), and reviewer effort never
   fires on an already-failed gate; it does fire on a clean
   approval-declared edge, whose review verdicts ride the pending
   record (A33), so an informed approval is made with every result
   in hand. Enforce still denies. This is the
   settled informed-advisory split made real, and it exercises
   increment 7's parked grant path live.
8. Badge/gate desync (live: a just-granted stage sat beside a stale
   turn-review concern). Fixed: the badge carries a `gate` field —
   the newest transition outcome read from the instance's transition
   records — rendered as `gate:<outcome>` right after the stage, so
   the decision-relevant fact is always the last gate judgment. The
   review line stays the per-turn channel, and the field is display
   only, never authority. Also fixed in this round: TUI command
   refusals now toast on failure instead of dying in invisible debug.

9. A33 (gate finding on the closing round): A32's pending early
   return also caught clean approval-declared edges below enforce
   (the evaluator returns pending for `fails || declaresApproval`),
   skipping their review before the grant — contrary to §6/§10.
   Fixed: the park requires an actual deterministic failure
   (`failing.length > 0`); a clean approval edge falls through to
   the review block, and the review verdicts ride the pending
   record (`reviewResults`). New pinned case on a combined
   review+approval edge (below enforce), wiring.test.ts 46 tests,
   re-locked under A33 (4960f4cd…).
Amendment A34 (2026-12-07, policy schema fix; user-decided
"fix now"): the definition pointer is the policy field `workflow`.
Original: `workflow` was a required free-form label no code read,
and the pointer was a later-added `playbook` field — two
near-synonyms, one dead, and the opposite of the Companion's schema
(where `workflow` IS the pointer), which is what made the glossary
try to declare them aliases. New: `workflow` names the definition
(built-in or `.opencode/definitions/<name>`); optional, absent means
contract-only; the label field is deleted; `playbook` is removed
outright with no compatibility layer (project rule: no backward
compatibility or deprecation while pre-release — it fails as an
unknown field). Consumers updated: resolvePlaybookDefinition and
shouldRunInformedScope read `policy.workflow`; the plugin's
resolvePlaybook wrapper reads `raw.workflow`. Locked suites
amended and re-locked: definitions.test.ts
c8920ffef7ed65b23e9f701c97916d4872e79712886928cefca79a26d7a53720
(policy-bindings fixtures to the new schema; the config-free guard
keeps no-pointer; the removed field pinned to fail as an unknown
field), wiring.test.ts
0f54595c0b89f805b9e33b294316125d6fe96032f2e106e1228d5e1d7e3b3685
(resolvePlaybookDefinition + shouldRunInformedScope fixtures).
Filament's policy migrates in the same round (`workflow: "tdd"`,
playbook line deleted; owner-hand edit, the policy path is fenced).
Suite 397/397 (1303 assertions).
A34 gate (2026-12-07): CONCERNS — two leftover comments still
described the abandoned alias ("deprecated input alias the parser
normalizes away"), contradicting the no-compat rule; both rewritten
to state the unknown-field rejection, and the missing pin added
(the removed field fails as `Unknown policy field: playbook`).
Amendment A35 (2026-12-11, fence live-probe fix): the write fence
was built to require an absolute `resources[0]` and to return
silently otherwise. The first live probe (a whitespace edit to the
locked test) was accepted; a temporary hook trace showed the host
delivers `{"action":"edit","resources":["test/core/rng.test.ts"]}` —
worktree-relative. New: `permissionResourcePath` (writes.ts)
absolutizes relative resources before resolveLogPath's containment
walk; containment and symlink handling unchanged; lock denial
precedes the mode gate exactly as before (A29). writes.test.ts
amended: one pin for the normalization, new hash
f95d0809f244890dde130b2b637266cf31ddd26ddfc0ff708fc83795fd7a7b78.
Suite 398/398 (1306 assertions). Live re-probe PASSED: the tool
returned `workflow supervisor: locked:red-green-tests`, the incident
`write_fence_denied` recorded sessionID `ses_e1519c903ffeeSLGUKRviuxSQr`
and detail `test/core/rng.test.ts: locked:red-green-tests`, and the
builder confirmed no edit occurred; the TEMP trace was removed after
the proof. Witness details and the gate trail: `a35-fence-gate.md`.
Amendment A36 (2026-12-11, transition-review live defects): the
first live transition inside filament exposed three defects. (1) The
reviewer was handed `transitions/<requestId>/evidence.json` and
`events.json` and nothing ever wrote them — it judged with no
captured evidence. (2) Its report was discarded: the builder's tool
result said only `denied`, so it retried the identical request and
was denied again with no finding to act on. (3) The transition
record kept the evaluator's pre-review `deferred` outcome even when
the review denied, so the footer's gate line read `deferred` while
the ledger said denied. New: before any review runs the engine
writes the evidence (rule results including the `run` rule's
first-hand captured output, the change set since stage entry, the
write-event window, the rubrics, the contract, enforcement) and the
event window; each report is persisted as `review-<n>.md` (or
`review-<n>.json` for a reviewer failure) and returned inline in
the tool result as `review[]`; every post-review return path
rewrites `transition.json` with the final outcome and the review
rule's real result. `changedSinceStageEntry` exported from
transitions.ts for the evidence. wiring.test.ts amended: two pins
(evidence exists and is readable from inside the runner; report
kept/returned/recorded on pass and on denial), new hash
84058074ef81f05c64ca44e4a7592515a8698893a9157dd80b360f4ffc432601.
Suite 400/400 (1323 assertions).
10. Held wakes could outlive their quiet (live, post-gate): a wake
    held because a sibling was briefly active released only on the
    next execution-terminal event in that folder — and if nobody
    prompted the folder again, it sat indefinitely (`findings_held_wake`
    for cp-273d17b9, then an hour of silence). Fixed: the quiet-folder
    check now also runs on a one-minute timer (event path unchanged),
    and the hold incident records the active-session roster, so a
    stale-active phantom names itself.
11. Delivery coordination was reload-fragile: a reload (this
    plugin's files, a config change, any restart) drops the in-memory
    held/unsent wake while the steering log keeps the finding — the
    earlier "died with the hot-reload" consequence, generalized.
    Fixed: sends are acknowledged in `steering-acks.jsonl`, and the
    first event seen for a worktree re-arms the newest
    unacknowledged delivery per session (12-hour currency window;
    older findings stay covered by the standing context
    reassertion). Re-armed findings fire immediately when the folder
    is quiet — the cp-273d17b9 hold is reclaimed this way on the
    first post-reload filament activity. Limit, stated: after a
    reload the plugin's active-session view is empty until sessions
    re-emit activity, so a pre-reload sibling mid-turn is invisible
    to the quiet check; the re-arm could then wake while that
    sibling still edits (the collision the hold exists to prevent).
    The hold still converges as soon as any session activity is
    observed. Suite 394/394.
12. Deferred checkpoint runs die with a reload (live, 2026-12-06):
    a turn ended with a delegated test subagent whose settle signal
    never landed, so the A9 defer held the checkpoint on its
    10-minute force deadline; a plugin hot-reload in that window
    discarded the in-memory timer and the turn went unreviewed
    entirely. Two defects stack here — the missed child-settle
    signal (the "subagent results arrive as chat" class) and
    in-memory defers that do not survive a reload. Fixed (same
    day): each armed defer is mirrored to
    `.opencode/workflow-state/deferred-runs/<session>.json`, cleared
    when the run fires or the settle releases, and re-armed on the
    first post-reload activity in the directory (expired deadlines
    force-run immediately, live ones resume their remainder; the
    `defer_rearmed` incident makes it visible, and the persisted
    armed-at/deadline survive re-arms so repeated reloads cannot
    reset the clock). The missed child-settle signal remains a live
    limit, but the deadline contract and the `defer_rearmed`
    incident now disclose the post-reload gap — and the review
    self-heals on the first post-reload activity in the directory
    (the same trigger limit as item 11) instead of being lost
    outright.
    Defect-12 gate (2026-12-06): NOT_REQUESTED on an unnamed-gate
    envelope (envelope's fault; two minor accuracy findings issued),
    both applied (activity-trigger qualifier; original
    armed-at/deadline preserved through re-arms so repeated reloads
    cannot reset the clock), then SUPPORTS_TRANSITION with the
    re-arm arithmetic traced clean. Suite 397/397 (1303 assertions,
    20 files; defer-store.test.ts new).

Cleanup round (same day): the committed TEMP traces (workflowStart
step traces, badge traces, the entry incident) are removed; the
A29-A31 instrumentation no longer runs. Suite 392/392 throughout.

Closing gate (2026-12-03): CONCERNS (A32/approval-edge, a real
§6 violation) → CONCERNS (the wording fix inverted the rule) →
SUPPORTS_TRANSITION, no findings → increment-11-gate.md.
`wiring.test.ts` re-locked at A33
(4960f4cddd9a5998a80ef4bdacca8934581b0e2e678aab6bebae7cef90897050,
46 tests). Two limits stated as unproven-live: the lock/fence
denial (rides filament's next cycle) and the footer `gate:` render
(awaits a TUI restart).

Open items: none for the build. Field-validation and follow-up
fixes ride real usage (items 10-12 above; all fixed). The lock/
fence live proof still rides filament's next red → green.
