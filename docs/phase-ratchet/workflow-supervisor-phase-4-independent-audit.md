# Workflow Supervisor — Phase 4 Independent Readiness Audit

Status: **NOT READY**. Audited 2026-11-29. The implementation is green, but the Phase 4 draft is not yet a consistent, traceable contract against which to write the RED suite.

Scope: read-only review of the Phase 4 draft, gap audit, standing requirements, prior phase contracts and challenge log, the three vendored companion documents, the live plugin and reviewer/command contracts, and the upstream `edseabolt/turnstile` README. No project files were changed during the audit.

## Blockers

~~1. **The claimed decision register (a)–(p) is incomplete.** The draft claims all positions are recorded (`docs/phase-ratchet/workflow-supervisor-phase-4.md:5`), but the audit labels only a2, c, f, g, i, j, k and m–p; a and l appear only as unlettered resolutions, and b, d, e, h are absent (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:31-97`, `:142-169`).~~
   - ~~**Minimum correction:** provide an explicit a–p table with decision text and Phase 4 section, or correct the claimed range.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Added §16 settled-positions register to the draft, mapping every letter (a)–(p) to its contract section; b and h were superseded (noted), d and e remain open mechanics.

~~2. **Evaluation order contradicts the adopted format.** The draft says evaluation “stops at the first failure” while also requiring every deterministic rule to persist evidence (`docs/phase-ratchet/workflow-supervisor-phase-4.md:48-53`). The companion requires **all** deterministic rules to run, collecting every failure; only review is skipped after deterministic failure (`docs/claude-port/workflow-format.md:297-307`).~~
   - ~~**Minimum correction:** remove first-failure stopping, or record and justify a deliberate divergence.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §6 now runs every deterministic rule with every failure recorded; review fires only if all passed. Adopted the companion order, no divergence.

~~3. **Primitive time scopes are incorrect.** The draft runs `changed`, `artifact`, and `diff_budget` against the stage-entry snapshot (`docs/phase-ratchet/workflow-supervisor-phase-4.md:59`). The companion scopes `changed` to the current cycle, `diff_budget` to the current stage, and `artifact` to the artifact’s current contents—not a snapshot diff (`docs/claude-port/workflow-format.md:344-353`, `:389-396`).~~
   - ~~**Minimum correction:** specify each primitive’s actual baseline separately.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §7 now scopes `changed`/`written_before` to the current cycle (defined), `diff_budget` to stage-since-entry, `artifact` to current contents, `committed` per the companion; scope/lock checks stay stage-scoped.

~~4. **Approval authority is internally contradictory.** Engine-made grants are out of scope (`docs/phase-ratchet/workflow-supervisor-phase-4.md:11`), yet clean transitions without an approval rule advance without the user (`:53`). Below `enforce`, the draft promises “informed grants” (`:9`), while the companion requires explicit user approval for every outside-`enforce` transition (`docs/claude-port/workflow-format.md:54-55`, `:459-468`).~~
   - ~~**Minimum correction:** provide a mode-by-mode authority matrix and reconcile all three statements; if clean transitions auto-advance outside `enforce`, record that as a deliberate divergence.~~
  - **Resolved:** 2026-11-29 18:41
  - **Resolution:** Draft §10 now carries the mode-by-mode matrix: no playbook means no transitions; with a playbook, clean transitions without an approval rule advance in every mode, otherwise the user-only command grants. Divergence from the companion recorded — a grant with nothing to judge is the critical path.

~~5. **Terminal-stage lifecycle is missing.** The audit adopts terminal stages ending supervision, explicit checkpoints remaining available, and explicit restart semantics (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:111`; `docs/claude-port/workflow-format.md:589-608`). Neither the instance section nor build order carries this (`docs/phase-ratchet/workflow-supervisor-phase-4.md:40-44`, `:108-118`).~~
   - ~~**Minimum correction:** add start, terminal-end, explicit-review, current-instance, and restart behavior to the contract and build step 2.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §5 now carries start/end/restart/current-instance semantics and step 2 includes the lifecycle.

~~6. **Accepted Phase 3 routing obligations disappear.** Stage declarations must add `driven: user|agent` (`docs/phase-ratchet/workflow-supervisor-phase-3.md:34-38`); contract-file routing is explicitly interim until then (`:150-152`), and collab must automatically switch off at stage transitions (`:167-171`). Phase 4 instead preserves contract-file routing and episodes without either change (`docs/phase-ratchet/workflow-supervisor-phase-4.md:90-94`).~~
   - ~~**Minimum correction:** add stage-driven routing, A7 supersession, and automatic collab reset at transitions.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §12 now requires the `driven` field, records the A7 proxy as superseded, and resets collab at every stage transition.

~~7. **Locked-test reopening cannot operate as written.** The draft simultaneously denies writes to locked tests and says to amend them before rerunning RED, without defining an authorized unlock/reopen operation (`docs/phase-ratchet/workflow-supervisor-phase-4.md:84-86`). The adopted lock semantics deny every write to a matching role (`docs/claude-port/workflow-format.md:318-326`).~~
   - ~~**Minimum correction:** specify the user authorization, temporary write permission, stage/cycle reset, RED evidence requirement, and creation of the replacement lock manifest.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §11 now specifies the full reopen operation: user authorization, scoped temporary write permission, stage/cycle reset, RED evidence, replacement manifest.

~~8. **The durable write log is a principle-level decision hiding under “draft to confirm.”** The draft first says chronology **needs** a durable hash-chained log, then labels that same log proposed (`docs/phase-ratchet/workflow-supervisor-phase-4.md:66-70`). The audit still offers durable logging versus deriving events per window (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:156-160`). This determines restart survival, tamper evidence, and what `written_before` can prove—not merely a path or timeout.~~
   - ~~**Minimum correction:** settle the capture mechanism before RED, or exclude enforceable `written_before` from this phase.~~
  - **Resolved:** 2026-11-29 18:41
  - **Resolution:** Settled — durable log is built (draft §8); the blind slice is closed by the stage-scoped shell fence where denial applies, and harmless record-only everywhere else.

## Major findings

~~9. **Built-in adoption was narrowed without a recorded divergence.** The audit adopts `tdd`, `bug-fix`, `scope-guard`, and `contract-lock` unchanged (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:103`), and separately settles scope-guard as the resting default (`:51-53`). The draft adopts only two built-ins (`docs/phase-ratchet/workflow-supervisor-phase-4.md:15`).~~
   - **Minimum correction:** restore all four and state how the scope-guard default is represented, or document the exclusions as deliberate divergences.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §2 adopts all four built-ins and names scope-guard as the resting default (c).

~~10. **Definition-authoring decision (g) is absent.** The settled behavior includes drafting from the nearest built-in, user approval before pins, and hand/third-party authoring remaining valid (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:46-50`). The draft has only an authoring warning and no corresponding build step (`docs/phase-ratchet/workflow-supervisor-phase-4.md:64`, `:108-118`).~~
    - **Minimum correction:** add the authoring contract and an independently testable build step.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Authoring contract added to draft §2 differences and its own testable build step (skill + catalogue).

~~11. **Advisory cross-stage help (k) is only partially carried.** The settled decision requires the supervisor to perform the diff-versus-scope check so the user reads a verdict rather than walking the diff (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:75-80`). Phase 4 specifies scope evaluation at transitions and rubrics for informed review, but no scope result on routine informed checkpoints (`docs/phase-ratchet/workflow-supervisor-phase-4.md:48-53`, `:113`).~~
    - **Minimum correction:** require non-enforcing scope evaluation and persisted results on every informed-advisory checkpoint.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §9 now requires non-enforcing scope evaluation with persisted results on every informed checkpoint, and the envelope lists verified rules.

~~12. **Settled actor-attribution rules are absent.** The audit says actor identity never decides a rule, unattributed changes default to the stage owner with origin disclosed, and out-of-band user work is exempt (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:82-87`). The draft’s rule and write-log sections do not carry those rulings (`docs/phase-ratchet/workflow-supervisor-phase-4.md:57-70`).~~
    - **Minimum correction:** add them explicitly to evaluation and evidence semantics.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §7 now states gates run on what/when, never who; unattributed defaults to stage owner disclosed; user out-of-band work exempt.

~~13. **Decision (o) was weakened from “no chains” to “single parent.”** The audit prohibits inheritance chains (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:144-146`); the draft prohibits multiple parents but would still permit A→B→C chains (`docs/phase-ratchet/workflow-supervisor-phase-4.md:11`, `:21`).~~
    - **Minimum correction:** state “one parent, no transitive chains; resolution remains flat and deterministic.”~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Draft §2 now reads one parent, no transitive chains, flat deterministic resolution.

~~14. **Command hosting is simultaneously settled and undecided.** The audit calls plugin execution and the 600-second timeout settled (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:54-58`), then later calls the same proposal draft-to-confirm (`:153-155`); the draft repeats the latter (`docs/phase-ratchet/workflow-supervisor-phase-4.md:60`, `:103`).~~
    - **Minimum correction:** choose one authoritative status. The already-settled plugin execution should not remain open; only genuinely unspecified environment details should.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Split recorded in both docs: plugin execution settled (i), only timeout (600 s) and environment details proposed.

~~15. **Several adopted safeguards have no traceable Phase 4 home:**~~
    - ~~Config-read containment, regular-file, size, UTF-8, and byte-hash hardening (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:116`). **Minimum correction:** add these to loading and build step 1.~~
    - ~~Listing mechanically verified rules in the reviewer envelope (`:117`). **Minimum correction:** add this to the draft’s envelope contract at `docs/phase-ratchet/workflow-supervisor-phase-4.md:72-76`.~~
    - ~~State mutex, atomic writes, exclusive-create claims, and hash-chained ledger behavior (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:109`). “Ledger shape” alone at `docs/phase-ratchet/workflow-supervisor-phase-4.md:15` does not pin these mechanisms. **Minimum correction:** name them and their build step.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Hardening folded into build step 1; envelope lists verified rules (§9); mutex/atomic/claims/chain named under step 2.

~~16. **The checkpoint-ID “identical” claim is false.** The audit asserts identity (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:115`), but current code hashes NUL-joined session/trigger/evidence and prefixes `cp-` (`src/plugins/workflow-supervisor/observer.ts:90-92`); the companion hashes a compact JSON array and returns unprefixed hex (`docs/claude-port/workflow-format.md:686-690`).~~
    - **Minimum correction:** correct the audit and explicitly choose the Phase 4 formula or record a compatibility divergence.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Audit corrected; draft §5 keeps the `cp-` formula for continuity with deployed state, recorded as a deliberate divergence.

~~17. **The supervision axis is misattributed and silently dropped.** Phase 4 calls attended/unattended “turnstile’s” axis (`docs/phase-ratchet/workflow-supervisor-phase-4.md:11`); it is actually the companion’s `supervision` policy field (`docs/claude-port/workflow-format.md:186-196`), which the audit adopts (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:118`). The draft’s policy upgrade also omits `supervision` (`docs/phase-ratchet/workflow-supervisor-phase-4.md:34-38`).~~
    - **Minimum correction:** fix the attribution and either include attended/unattended semantics or record their deferral as a deliberate divergence.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Attribution fixed to the companion; deferral recorded as deliberate (attended assumed; unattended arrives with autonomous grants, out of scope).

~~18. **The contracted-marker takeaway needs a material qualification.** The audit says only registered formats flip state (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:213-217`), and the draft says echoes and prose near-misses are journaled (`docs/phase-ratchet/workflow-supervisor-phase-4.md:76`). Upstream requires both an exact marker **and a marker-contracted emitter**; echoes are `suppressed`, while malformed markers are treated as absent.~~
    - **Minimum correction:** use that exact wording rather than implying format matching alone is sufficient or every near-miss is guaranteed a journal entry.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Exact wording now in both docs: exact marker from a contracted emitter flips state; echoes suppressed, malformed treated as absent.

## Minor findings

~~19. **The glossary adoption is not honored consistently.** The audit adopts the companion glossary wholesale (`docs/phase-ratchet/workflow-supervisor-gap-audit.md:119`), but the draft introduces “playbook” as a new synonym for the companion’s “definition” (`docs/phase-ratchet/workflow-supervisor-phase-4.md:13-15`).~~
    - **Minimum correction:** use “definition,” or explicitly define the terminology mapping as a deliberate divergence.~~
  - **Resolved:** 2026-11-29 18:13
  - **Resolution:** Mapping recorded as deliberate divergence in draft §2; playbook and definition name the same file.

~~20. **One existing-state path is mistyped.** `src/plugins/workflow-supervisor/README.md:88` names `.opencode/workflow-state/oppoints/<id>/`; actual records use `checkpoints`.~~
    - **Minimum correction:** change it to `.opencode/workflow-state/checkpoints/<id>/`.~~
  - **Resolved:** 2026-11-29 18:07
  - **Resolution:** No action — the cited text does not exist. Line 88 reads `checkpoints/<id>/` and `oppoints` appears nowhere in the file (verified by search).

## Checks that passed

- **Suspend/journaled takeaway confirmed:** upstream says `TURNSTILE OFF:` stops throws and asks, journals would-be blocks as `suspended`, and survives restart—matching `docs/phase-ratchet/workflow-supervisor-gap-audit.md:229-231`. Source: [Turnstile README → Suspend and resume](https://github.com/edseabolt/turnstile#suspend-and-resume).
- **Blind-spot list confirmed:** `docs/claude-port/` contains only the three vendored files; `claude-code-port.md`, the companion requirements document, and `opencode-lessons.md` are genuinely absent, matching `docs/phase-ratchet/workflow-supervisor-gap-audit.md:14-19`. No Phase 4 mechanism was found to depend on their unchecked concrete adapter or approval-surface details.
- **No amendment misnumbering found:** A19 is correctly identified as the judgment-only `/ws-review <question>` channel. The draft’s future `.opencode/workflow-state/instances/` path is not stale—it is explicitly unbuilt.
- **Health check:** `bun test src/plugins/workflow-supervisor` passed **94/94 across 6 files**, with 383 assertions and zero failures. The raw run printed `[workflow-supervisor] reviewer session ses_reviewer archive via sdk: NOT archived` four times as diagnostic output. `git status --short` was clean before this report was written.
- **Still-open prior validation:** A19’s live typed-question field validation remains expressly outstanding (`docs/phase-ratchet/workflow-supervisor-phase-3.md:584-588`); the green unit suite does not close that item.
