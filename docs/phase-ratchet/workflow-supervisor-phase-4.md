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

One user-only command: one word, no confirmation step, no mid-gesture display. Rule results and the verdict live on the badge and in the report before the decision; the grant lands as a ledger record with its source, never in the builder's ears.

Overrides stay narrow (n): reviewer-failure denials only. A waiver that clears a lock or a failed run deletes the guarantee; everything else is fixed by work, re-pin, or re-run — all of which the user can always do outside the gate. Revisable later if too tight.

Authority by mode — who moves a transition forward:

- No playbook (`off`, or advisory/steer without one): transitions do not exist. The user grants by chat, as today; the supervisor observes, reviews, and reports.
- Informed advisory/steer (playbook present): transitions are requestable with recorded results. If the transition declares no approval rule and every check is clean, it advances without summoning anyone. Otherwise the grant comes through the user-only command above.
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
  → increment-1-red-gate.md. Implementation two rounds (CONCERNS
  artifact hole → SUPPORTS, path-traced) →
  increment-1-implementation-gate.md.
- Built: `definition.ts` (866 lines) + policy `paths`/`commands`.
  Green 149/149, 493 assertions.

### Increment 2 — Definition authoring and catalogue — COMPLETE
Suite `src/plugins/workflow-supervisor/authoring.test.ts`
- Hash `3ad9c812ddeb7d9829620fecf679b87ff15a321b39419878e26a029053df21b4`.
- RED (A7): 6 tests, all failing on the missing shipped files; baseline
  149 green (155 total, 149 pass, 493 assertions).
- Gates: RED two rounds (CONCERNS bullet-3-unpinned + placement
  citation → SUPPORTS) → increment-2-red-gate.md. Implementation two
  rounds (CONCERNS unexecutable override passage → SUPPORTS, every
  claim traced to engine lines) →
  increment-2-implementation-gate.md.
- Built: four catalogue fixtures + the definition-authoring skill.
  Green 155/155, 517 assertions.

### Increment 3 — Instances, snapshots, ledger — COMPLETE
Suite `src/plugins/workflow-supervisor/instances.test.ts`
- Hash `8574c7d2cdc99c86e68e1b7c28aabfc98a9c96314fd8e9d25bdd33263d8225dd`
  (A9 lock hash `f7b309aecf1d8da1adc20bad4add6b2a3c81c0c418914678058b47cc8e555a1b`).
- RED (A9 → A10): 19 tests, all failing on the missing modules;
  baseline 155 green (174 total, 155 pass, 517 assertions).
- A10: two environment corrections (stat/isDirectory for the
  directory check; `-c commit.gpgsign=false` for fixture commits in
  this sandbox) — details in the gate file. Implementation needed no
  change for either.
- Gates: RED two rounds (CONCERNS three satisfiability defects +
  unpinned atomic writes + undisclosed deferral → SUPPORTS) →
  increment-3-red-gate.md. Implementation one round (SUPPORTS, no
  findings — A8 faithfully realized, A10 demonstrably test-only) →
  increment-3-implementation-gate.md.
- Built: `state.ts` + `instances.ts`. Green 174/174, 809 assertions.

### Increment 4 — Transitions and deterministic rules — RED LOCKED, implementation pending
Suite `src/plugins/workflow-supervisor/transitions.test.ts`
- Hash `79e1c69a25b1342773d04c09204c7568ab20ec70a7c4d74307e7db84c40c4716`.
- RED (A11): 31 tests, all failing on the missing module; baseline
  174 green (205 total, 174 pass, 809 assertions).
- Gates: RED two rounds (CONCERNS self-transition tests + unpinned
  lines + vacuous no-write + misattribution → SUPPORTS) →
  increment-4-red-gate.md. Implementation gate one round (SUPPORTS,
  no findings — writer produces exactly what the reader asserts; no
  holes in scope mapping or the committed check) →
  increment-4-implementation-gate.md. Implementation: `transitions.ts`
  + additive instances.ts snapshot blobs. Green 205/205, 888
  assertions. Increment 4 complete per the plan's ritual.
Amendment A12 (2026-12-01, Increment 5 scoping; recorded before the
suite locks): (1) the run-evidence output cap, unnamed in the
companion ("the evidence size limit") and the contract, is 64 KiB —
over-limit output is cut with truncated:true and the result computed
on the full output. Bounded evidence; revisit if a gate needs more
context. (2) Plan bullet (c) (first-hand authoritative;
task-history correlation for builder claims) stays increment-10
wiring policy; what increment 5 pins is the evidence record's
self-sufficiency for that correlation.
Lock A13 (2026-12-01, Increment 5 RED suite): run execution locked
after a three-round gate — CONCERNS (persistence unpinned,
truncation-then-match unpinned, order claim overstated, cap without
authority, default as constant-only), corrections applied pre-lock
(keyed write-path test; NEEDLE-past-cut and stderr-only matching
tests; concatenation recorded-not-pinned; A12 authorizing the cap;
behavioral default-timeout test), then a second CONCERNS on the new
persistence fixture (instance setup on a gitless dir, unsatisfiable)
fixed by passing an arbitrary ID straight to the write path, then
SUPPORTS_TRANSITION (docs/phase-ratchet/increment-5-red-gate.md).
`src/plugins/workflow-supervisor/run.test.ts` sha256
a56becde31863d251f0498c1f3c02b9d771cdcec871f66f30fe4147c4e8a4f62.
RED at lock: 21 tests, all failing on the missing ./run.ts module;
the 205 pre-existing tests all green (226 total, 205 pass, 888
assertions).
