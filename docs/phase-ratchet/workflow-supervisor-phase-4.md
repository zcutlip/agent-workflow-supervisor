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

RED suite locked 2026-11-30 after independent gate review
(SUPPORTS_TRANSITION, one non-blocking header-count fix applied):
`definition.test.ts` sha256 67d4a0225cf7746d7346e322aeae3627148dd761d9e46c5a80c82f13f56ed1bf,
`transition.test.ts` sha256 96fae5404a204e22104115fd8a35b8deeb1b71d29befdf75b52d9331ebbf0594.
RED at lock: 30 tests, 0 pass, 30 fail (28 missing-module, 1 live
PolicyError, 1 envelope assertion). Amendments henceforth recorded, never
silently rewritten.

Amendment A1 (2026-11-30, pre-implementation): two test-side fixes, no
contract change. (1) definition.test.ts role-bindings test referenced an
unimported `resolveDefinition` (ReferenceError); fixed the import.
(2) transition.test.ts used the unrealistic filename `test.ts`, which no
test-file matcher should recognize; switched to `test/x.test.ts` vs
`src/x.ts`. New hashes: `definition.test.ts`
07f9323579f3998ef30faa62d99d192e3079affa55a27bfcf5620367a5d45e0a,
`transition.test.ts`
57f837f10fb6863ac27221a7fc36536478f9ed2a196a505907bba722bb5c49c6.
GREEN at A1: 124/124 pass, 460 assertions, all 8 files.

Amendment A2 (2026-11-30, supersession of the bundled suite): the 30-test
bundled RED suite is retired to `docs/phase-ratchet/superseded/` as
reference only — it cannot pin eleven increments, and the attempt
produced tests certifying simplified shapes. Both test files leave the
runner; the seven scaffold modules are deleted; resulting baseline 94
tests across 6 files, verified green. The `policy.ts` playbook-pointer
field and the `reviewer.ts` verified-rules line stay (additive, genuinely
needed). No fresh RED run applies: the suite is retired, not amended;
each per-increment suite gets its own RED run and lock.

Amendment A3 (2026-11-30, build-order amendment to 11 increments):
authoring/catalogue split out, run execution split out, core runtime
wiring (new increment 10) and the end-to-end gate with live grant-path
verification (new increment 11) added as final increments, replacing the
bundled step 8. Reason: bundled increments certify simplifications and
the live grant verification was sequenced before its own wiring.

Amendment A4 (2026-11-30, mapping `(g)`): authoring/catalogue moves to
§15 step 2 in the amended order.

Lock A5 (2026-11-30, Increment 1 RED suite): definitions core locked
after an independent gate review returned SUPPORTS_TRANSITION with no
findings (docs/phase-ratchet/increment-1-red-gate.md).
`src/plugins/workflow-supervisor/definitions.test.ts` sha256
a3a556d01096d9b9451bc90c5d3b5664a80a07480b4a102a49018b745736f954.
RED at lock: 51 tests — 49 failing on the missing ./definition.ts
module (47) and live policy rejections of the paths/commands bindings
(2), 2 regression guards green by design; the 94 pre-existing tests
all green. Amendments henceforth recorded with a fresh RED run and new
hashes before implementation resumes.

Amendment A6 (2026-11-30, Increment 1 suite corrections from the independent
audit; five changes, no contract change):
(1) The negative policy test wrapped the synchronous parseWorkflowPolicy in
`await expect(...).rejects.toThrow` — a matcher shape that can never go
green because the throw escapes before the matcher runs. Now
`expect(() => ...).toThrow(...)` in the sync form, with the command
assertion first so RED fails on a missing-validation reason rather than a
vacuous unknown-field match.
(2) The reload fixture removed stage `red` while inheriting `red` scope,
the `red -> green` transition, and its lock — invalid, so a correct
validator rejects before reloadPins is reached. The narrowed definition
is now fully valid: only `green`/`done` stages, matching scope, a single
`green -> done` transition, no locks.
(3) The whole-definition hash test compared two different names, which a
name-and-stages hash would already satisfy. Now the same file is
re-resolved after editing one transition's rules only, with name equality
asserted, so the test discriminates the full-content hash.
(4) The user-tier test never placed the same name in two tiers, so it
proved nothing about precedence. Now project and user both define
`scope-guard`: project wins; removing the project file lets the user file
win over the builtin.
(5) Four missing negatives: a changed policy hash is a mismatch naming the
policy; a child whose override invalidates the merged result is rejected;
scope naming an unknown stage and a lock at an undeclared edge are
rejected, named; an unbound command role is rejected, named. The three
existing reResolvePins call sites gain the explicit policySha256 input
the new mismatch case requires.
Fresh RED at A6: 55 tests — 53 failing (51 missing ./definition.ts
module, 2 live policy rejections of the paths/commands bindings), 2
regression guards green by design; the 94 pre-existing tests all green
(149 total, 96 pass, 387 assertions). New hash: `definitions.test.ts`
3b9a3097f2bad1fbb6716be89d1a989f7cc238a228cabd0c6064c5a4293bc2e0.
Post-A6 gate review (2026-11-30, four-question envelope per the
self-review skill): SUPPORTS_TRANSITION, no findings — fidelity,
completeness (nine plan bullets walked), satisfiability (matcher and
fixture audits), and mechanics all verified statically
(docs/phase-ratchet/increment-1-red-gate.md, post-A6 section). The
amended suite is the locked baseline for implementation.
Independent audit (2026-11-30): READY TO IMPLEMENT, no remaining
findings — the audit re-ran the suite itself and confirmed the A6
evidence (149/96/53, 387 assertions; 51 missing-module; 2 live policy
with the command-first fix verified; hash matching the lock record).
Gate and audit verdicts agree.
Implementation (2026-11-30): `definition.ts` built against the locked
suite (built-ins verbatim, full §8 validation, tier search with the
no-config floor, §2.3 pins, §2.1 hardening, single-parent extends,
host part bindings, by-primitive-type overrides) plus the additive
policy `paths`/`commands` bindings. Three corrections made during the
build, all disclosed: name-vs-file check moved last (the companion
prescribes no §8 order); user-tier containment retargeted to the user
root per §2.1's user-tier exemption; and the artifact rule's nested spec
gained unknown-field rejection plus a role-or-path requirement after
the implementation gate's CONCERNS finding. Implementation gate: two
rounds — CONCERNS (artifact hole), then SUPPORTS_TRANSITION on the
follow-up with the finding path-traced and closed
(docs/phase-ratchet/increment-1-implementation-gate.md). Suite green
throughout: 149/149, 493 assertions, no locked file touched. Increment
1 complete per the plan's ritual.
Lock A7 (2026-11-30, Increment 2 RED suite): definition authoring and
catalogue locked after a two-round gate — CONCERNS (bullet 3 unpinned;
unsupported placement citation), corrections applied pre-lock
(all six obligations substring-pinned, header authority restated to the
plan text alone), then SUPPORTS_TRANSITION with no findings
(docs/phase-ratchet/increment-2-red-gate.md).
`src/plugins/workflow-supervisor/authoring.test.ts` sha256
3ad9c812ddeb7d9829620fecf679b87ff15a321b39419878e26a029053df21b4.
RED at lock: 6 tests, all failing on missing shipped files (the package
workflows/ catalogue and the in-package authoring skill); the 149
pre-existing tests all green (155 total, 149 pass, 493 assertions). The
evidence file records a corrected failure-shape decomposition after the
gate caught an invented explanation — the honest accounting stands in
the record.
Implementation (2026-11-30): the four catalogue fixtures shipped at
`src/plugins/workflow-supervisor/workflows/*.jsonc` (deep-equal to the
in-code constants, proven by the suite's loader round) and the
definition-authoring skill at
`src/plugins/workflow-supervisor/skills/definition-authoring/SKILL.md`
carrying all six pinned obligations. One correction during the gate:
the skill's override passage originally told readers to override
parameters "in the project policy" — a mechanism the engine does not
have; rewritten to the mechanisms that exist (shallow merge in the
definition file, engine-side parameter-level overrides with the
user-facing entry point deferred to runtime wiring, policy carrying
pointer and bindings). Implementation gate: two rounds — CONCERNS
(unexecutable override instruction), then SUPPORTS_TRANSITION with
every mechanism claim traced to engine lines and no new defects
(docs/phase-ratchet/increment-2-implementation-gate.md). Suite green:
155/155, 517 assertions, no locked file touched. Increment 2 complete
per the plan's ritual.
Amendment A8 (2026-11-30, state mutex port; surfaced by the Increment 3
RED gate before lock): the companion specifies the state mutex as an
OS-level `flock` on the `.mutex` file (workflow-format.md §9.4). Our
runtime is Bun, whose `node:fs` surface exposes no `flock`, and an FFI
route would add platform-specific libc paths to a plugin that is
otherwise pure TypeScript. The mutex is therefore ported as an
exclusive-create lock file carrying `{ pid, at }`, with the same
advisory semantics: it orders the engine's own processes, it is
reclaimed when the holding pid is no longer alive, acquisition retries
bounded by a timeout (10 s default, injectable for tests), and expiry
fails closed as a state error. Tradeoff stated: a kernel-held flock
releases on process death unconditionally, while the pid-file port
relies on liveness checks and can wait out a pid-reuse window before
failing closed. Recorded before the Increment 3 suite locks, so the
suite pins the amended mechanism openly rather than silently.
Lock A9 (2026-11-30, Increment 3 RED suite): instances, snapshots,
ledger locked after a two-round gate — CONCERNS (three satisfiability
defects: a fixture removing a nonexistent field, a ledger-encoding
assertion no globally sorted line could satisfy, a mutex test pinning
the companion's flock through a PID-file that holds no lock; plus
atomic writes unpinned and an undisclosed deferral), corrections
applied pre-lock (real-field fixture, contract-correct encoding pin,
Amendment A8 recording the PID-file port, an observable-property
atomic test, the restart deferral disclosed), then
SUPPORTS_TRANSITION (docs/phase-ratchet/increment-3-red-gate.md).
`src/plugins/workflow-supervisor/instances.test.ts` sha256
f7b309aecf1d8da1adc20bad4add6b2a3c81c0c418914678058b47cc8e555a1b.
RED at lock: 19 tests, all failing on the missing ./state.ts (10) and
./instances.ts (9) modules; the 155 pre-existing tests all green
(174 total, 155 pass, 517 assertions). One minor follow-up finding —
a reversed import split in the evidence file — was corrected after the
verdict with the empirical count.
Amendment A10 (2026-12-01, Increment 3 suite environment corrections;
surfaced by the first GREEN run, no contract change):
(1) The ensureStateRoot test asserted directory existence with
`Bun.file(dir).exists()`, which returns false for directories on this
runtime — no implementation could ever satisfy it. Now asserts via
stat/isDirectory.
(2) The suite's git helper ran `git commit` without disabling signing;
the sandbox global config sets commit.gpgsign=true with a 1Password
SSH socket unreachable here, so every fixture commit failed with
"failed to write commit object", leaving HEAD unborn (baseline null,
tree never clean). Commit invocations now pass
`-c commit.gpgsign=false`; the "real git worktree" premise is intact,
only the sandbox-unavailable signing is disabled.
Both are test-side corrections to environment facts the read-only gate
could not observe; the implementation needed no change for either.
Suite sha256 at A10:
8574c7d2cdc99c86e68e1b7c28aabfc98a9c96314fd8e9d25bdd33263d8225dd.
Implementation GREEN at A10: 174/174, 809 assertions, first
post-amendment run; evidence at
.opencode/workflow-review/increment-3-green.txt. Implementation gate
(2026-12-01): SUPPORTS_TRANSITION, no findings — the A8 tradeoff
faithfully realized, every non-deferred bullet genuinely delivered,
the 19 tests exercising real observable state with no scaffolding,
and the A10 corrections demonstrably test-only
(docs/phase-ratchet/increment-3-implementation-gate.md). Increment 3
complete per the plan's ritual.
