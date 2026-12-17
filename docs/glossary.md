# Glossary

Status: draft, 2026-12-07. One meaning per term. Where a word carries more
than one sense in this project, the entry says which sense the documents
use and which words to use for the others. The Companion design keeps the
same discipline (`docs/claude-port/docs/glossary.md`); terms shared with it
are marked *(shared)* and **follow the Companion's wording — it is
authoritative for concepts common to any harness**. A term only this
project uses is marked *(project-specific)* with the reason it exists.

Specified in: requirements `workflow-supervisor-requirements.md`, the
phase contracts `workflow-supervisor-phase-{2,3,4}.md`, the format
`docs/claude-port/docs/workflow-format.md`, the plugin
`src/plugins/workflow-supervisor/`.

## Actors

| Term | Meaning |
| --- | --- |
| **User** | The person who owns the policy, grants approvals and overrides, and receives escalations. Owns the authority over a gate's outcome; where the contract permits, a clean gate may also advance automatically on recorded results (see Approval / grant). |
| **Builder** | The agent session doing the project work. One builder throughout; the stage rules, not a different agent, constrain it. |
| **Reviewer** | A fresh, evidence-bound, read-only agent session started for one checkpoint or one transition review. Its verdict is input to a gate's decision, never a grant or a state change. |
| **Workflow supervisor** *(shared)* | The whole deterministic extension: the plugin server half, the TUI half, the reviewer agent, the state on disk. Never a model itself except through the reviewer it launches. "Supervisor" alone is avoided — see Words to avoid. |
| **Plugin** *(project-specific)* | The OpenCode implementation of the workflow supervisor: `src/plugins/workflow-supervisor/`. The Companion's equivalent is its "engine plus adapters" package; the word plugin is the host's packaging term. |
| **Engine** *(shared)* | The part of the supervisor that holds all logic: here, the server-side modules of the plugin (`index.ts` and the `*.ts` logic beside it). Everything host-facing is an adapter. |
| **Adapter** *(shared)* | A thin program that connects a host mechanism — a hook, an RPC method, a TUI command — to the engine, holding no logic. Here: the event subscription glue, the RPC channel, the TUI command shims. |
| **Host** | OpenCode — the process that loads the plugin and delivers events (sessions, executions, tool calls). |
| **Harness** | An agent host generally (OpenCode, Claude Code). Used when a statement must hold for any implementation. |
| **Test subagent** | The fenced agent that runs test commands (read- and edit-denied; shell only). Delegated suite runs go to it, never to general. |
| **Commit agent** | The dedicated git-commit session. It reports mechanics; it does not decide or perform supervisor work. |

## Workflow structure

| Term | Meaning |
| --- | --- |
| **Workflow definition** *(shared)* | The data file describing a workflow: stages, scope, transitions, locks, and rule primitives. A definition never contains globs or command lines; it names roles. Selected by the policy's `workflow` field. |
| **Playbook** | Retired word. It was the policy field naming the definition; renamed to `workflow` on 2026-12-07 (the old field is rejected with a rename error), and "workflow definition" is the term for the file itself. |
| **Policy** *(shared)* | `.opencode/workflow.jsonc` — the user-owned file that activates supervision for a project and binds path and command roles. Malformed policy fails closed. |
| **Contract** *(shared)* | The file the policy names as the baseline the reviewer judges against. It states what is being built. Changing it during a stage is a scope event, not administration. |
| **Stage** *(shared)* | One named step of a workflow definition (`red`, `green`, `refactor`). Exactly one is current. Never "phase" — see Words to avoid. |
| **Cycle** *(shared)* | One pass through the repeating part of a workflow, begun by entry into a `starts_cycle` stage. |
| **Instance** *(shared)* | One run of a workflow in one worktree, from its start to a terminal stage or an end. Starting is an authorized operation, subject to the workflow's supervision mode. State: `instances/<id>/`. |
| **Terminal stage** *(shared)* | A stage that ends the instance when entered. Supervision ends with the work; no turn checkpoint fires for an ended instance. |
| **Tier** *(shared)* | Where a definition comes from: project, user, or built-in, searched in that order. A qualified name selects one tier and skips the search. |
| **Pins** *(shared)* | The resolved definition's tier, path, and hash, plus the policy's hash, recorded when an instance starts. A later difference is a mismatch and fails closed. |
| **Adoption baseline** *(shared)* | What the worktree looked like when the instance started — the HEAD commit and the contract hash — so historical tests-first evidence is never claimed for a project that adopted supervision mid-life. |
| **Implicit checks** *(shared)* | The scope and lock checks the engine runs on every transition without the definition listing them. |
| **Transition** *(shared)* | A move from one stage to another, `<from> -> <to>`. A builder may request one; a request is not a grant. A **pending** transition has been requested and awaits its grant — the user's, or gate code's automatic grant when the declared rules are clean. |
| **Rule / primitive** *(shared)* | A check attached to a transition. Every rule uses one primitive: `run`, `changed`, `written_before`, `diff_budget`, `artifact`, `committed`, `review`, `approval`. |
| **Scope** *(shared)* | The path roles a stage may write. Not the `scope-guard` workflow. |
| **Path role / command role** *(shared)* | A name for a file set or a command that the policy binds to globs or a shell line. A file matching no path role is **unassigned**. |
| **Lock** *(shared)* | A formal freeze on the files of one or more roles: a hash manifest, denied tool writes, re-verification at every transition. Always this mechanism, never "a commit that fixes something". |
| **State mutex** | The PID-file mutex that serializes the plugin's own state writes (recorded as amendment A8 in place of the Companion's `flock`). Never called a "lock". |
| **Snapshot** | The working-tree state recorded at stage entry, used by scope and budget checks. |
| **Start rules** *(shared)* | Rules checked once when an instance starts, because no transition leads into the initial stage. Parsed and validated here; not yet evaluated (open parity item). |

## Evidence and state

| Term | Meaning |
| --- | --- |
| **Checkpoint** *(shared)* | One review of the work at a moment: evidence captured, a reviewer run, a durable report and ledger entry. A checkpoint is never a transition. |
| **Checkpoint trigger** *(shared)* | What started a checkpoint: `execution` (turn end), `explicit` (user command), or `transition` (a `review` rule inside a transition request). |
| **Turn review** *(shared concept)* | A checkpoint with trigger `execution`: the automatic review fired when a session's turn ends. It judges the turn's claims and work; its verdict is the one retained on the badge's `review:` field. |
| **Transition review** *(shared concept)* | The reviewer run for a transition's `review` rules. Its judgment is recorded in the transition record and ledger, never on the badge. |
| **Increment review** | The build-process gate over one Phase 4 increment's RED suite or implementation. Not a transition gate — see Words to avoid. |
| **Gate** *(shared)* | The whole mechanism deciding whether a transition may proceed: its rules, the implicit scope and lock checks, and the approval requirement together. Never one hook or one check. |
| **Verdict** *(shared)* | The reviewer's one-word result: `SUPPORTS_TRANSITION`, `CONCERNS`, `INSUFFICIENT_EVIDENCE`, or `NOT_REQUESTED` (and the stored outcomes `clean`, `concerns`, `insufficient`, `supports`, `failed`, `unknown`). Advisory; never an authority. |
| **Authority** *(project term)* | The separation of requesting from granting: the builder may request an instance start or a transition; a separate authority grants it — the user interactively, or gate code automatically when the declared rules are clean. Grant authority is distinct from deterministic rules, reviewer advice, and host authentication (the API password). Candidate operational guards narrow the host paths that carry the grant lever — `workflowStart`/`workflowTransition` refuse outside a private `--standalone` argument shape (`server-mode.ts`), and agents are denied the opencode CLI (`cli-guard.ts`) — but they do not authenticate the caller. Evidence and residuals: `workflow-supervisor-authority-boundary.md`. |
| **Finding** *(shared)* | One deviation in a report: severity, requirement, evidence, deviation, minimum correction. Severity is keyed to consequence: **blocking** (a wrongly granted transition or violated lock), **major** (could mislead a gate decision or force rework), **minor** (everything else). |
| **Report** | The reviewer's output for a checkpoint, stored under the checkpoint directory (`report.md` here; a structured `report.json` is an adopt item from the Companion). |
| **Evidence** *(shared)* | What a checkpoint captures: working diff, changed paths, the user's request, the builder's last text, the contract, modes, completeness flags, provenance. |
| **Envelope** *(shared)* | What the reviewer is handed: assignment, request, mode, evidence paths, provenance, and the rules already verified. |
| **Ledger** *(shared)* | The append-only, hash-chained record of state changes and judgments (`ledger.jsonl`), written through the state mutex. |
| **Claim** *(shared)* | The exclusive creation of a checkpoint's identity record. The first claim wins; a duplicate starts no reviewer. Claims survive restarts. |
| **Write event** *(shared)* | One entry in the hash-chained log of file writes the harness reported, with a sequence number. The record of ordering for `written_before`. |
| **Unobserved path** *(shared)* | A changed path with no write event in the checkpoint's window, such as a file changed through a shell. Any unobserved path sets chronology unavailable (`chronologyAllowed: false`). Not to be confused with git's "untracked". |
| **Incident** *(shared)* | A failure or skip the supervisor itself records, in `incidents.jsonl` with a kind. The full set as implemented: `findings_wake`, `findings_held_wake`, `findings_rearmed`, `defer_rearmed`, `defer_deadline_forced`, `defer_paused_user_wait`, `steering_escalated`, `minor_report_only`, `review_failed`, `archive_failed`, `archive_unverified`, `informed_scope_violations`, `write_capture_failed`, `write_fence_denied`, `chore_turn_skipped`, `muted_turn_skipped`, `user_driven_stage_skipped`. |
| **Steering** *(shared)* | Delivering a reviewer's findings, or a pending-transition notice, to the builder. |
| **Steering budget** *(shared)* | The bounded count of repeat-carrying deliveries before escalation (default 3 per session). A review with no blocking or major findings resets it; new findings always deliver. |
| **Delivery record** *(shared)* | The record of findings sent toward a builder. The Companion's word for the concept; here it is stored as `steering.jsonl` (one entry per delivery attempt) plus `steering-acks.jsonl` (proof a send actually carried the wake). "Steering log" in code and docs names the file, not a different concept. |
| **Wake** *(project-specific)* | A synthetic message with `resume: true` that starts an idle builder's turn to act on delivered findings. Delegate episodes only; collab never wakes. The Companion describes the act (and its host mechanism) without a single term. |
| **Held wake** | A wake withheld because another session in the same folder is active; released when the folder is quiet. |
| **Defer / deferred run** | A checkpoint held because a background helper is still running the command a gate depends on, with a deadline and a durable record that survives reloads. |
| **Chore turn** *(shared)* | A turn that wrote no files and ran only git-family commands. Not reviewed automatically (Companion lesson 23 uses the same word). |
| **No-op turn** *(project-specific)* | A turn that changed no files; reviewed claims-only. |
| **Evidence hash / checkpoint ID** *(shared)* | The hash over the evidence without provenance; with session and trigger it gives the checkpoint's identity and deduplication key. |

## Modes and authority

| Term | Meaning |
| --- | --- |
| **Mode** *(shared)* | How much authority the supervisor has: `off`, `advisory`, `steer`, `enforce`. |
| **Requested vs effective mode** *(shared)* | What the policy asks for and what the implementation actually delivers. A mode is never claimed beyond what is implemented. |
| **Informed advisory** *(project-specific)* | Our name for advisory with a definition present: the same evaluation code behind an `enforced` flag, results recorded `enforced: false`, stage rubrics and rule results in the envelope, transitions requestable with results attached. The Companion specifies the same behavior in its modes table without naming it. |
| **Episode / collab / delegate** *(project-specific)* | Our names for the per-session authority switch. **Delegate** (default): per-turn review, findings deliver and may wake. **Collab**: review paused, findings route to the user. Manual-on, reset at stage boundaries. The Companion describes the same switch as the user-held "I'm driving" control (lessons row 1) without naming a vocabulary. |
| **Mute** | A per-session "do not supervise" flag, independent of episode mode, for utility sessions. |
| **Approval / grant** *(shared)* | A transition's authorization. Two paths: an explicit user grant through a surface the builder cannot reach (`/ws-transition`), recorded in the ledger with its source; or an automatic grant by gate code when the declared rules are clean and the contract permits advancing without the user. A clean automatic grant is not an override; a user grant overrides only the specifically permitted reviewer-failure cases (see Override). |
| **Escalation** *(shared)* | A stop that hands a decision to the user: the steering limit reached, a gate repeatedly denied, a reviewer repeatedly failing, or an approval nobody can satisfy. |
| **Declared vs enforced** *(shared)* | A rule is declared when the definition contains it and enforced when the engine actually checks it. The ledger and reviewer envelope record which. A rule that is declared but not enforced must never present as a guarantee (our start rules are currently in this state). |
| **Supervision** *(shared)* | Whether a user is present: `attended` or `unattended`. Independent of mode. Reserved here for that axis — the project's activity is "workflow supervision". |
| **Override** *(shared)* | An approval that grants a transition a gate denied for reviewer failure alone, recorded as an override in the ledger with the failing rule IDs. Locks and failed deterministic rules are never overridable from inside the gate. |
| **Reopening (sanctioned)** | The priced way to amend a locked test set: a recorded user grant, the RED-entry reset performed by the API, fresh failing-test evidence, and a replaced manifest; side doors refuse while a reopening is open. |
| **Fail closed** *(shared)* | When configuration is malformed or evidence is missing, deny and report rather than proceed. |
| **`unknown`** | The third rule result, beside pass and fail: the condition is unprovable (e.g. an unobserved write). Below enforcement it is recorded and denies nothing; in enforcement it denies. Never a guessed verdict. |
| **Cooperative-agent limit** *(shared)* | What the supervisor does and does not guarantee. **Preserved:** operational workflow enforcement — ordinary supported actions cannot bypass the declared workflow, and missing evidence or supervisor failure prevents advancement. **Not promised:** resistance to deliberate arbitrary-code evasion — a same-user process can rewrite loaded code, policy, definitions, static permission rules or state. **Exposure:** the builder executing code outside supported tools (tests, scripts, interpreters) or a same-user process with filesystem access. **Still a defect:** any ordinary-path bypass of the declared workflow (a supported RPC, `edit`/`write`, a normal shell command, a documented CLI form). Every limitation stated in these docs carries these four parts. |
| **Amendment (A*n*)** | A recorded change to a locked contract or test baseline: original wording, new wording, reason, and a fresh run before implementation resumes. |

## Build process (this repository)

| Term | Meaning |
| --- | --- |
| **Phase 1–5** | This project's development phases (on-demand review, observation, steering, deterministic gates, reliability). "Phase" is only for these — never for a workflow stage. |
| **Increment** | One gated unit of a Phase build (Phase 4: eleven). Own RED suite, independent review, lock, implementation, implementation review. |
| **RED / GREEN / REFACTOR** | Both the tdd workflow stages and the build-increment gates borrowing the names. Context says which; in build docs say "increment RED" or "increment implementation". |
| **Lock (build)** | The recorded SHA-256 of a suite accepted as a fixed baseline. Distinct from the file-freeze lock inside a workflow; context says "locked suite" vs "role lock". |
| **Gate file** | The durable record of one increment's review rounds (`docs/phase-ratchet/increment-N-*.md`). |
| **Evidence file** | Transient reviewer input (`.opencode/workflow-review/`, gitignored), never a verdict record. |

## Words to avoid

| Avoid | Why | Use |
| --- | --- | --- |
| "phase" for a workflow stage | The Companion and this project both had "phase" floating between senses. | "stage" |
| "gate" for one hook or check | A gate is the whole transition mechanism. | "permission hook", "scope check", "lock check", "rule" |
| "gate" for build reviews | Same word, different mechanism. | "increment review" |
| "playbook" for a workflow definition | The policy field was renamed `workflow` on 2026-12-07 and the old name is rejected; "workflow definition" is the term for the file. | "workflow definition" (or "definition"); policy field `workflow` |
| "lock" for the state mutex | "Lock" always means the file-freeze mechanism. | "state mutex" |
| "supervisor" alone | The host's sandboxing parent process (nono's supervisor) shares the name. | "workflow supervisor" |
| "supervision" alone | Reserved for the attended/unattended axis; the project's activity is workflow supervision. | "supervision mode" or "workflow supervision" |
| "waiver" | Same concept as an override; the Companion's word and our ledger's word are "override". | "override" |
| "steering log" as a concept name | It is a file name; the concept is the delivery record. | "delivery record" (file: `steering.jsonl`) |
| "trigger" for a lock start | "Trigger" already means what starts a checkpoint. | "the lock's `at`" |
| "checkpoint" for a stage change | A checkpoint is a review; a stage change is a transition. | "transition" |
