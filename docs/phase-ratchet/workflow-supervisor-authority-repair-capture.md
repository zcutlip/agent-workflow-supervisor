# Workflow supervisor — authority review and gated repair

Status: assessment and repair decision, 2026-12-12. This is not a
RED-gate approval, implementation approval, or claim that the candidate
guards establish a security boundary.

The scope is the authority guards and documentation, with the boundary
principles they require. The separate SupervisionDropped cycle-locked
failure is outside this repair; it remains recorded in the challenges log.

## Contents

- **[Part I — Overall assessment](#part-i--overall-assessment)**: what is
  viable, what the candidate guards do, and what repository state this
  review covers.
- **[Part II — Essential philosophy](#part-ii--essential-philosophy-for-all-design-decisions)**:
  request/grant separation, workflow versus security enforcement, accepted
  limitations, and the long-term design compass.
- **[Part III — Evidence and findings](#part-iii--evidence-and-findings)**:
  observed implementation, test evidence, limits, and overstated claims.
- **[Part IV — Actionable recommendations](#part-iv--actionable-recommendations)**:
  documentation edits, non-negotiable behavior, code and live-host checks,
  and gated-repair acceptance criteria.

For a decision-maker, read Parts I and II. For the next implementation
assignment, start at Part IV and use Part III for supporting evidence.

# Part I — Overall assessment

## Decision and repository state

- Use a **gated repair increment**, separate from the accepted eleven
  Phase 4 increments. Do not silently call the work an already accepted
  twelfth increment.
- Preserve the existing implementation as candidate repair work. Apply
  the Phase 4 sequence: authority-model documentation first, RED suite
  and independent RED review, lock, implementation, independent
  implementation review, and host-level verification.
- The working tree was clean when this capture was written. The candidate
  code is committed as `2deb07f` (`workflow-supervisor: fence authority
  to private server and CLI`); the reviewed documentation is committed as
  `116aa18` (`docs: record authority-boundary guards and residuals`).
  Those commits are not independent-gate acceptance.
- Scope the repair to the authority claims, contract wording, candidate
  guard behavior, and host wiring discussed below. A new external authority
  service, OS-sandbox redesign, or broad shell-command parser is not
  silently included.
- An amendment to an existing phase contract records original wording,
  replacement wording, and reason. Any amendment to locked suites requires
  its own recorded failing-then-passing run and lock-record entry.

## Overall assessment

**The workflow supervisor can still achieve its useful purpose without
claiming to be a security sandbox. The current guards add friction against
two ordinary bypass routes; they do not establish a general user-only or
non-self-granting boundary.**

The product goal remains worthwhile: independent evidence-based review,
bounded steering and escalation, deterministic gates, locks, and explicit
handling of missing evidence can materially improve ordinary coding-agent
work. Lack of tamper resistance against arbitrary same-user code does not
erase those benefits.

The minimum promise is **operational workflow enforcement**: ordinary
supported actions cannot bypass the declared workflow, and missing evidence
or supervisor failure prevents advancement. The broader promise of
security enforcement against deliberate arbitrary-code evasion is not
available merely from a plugin with the builder's OS permissions.

That limitation is not a license to ignore straightforward bypasses. A
restriction can be accidental, eagerly worked around, or deliberately
evaded. The distinction between an eager agent and a malicious one is a
spectrum, not a reason to exclude all adversarial-looking actions from the
operational requirements.

# Part II — Essential philosophy for all design decisions

## Authority model: request is not grant

The durable rule is:

> The builder requesting a workflow instance start or stage transition
> must not grant its own request. The requesting and granting authorities
> must be separate. A grant may be exercised interactively by the user or
> automatically by mechanically gated code. A background reviewer may
> supply judgment to that code; its verdict is not itself a grant.

This corrects the shorthand “grants must come from the user.” User-driven
grants are one valid implementation, not the definition of a valid gate.
Fully automatic operation must not demand an interactive user grant when
its declared rules permit automatic advance.

“The agent” in a self-grant prohibition means the builder session whose
work would advance. A separate reviewer is not thereby forbidden to review
that builder. The gate owns the state transition and whether a verdict is
sufficient, including its treatment of reviewer failure or insufficient
evidence.

Where the host provides no authenticated subject or caller provenance,
server flags and command strings cannot alone establish this separation.
An implementation may narrow the host paths that possess the grant lever,
but must not describe that narrowing as proof of TUI identity or complete
self-grant prevention.

## Operational enforcement versus security enforcement

| Question | Required answer |
| --- | --- |
| Can ordinary supported actions advance without required checks? | No. Evaluate and persist them before the state change. |
| Can an eager builder use an ordinary tool/API/shell equivalent to skip the workflow? | Treat a discovered practical bypass as a defect or reduce the advertised promise explicitly. |
| Does unknown chronology or missing rule evidence count as success? | No. Record `unknown` and deny where the rule requires proof. |
| Can reviewer failure silently authorize advancement? | No. Park, deny, or require the specifically authorized user override. |
| Must every transition wait for interactive user input? | No. A clean mechanically gated automatic transition is valid when the contract says so. |
| Does a plugin alone resist arbitrary same-user alteration of code and state? | No. Say this is outside the tamper-resistance guarantee. |
| Can all shell writes be prevented by command-string classification? | No. Strong shell confinement requires restricted execution or an external OS boundary. |
| Does a CLI invocation denial guarantee an immutable audit event? | No. It is an operational signal unless separately protected. |

Ordinary supported actions include direct RPC calls available to the
builder, `edit`/`write`, normal shell commands, and the CLI forms the
project documents. They are not reduced to “what an ideally cooperative
model usually chooses.”

An accepted limitation must state:

1. **Preserved goal:** the user-facing behavior still guaranteed.
2. **Broken guarantee:** exactly what is no longer promised.
3. **Exposure:** the actor and concrete action that defeats it.
4. **Regression boundary:** which ordinary-path bypass remains a defect,
   even though deliberate arbitrary-code evasion is accepted.

Never use “not a security boundary,” “not malicious,” or “accepted for
now” without those four statements. This is a requirement on future design
and review as well as this repair.

## Long-term design compass

The purpose is not to make agent work appear supervised. It is to make
required checks and judgments actually govern the work, while preserving
honest uncertainty and human control where judgment is needed.

Prefer deterministic gate code over model promises, independent evidence
over builder summaries, explicit degradation over silent missing checks,
and clear operational claims over absolute security language. Keep
automatic work free of unnecessary user checkpoints without granting the
requesting builder authority over its own advancement.

Where strong integrity is desired, spend the complexity on isolation of
authority inputs and execution capability, not increasingly elaborate
parsing of arbitrary command strings. Until such a boundary is chosen and
verified, describe the supervisor as a workflow-control system with
resistance to ordinary bypasses, not as a tamper-resistant security
system.

# Part III — Evidence and findings

### Reviewed changes

- `src/plugins/workflow-supervisor/index.ts` adds
  `isPrivateAuthorityServer(process.argv)` before `workflowStart` and
  `workflowTransition`.
- `src/plugins/workflow-supervisor/server-mode.ts` accepts `--stdio`
  unless `--service` is also present.
- `src/plugins/workflow-supervisor/index.ts` also handles `shell` in the
  permission hook. It invokes `cli-guard.ts` before checking for an
  instance, provided policy resolution and workflow resolution succeeded.
- `src/plugins/workflow-supervisor/cli-guard.ts` recognizes direct
  `opencode` command heads, path forms, common wrappers, assignments,
  sequencing, and `npx`/`bunx opencode`. It deliberately does not parse
  commands embedded in quoted interpreter input or scripts.
- The documentation changes are in `docs/glossary.md`,
  `docs/phase-ratchet/workflow-supervisor-authority-boundary.md`,
  `docs/phase-ratchet/workflow-supervisor-challenges.md`,
  `docs/phase-ratchet/workflow-supervisor-phase-4.md`, and
  `src/plugins/workflow-supervisor/README.md`.

### What the review can support

The candidate implementation puts the server check before either authority
operation. It refuses shared-service and default-mode argument shapes.
The direct CLI fence includes a pre-instance branch and avoids treating
ordinary occurrences of the word “opencode” as an invocation.

A delegated fresh run on 2026-12-12 reported **409 pass, 0 fail**, across
22 files, 1,344 `expect()` calls, using `bun test
src/plugins/workflow-supervisor`. The four `reviewer ... NOT archived`
lines were known harmless output. `git diff --check` was clean on the
reviewed working tree. These results verify that suite, not every host
seam, independent review, or external live probe.

The authority-boundary document records earlier live probes of a shared
service refusal and a direct CLI denial. These remain historical evidence,
not a replacement for running the current implementation through its
actual registration and permission paths during this repair.

### Limits and overstated claims

- `isPrivateAuthorityServer` identifies an argument shape. A process
  started with `--stdio` is not thereby proven to have been spawned by a
  TUI. The guard cannot itself authenticate the grant caller.
- “Every such end-run starts with the opencode binary” is too strong. A
  process can start a server or make HTTP requests without that CLI. The
  CLI fence reduces convenient paths; it does not cover all API access.
- `bash -c '…'`, scripts, and interpreters remain direct, explicitly
  documented fence bypasses. They belong to operational exposure, not
  only to a far-away malicious threat model. How far this repair narrows
  them is an acceptance decision, not a claim of complete shell parsing.
- The permission hook's catch-all returns without a supervisor denial.
  This fail-open usability choice must not be described as fail-closed
  security. Configuration absence and lack of an active instance also
  have deliberately different behaviors from an active enforce-mode
  instance; test and document each rather than conflating them.
- CLI-denial incident persistence has an empty rejection handler. A
  denial therefore does not guarantee an incident exists. A failed
  required gate record must block its transition; an unrecorded denied
  command must still be counted as a visibility failure, not silently
  treated as proof of surveillance.
- “The state directory is the next problem, and the largest one left” is
  too narrow. Loaded plugin code, project/user policy, workflow
  definitions, static permission rules, and state all affect the meaning
  of a grant. Same-user writability of those inputs is a broader
  integrity limitation than one ledger file.
- A hash-chained ledger detects partial changes relative to retained
  trusted hashes. It does not establish integrity against a writer who
  can replace the chain, trusted inputs, and verification code.
- Bypassing commands may leave a visible host transcript, but same-user
  writable incident records are not a tamper-resistant audit trail.
- The unit run does not prove RPC registration, permission-hook delivery,
  TUI path use, or deployment of exactly one plugin copy. These host seams
  need direct verification before delivery is claimed.

# Part IV — Actionable recommendations

## Documentation edits

Update these during the documentation phase of the repair, without
claiming that their replacements implement automatic granting:

- **`docs/glossary.md`, `User`:** replace “The only authority a gate
  recognizes” with the user's ownership and explicit approval/override and
  escalation role. Include automatic gate grants where the contract
  permits them.
- **`docs/glossary.md`, `Reviewer`:** retain fresh-context, evidence-bound,
  read-only, advisory judgment. Make explicit that a verdict is gate input,
  not a state-changing grant.
- **`docs/glossary.md`, `Instance`:** remove the assumption that every
  instance is started by the user. Starting is an authorized operation
  subject to the workflow's supervision mode.
- **`docs/glossary.md`, `Transition`:** replace “waiting on the user's
  grant” with the requesting/granting distinction and automatic clean-gate
  possibility.
- **`docs/glossary.md`, `Authority`:** define separation of initiation
  from authorization, not two RPC names reserved to an interactive user.
  Distinguish grant authority, deterministic rules, reviewer advice, and
  host authentication. Do not imply that server flags authenticate a TUI.
- **`docs/glossary.md`, `Approval / grant`:** state both user-driven and
  automatic paths. A user grant overrides only the specifically permitted
  cases; a clean automatic grant is not an override.
- **`docs/glossary.md`, `Cooperative-agent limit`:** replace the simple
  exclusion of all workaround behavior with the explicit operational and
  security guarantees below.
- **`docs/phase-ratchet/workflow-supervisor-phase-4.md`, Approval:** stop
  treating a single user-only command as the only clean approval model.
  Preserve explicit user decisions for informed approval, overrides,
  failures, waivers, and questions; explain automatic clean transitions.
  Revise the sentence implying that only OS isolation has any mechanical
  significance.
- **Authority-boundary note:** classify the shared-service check and CLI
  fence as candidate operational guards. Define precisely what their live
  probes demonstrate. Replace “only the state store remains” with the
  complete writable-input qualification.
- **Challenges log:** reflect both grant modes and the broader integrity
  limitation. Keep the already-recorded SupervisionDropped issue separate.
- **README files:** use “workflow supervisor” for the whole system and
  “plugin” for its OpenCode adapter/package. State current behavior, not
  planned unattended enforcement as an existing feature. The root warning
  still says this is not usable yet; do not weaken it here.

Documentation may settle vocabulary and expose decisions; it may not
silently redefine the Phase 4 contract or claim an unbuilt automatic path.

## Realistic outcome

**Can the project reach its standard? Mostly yes.** It can require checked transitions, independent review,
no silent success on absent evidence, useful steering, bounded escalation,
and automatic gate decisions. These do not depend on a strong security
sandbox.

Two claims require narrower wording: complete prevention of shell writes
and tamper resistance when the builder has equivalent OS permissions.
For those, the supervisor can limit common paths, expose attempts where
observation works, and avoid treating untrusted records as independent
proof. Stronger claims require capability restrictions and an external
integrity boundary.

## Non-negotiable behavior to verify

- The requesting builder cannot grant through ordinary supervisor RPC,
  TUI-command, or supported automation paths intended for a different
  authority. Where host provenance is unavailable, explicitly describe
  the remaining limitation rather than claiming complete caller
  authentication.
- Automatic granting, if retained in the contract, is performed by gate
  code only after required rules, review requirements, locks, and grant
  freshness have succeeded. The reviewing model never mutates state.
- Required test commands run in production gate code. Their command,
  exit status, expected result, captured output, and persistence failure
  determine the outcome; no builder summary substitutes for the run.
- Rejected operations leave protected state byte-unchanged. Missing or
  corrupt evidence, stale pending grants, reviewer failure, and required
  record-persistence errors cannot become clean advancement.
- Ordinary tool writes are denied outside the current stage/lock rules in
  enforce mode. Shell classification has explicitly bounded power; this
  repair does not assert complete shell-write prevention.
- Supervisor activation, workflow-resolution failure, and host-event or
  plugin-loading failures surface as an explicit degraded state. No
  silently inactive enforce-mode workflow is presented as supervised.
- Denial and incident failures are observable. Only authority records
  required for a gate are themselves advancement-blocking; a failed
  optional incident append does not retroactively turn a correct denial
  into permission to proceed.
- Every newly introduced RPC, permission branch, command path, and
  automatic/manual surface is exercised through the real host, not just
  through imported functions.

## Code and live-host verification work

- Pin the documented server-mode argument matrix, including explicit
  service precedence. Do not broaden the input shape without an amendment.
- Pin the direct CLI shapes already claimed, non-invocation text, the
  instance-absent branch, resolution-failure behavior, and the stated
  interpreter residual.
- Add composition tests in which production `index.ts` owns the server
  check, CLI denial, incident dispatch, and protected operation. A test
  that itself performs a step of the flow does not certify that production
  wiring performs it.
- Exercise both authority RPCs against a shared/default server and the
  allowed private-server shape; verify the actual returned refusal and
  absence of a state mutation.
- Exercise the permission event with a real builder shell call before an
  instance exists and with one active; verify denial and incident status.
  Probe an ordinary documented residual separately, without writing to
  workflow state or altering the host installation.
- Probe missing or failed required persistence at the authority boundary;
  prove the grant does not land. Do not claim an incident must always be
  durable where the implementation explicitly treats it as best effort.
- Decide explicitly whether the CLI fence's already-documented quoting
  bypass meets the practical-bypass regression standard. If it remains,
  reduce its claim precisely; do not purchase marginal command coverage
  with a shell interpreter or broad false positives.
- Any change to caller provenance, sandboxing, or authority-process
  architecture is a separately scoped design decision, not incidental
  implementation detail of this repair.

## Gated-repair acceptance criteria

- Documentation amendments distinguish requesting, reviewing, granting,
  automatic operation, and user override without contradiction.
- A focused RED suite maps to those decisions and the candidate behavior.
  Failure totals decompose by actual missing behavior or symbol and sum
  exactly.
- The registered `workflow-reviewer` reviews that suite through the
  standing fidelity, completeness, satisfiability, and mechanics
  questions. Its findings are delivered to the acting builder's next
  assignment.
- Hashes and only factual gate-round/build lines enter the lock record.
  Narrative and evidence stay in the gate files.
- The implementation is reviewed against the authority decisions and
  acceptance bullets, not merely its own tests.
- Real-host probes cover RPC, permission, and TUI/automatic routes that
  the change claims. Current code, configuration, and plugin load state
  are recorded as evidence.
- Fresh full-suite and `git diff --check` results are recorded from actual
  runs. Any noise is named from output rather than recalled.
- Completion claims list landed behavior, observed live behavior, and
  remaining limitations separately. A green suite alone is not acceptance.

## Repair record

### RED
- Suite `src/plugins/workflow-supervisor/authority.test.ts` — 29 tests;
  locked 2026-12-17, sha256
  `3bd954b76fb74db9923639e4cf65ed690e032f74f54ebcbec17dff296104f2de`.
  RED 29 tests, 20 pass, 9 fail (6 missing degraded surfaces: 5
  `badge.degraded` + 1 `degraded` RPC schema field; 3 missing
  visible-fallback warnings); baseline 409 green (438 total, 429 pass,
  1429 assertions).
- Gates: RED two rounds (CONCERNS → SUPPORTS_TRANSITION) →
  `authority-repair-red-gate.md`.

### Implementation
- Built: `degraded` badge state + RPC schemas (`supervision.ts`,
  `rpc.ts`), deduped degraded emission and below-enforce visible
  fallback (`index.ts`), `ws:degraded` footer (`tui.tsx`),
  `degraded: null` in unlocked `supervision.test.ts` badge shapes.
  Green 438/438 (1463 assertions), locked suite untouched.
- Gate: SUPPORTS_TRANSITION, two minor evidence-wording findings
  closed in evidence → `authority-repair-implementation-gate.md`.
- Live-host verification (2026-12-18, OpenCode 2.6.4):
  `authority-repair-live-verification.md` — degraded/fallback surfaces,
  private vs shared authority routes, CLI denial/incident, residual,
  persistence refusal, automatic checkpoint all observed; one defect
  found and fixed live (`tui.tsx` failure toasts → `context.ui.toast.show`),
  suite 438/438 after fix. Limits: event-stream failure and
  plugin-load failure not live-induced; shared HTTP route refuses at
  `rpc.unavailable` before the handler.

