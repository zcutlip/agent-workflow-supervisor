# Authority repair increment — RED gate

Two rounds, each by a fresh fenced `workflow-reviewer` session with the
four-question envelope (fidelity, completeness, satisfiability, mechanics).
The suite is `src/plugins/workflow-supervisor/authority.test.ts`.

## Round 1 (2026-12-17) — CONCERNS

Mode: checkpoint

Verdict: CONCERNS

Summary: The RED suite is satisfiable and its mechanics check out (22 tests / 15 pass / 7 fail, decomposition 6+1, no implementation smuggled, no test that can never pass), but three major deviations block a clean RED gate: a false "verified live" claim for a degraded footer that does not exist in `tui.tsx`/`rpc.ts`, several Part IV verification items left untested with no stated deferral (active-instance shell denial, workflow-resolution-failure and other hook branches, real-host probes), and a no-config floor pinned as silent that contradicts the recorded visible-fallback stance. All are correctable in the suite/evidence before lock.

Mechanics verified from the raw captures:
- `authority-red.txt:107-110`: 15 pass / 7 fail / 64 expect() / 22 tests. Grep counts: 6 × `Received: undefined` (4 `toBeTruthy`, 2 `toBeNull`), 1 × `Expected length: 1` / `Received length: 0`, 7 `(fail)` lines — matches the evidence file. `authority-red.xml:2`: tests=22, assertions=64, failures=7; nested assertions 18+28+10+8=64.
- `authority-full-suite.txt:113-116`: 424 pass / 7 fail / 1408 expect() / 431 tests / 23 files; only the 7 degraded failures appear. 409+15=424 and 409+22=431 are consistent with the capture's 409/22 baseline; 22 existing test files + `authority.test.ts` = 23.
- No accidental green among the 15 guards: the deny tests (denial message, lock, enforce scope) pin that the hook is registered and runs, so the allow tests (`authority.test.ts:342-382,447-459`) are not vacuous; every refusal test asserts both refusal and absence of state; `authority.test.ts:303-314` proves the positive server-guard branch and instance start through production wiring. The persistence guard (`authority.test.ts:547-577`) is green for the right reason today (state root is gitignored so `treeFingerprint` is unchanged; `appendLedgerEntry` fails at `state.ts:270`), though its reason assertion is weak (finding 4).
- Satisfiability: all 7 failing tests can be turned green by a correct implementation. `policyJson()` passes `parseWorkflowPolicy` (`policy.ts:194-253`); `miniFlow` validates (`definition.ts:397-581`) and its project path `.opencode/workflows/mini.jsonc` matches `definition.ts:747`; the fake ctx covers everything `setup(ctx)` uses (`rpc.register` → `{events:{emit}}`, `tool.transform`, `permission.hook("evaluate")`, `session.hook/get/context/synthetic/update`, `vcs`, `event.subscribe` generator); `badge.degraded` truthy/null, the dedup count, and the "stream dead" message are all achievable from the existing error messages (`definition.ts:779`, `policy.ts:189`).
- No test found that can never pass. No implementation smuggled: no `degraded` handling exists in `index.ts`, `supervision.ts`, `tui.tsx` or `rpc.ts`; mocks are limited to `@opencode/plugin` and `@opencode/plugin/rpc` (`authority.test.ts:59-60`); preconditions use existing modules (`instances.ts`, `locks.ts`, `policy.ts`) only as fixtures.

Findings:

- Severity: major
  Requirement: Claim integrity / fidelity — suite header claims must be supported by evidence; capture Part IV "Non-negotiable behavior to verify" (`authority-repair-capture.md:315-317`) requires an *explicit* degraded state on the user-facing surface; acceptance criterion requires current code/plugin state recorded as evidence (`capture.md:370-372`).
  Evidence: `authority.test.ts:31-33` — "The footer renders `ws:degraded` in place of `ws:<mode>` when degraded is non-null (host-glue rendering, verified live — not pinned here)." `tui.tsx:453-454` renders `` `ws:${badge.mode}` `` unconditionally with no `degraded` branch and no `degraded` reference anywhere in `tui.tsx`; `rpc.ts:13-70` and `rpc.ts:267-324` declare the `supervisionBadge`/`stateUpdated` outputs with `additionalProperties: false` and no `degraded` property; `authority-red-evidence.md:43-46` states no implementation was written for the failing surfaces.
  Deviation: The header asserts a live verification of a degraded footer rendering that does not exist and cannot have been verified; the plain reading is false. It also leaves the user-facing degraded surface (footer rendering plus the `degraded` output-schema fields, which the real host will validate even though the fake `rpc.register` ignores the schema) outside the suite's scope with a claim that it is already verified, so an implementation could satisfy the locked suite and still show `ws:enforce` on a broken project — the exact "silently inactive enforce-mode workflow presented as supervised" outcome the capture forbids.
  Minimum correction: Remove the "verified live" assertion; state in the header that the degraded footer rendering and the RPC/schema `degraded` fields are unbuilt and unverified, and either pin them or name them in a stated later live-host verification step.

- Severity: major
  Requirement: Completeness — capture Part IV "Code and live-host verification work" (`capture.md:340-343` "before an instance exists and with one active"; `capture.md:330-332` "resolution-failure behavior"; `capture.md:342-343` residual "without writing to workflow state"), Part III (`capture.md:209-212` "test and document each"), `authority-boundary.md:145-149` ("each needs its own test"), and Gated-repair acceptance criterion (`capture.md:370-372` real-host probes).
  Evidence: Only the pre-instance shell case is pinned (`authority.test.ts:318-340`); no shell event with an active instance exists (the active-instance tests send `edit`, `authority.test.ts:401-459`). Only policy-resolution failure is pinned (`authority.test.ts:363-370`); the workflow-resolution-failure branch (`index.ts:729-732`, playbook null → hook returns, CLI fence inactive) is not tested, although the header (`authority.test.ts:12`) claims "the resolution-failure branch". The hook's no-active-instance write branch (`index.ts:753-754`), catch-all (`index.ts:781-784`), and the residual's "no workflow state written" assertion (`authority.test.ts:372-382`) have no test. The real-host probe criterion has no test and no deferral in `authority.test.ts` or `authority-red-evidence.md`.
  Deviation: Several explicit capture verification items are neither pinned nor named as deferred; the suite header's Part IV map overstates coverage of the hook branches, and the acceptance evidence never names the real-host probe step the acceptance criteria say is part of the repair.
  Minimum correction: Add the missing hook pins (shell with an active instance; workflow-resolution-failure / no-instance / catch-all silence; residual leaves no state root) and record the real-host probe step (RPC, permission, TUI/automatic routes, code/config/plugin-load state) explicitly as a later acceptance step in the gate evidence.

- Severity: major
  Requirement: Fidelity — the suite's degraded-state decision must be consistent with the settled decision docs; capture Part II compass (`capture.md:143-144`) "explicit degradation over silent missing checks".
  Evidence: `authority.test.ts:39-40` — "an absent pointer, or an unresolvable name below enforce, is contract-only and not degraded"; `authority.test.ts:513-520` pin `badge.degraded` to `null` and `configEvents(host)` length 0 for the below-enforce unresolvable name. `docs/phase-ratchet/workflow-supervisor-challenges.md:510` (outward position): "below enforcement, an absent or unresolvable name runs contract-only review ... and the fallback is visible — a user-facing warning plus a ledger record naming the effective mode and that the default applied"; `workflow-supervisor-gap-audit.md:311` lists "the visible-warning contract-only fallback" as a settled position.
  Deviation: The suite pins the below-enforce fallback as silent on the only existing user-facing warning channel (`configurationError`, the TUI toast at `tui.tsx:189-196`) and states the floor as "not degraded" without recording a reversal of, or a test for, the documented visible warning and ledger record. As written, an implementation that follows the settled stance by emitting the warning would fail test 5; an implementation that satisfies test 5 contradicts the recorded stance.
  Minimum correction: Either pin the documented visible fallback (user-facing warning plus ledger record naming the effective mode) in the floor decision and tests, or record an explicit amendment in the challenges/gate docs with the reason the floor is deliberately silent; the header should not read as a silent floor.

- Severity: minor
  Requirement: Test integrity — `capture.md:344-346` "Probe missing or failed required persistence at the authority boundary; prove the grant does not land."
  Evidence: `authority.test.ts:567-570` asserts only `granted.advanced === false` and `typeof granted.reason === "string"` with `length > 0`; the other refusal paths in `workflowTransition` also return a non-empty reason with `advanced: false` (`index.ts:230,242,244,256,277`). The actual corrupt-ledger error is `state.ts:270` ("State error: ledger corrupt at line N: ...").
  Deviation: The test proves the grant did not land (stage, pending file, ledger bytes) but cannot prove the *record-write* boundary was the blocker; it would stay green if the grant were refused earlier for an unrelated reason. It is green for the right reason today, but the assertion is too weak to pin the persistence boundary it names.
  Minimum correction: Assert the reason names the ledger corruption (e.g. `/ledger corrupt/i`), which the current implementation already returns.

- Severity: minor
  Requirement: Acceptance criterion `capture.md:373-374` "Fresh full-suite and `git diff --check` results are recorded from actual runs. Any noise is named from output rather than recalled." ("Evidence is computed, never recalled.")
  Evidence: `authority-red-evidence.md:3-5` says all counts were read from the raw captures and line 11 records "exit 1" — neither raw file prints an exit code. The evidence file names the `[workflow-supervisor] event stream failed` line but not the four `[workflow-supervisor] reviewer session ses_reviewer archive via sdk: NOT archived` lines present in `authority-full-suite.txt:2-5`. No `git diff --check` result is recorded anywhere in the supplied evidence.
  Deviation: One field (`exit 1`) is not sourced from the raw output, one noise block visible in the raw output is unnamed, and a required fresh check result (`git diff --check`) is missing from the evidence.
  Minimum correction: Record the `git diff --check` result (noting it is vacuous for an untracked file or how it was run against it), name the NOT archived lines from the raw output, and drop or source the exit-code claim.

Not assessed or missing evidence (round 1):
- Read-only limits: `git status --short` ("untracked file only, no tracked file modified"), the contents of commit `21c4459`, locked-suite hashes, fresh re-runs, and the claimed exit status cannot be verified from the supplied evidence; the provenance statements in `authority-red-evidence.md:37-49` are assertions I could not check.
- Pre-existing non-negotiables (automatic grant after clean rules, required test command in gate code, enforce tool-write denial, reviewer verdict is not a grant) are pinned by existing locked suites (`wiring.test.ts`, `grants.test.ts`, etc.); I did not re-audit them in this checkpoint.
- The plugin-loading failure surface is explicitly named as a host-level limit not pinned (`authority.test.ts:41-42`); accepted as a stated deferral, though the capture lists it among the degraded triggers (`capture.md:315-317`) — worth carrying in the later live-host step.
- `badge.active === true` alongside `degraded` (`authority.test.ts:469`) passes today and is consistent with the policy-active badge semantics in `supervision.ts:308-313`; noted, not a finding.

## Round 2 (2026-12-17, after corrections) — SUPPORTS_TRANSITION

Mode: checkpoint

Verdict: SUPPORTS_TRANSITION

Summary: All four checklist questions pass. The header's claims now match the files (footer does not render `degraded`; `configurationError` is the event `tui.tsx:189-196` toasts; the RPC schemas use `additionalProperties: false` and lack `degraded`), the degraded-vs-fallback split matches the settled docs (`challenges.md:510`, `phase-4.md:19`, `gap-audit.md:126/311`, capture:296-324), the reverse walk of Part IV leaves nothing untested-and-unnamed, and all 9 failing tests are achievable from the existing schemas/messages (fixtures resolve via `.opencode/workflows/<name>.jsonc` at `definition.ts:658/747`, `tdd` is a built-in, `/Malformed workflow policy/i` and `/ledger corrupt/i` come from existing `PolicyError`/`StateError` text, ledger shape matches `appendLedgerEntry` at `state.ts:328`). Raw captures match the claimed counts (29/20/9/85; 23/438/429/9/1429) with the 6×`Received: undefined` + 3×length decomposition summing to 9, and no accidental green among the 20 guards (the resolution-failure test genuinely hits `invalid_jsonc` via `project:broken`; no `degraded` symbol exists in any source file). One minor evidence-bookkeeping defect; no blocking or major findings.

Findings:

- Severity: minor
  Requirement: Gated-repair acceptance criterion — "Fresh full-suite and `git diff --check` results are recorded from actual runs. Any noise is named from output rather than recalled." (capture:373-374)
  Evidence: `.opencode/workflow-review/authority-red.xml:2-3,4,11,22,35,45` (`tests="22" assertions="64" failures="7"`; suites at lines 258/317/462/546; test "absent workflow name below enforce is the contract-only floor, not degraded" at line 513) vs `.opencode/workflow-review/authority-red.txt:135-138` (`Ran 29 tests` / `20 pass` / `9 fail` / `85 expect() calls`) and `authority.test.ts:285-694`; `.opencode/workflow-review/authority-full-suite.txt:115` (`[workflow-supervisor] event stream failed`) unnamed in `authority-red-evidence.md:47-50`.
  Deviation: The JUnit file in the gate evidence directory is from the first revision (22 tests, 7 failures, names and line numbers that no longer exist), contradicting the current suite and the evidence counts; the evidence file neither cites nor marks it stale. The full-suite noise list names only the four `NOT archived` lines, though the same capture contains the event-stream line already named for `authority-red.txt` (evidence:41-44). The evidence also says "the raw captures and git status output are supplied here" (line 79) while only the git status *result* is stated, not the output.
  Minimum correction: Regenerate `authority-red.xml` from the current suite run (or delete it) and state in `authority-red-evidence.md` which raw artifacts the counts rest on; add the full-suite event-stream line to the noise list and drop or satisfy the "git status output supplied here" wording.

Not assessed or missing evidence (round 2):
- Read-only limits: cannot verify `git status --short` ("untracked suite only"), commit `21c4459`, the capture runner's recorded exit status 1, `git diff --check` / `--no-index --check` results, or any hash. These rest on `authority-red-evidence.md`; the tree is consistent with them (no `degraded` in `rpc.ts`, `supervision.ts`, `tui.tsx`; the 9 failures at the cited line numbers match the current file).
- Note for the implementation phase (not a finding): `supervision.test.ts:169-189` and `:205-221` (unlocked, per `phase-3.md:3,670`) pin the exact badge key set with `toEqual`; adding `degraded` to the badge output will require updating that suite.
- First-gate findings 1–5 each verified resolved against the files: footer claim removed and named as a live-host step (header:44-50, evidence:92-94) with schema pinned (`authority.test.ts:659-667`); hook pins added at lines 368, 423, 440, 450, 459, 473 with the real-host probe named (evidence:89-91); floor pins the visible fallback (warning + `workflow-fallback` ledger record, lines 615-657) consistent with `challenges.md:510`; persistence asserts `/ledger corrupt/i` (line 716); `git diff --check`/noise/exit-code sourcing recorded (evidence:5-15,41-50).
- Reverse-walk items not in this suite are pinned by unchanged full-suite files (automatic clean advance `informed.test.ts:115`; run-rule evidence `run.test.ts`/`transitions.test.ts:402`; grant freshness `wiring.test.ts`/`grants.test.ts`) or named as later live-host steps (evidence:81-100), except the plugin-loading surface, which is explicitly named there.

## Closure of the round-2 minor

Evidence-only fix, no suite file changed (suite hash unchanged): `authority-red.xml` regenerated from the current run (`tests="29" assertions="85" failures="9"`); `authority-red-evidence.md` now states which raw artifacts the counts rest on, names the full-suite event-stream line under noise, and states the `git status --short` output instead of claiming it is supplied.

Outcome: suite locked (repair lock record). Implementation follows.
