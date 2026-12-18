# Authority repair increment — implementation gate

One round, by a fresh fenced `workflow-reviewer` session with the
four-question envelope, against the locked suite
`src/plugins/workflow-supervisor/authority.test.ts` (sha256
`3bd954b76fb74db9923639e4cf65ed690e032f74f54ebcbec17dff296104f2de`) and
the implementation diff `.opencode/workflow-review/authority-implementation.diff`.

## (2026-12-17) — SUPPORTS_TRANSITION

Mode: checkpoint

Verdict: SUPPORTS_TRANSITION

Summary: The four checklist questions pass: every claim in `authority-implementation-evidence.md` matches the code and the contract/decision lines it cites, every acceptance bullet is either implemented and pinned, pre-existing and pinned, or explicitly deferred to the named live-host step, the pinned behavior is proven against observable state (badge values, event payloads, ledger records on disk), and the raw captures match the claimed counts exactly. Two minor evidence-wording defects only; no blocking or major findings.

Findings:

- Severity: minor
  Requirement: Claim integrity / evidence accuracy — completion claims list landed behavior and limitations accurately (capture:375-376); "Evidence is computed, never recalled" (AGENTS.md).
  Evidence: `.opencode/workflow-review/authority-implementation-evidence.md:69-73` ("a restart re-emits a warning once and re-records nothing cross-restart for the fallback key set") vs `src/plugins/workflow-supervisor/index.ts:436-460` (`fallbackRecorded` is a per-`setup` Set; `recordContractOnlyFallback` appends `workflow-fallback` at `index.ts:455` on first call per key, and after a restart/reload the Set at `index.ts:436` is empty).
  Deviation: The sentence plainly states nothing is re-recorded after a restart; the code re-emits the warning and appends one more `workflow-fallback` ledger record on the first badge read after each restart. The restart limitation is disclosed as "not pinned as durable", but its stated behavior is the reverse of the implementation.
  Minimum correction: Reword to the actual behavior (dedup is per plugin instance: a restart re-emits once and appends one more `workflow-fallback` record, so records accumulate across restarts), or persist the dedup key if re-recording is unwanted.

- Severity: minor
  Requirement: Gated-repair acceptance criterion — fresh results recorded from actual runs, noise named from output rather than recalled (capture:373-374); same defect class was closed in RED (`docs/phase-ratchet/authority-repair-red-gate.md:49-52`).
  Evidence: `.opencode/workflow-review/authority-implementation-evidence.md:14-16,21-22` attributing `exit 0` to `.opencode/workflow-review/authority-green.txt` and `authority-full-suite-green.txt`; both raw files (`authority-green.txt:1-18`, `authority-full-suite-green.txt:1-24`) print no exit code.
  Deviation: "exit 0" is attached to raw files that do not contain it (the 0-fail summaries do support the result).
  Minimum correction: State it as the capture runner's recorded child status, as `authority-red-evidence.md:7-9` does, or drop it.

Verified against evidence (no finding):
- Fidelity: `degraded: {code,message}|null` in `supervision.ts:276,293,313` and both `rpc.ts:51-59,77` / `314-322,340` schemas (required code+message, `additionalProperties: false`, listed in each `required`); `supervisionBadge` merge of `streamDegraded` (`index.ts:109-116`), thrown-error degraded + emit + inactive badge (`index.ts:117-129`); `badgeForSession` absent-enforce `workflow_missing` (`508-514`), enforce-unresolvable via the thrown DefinitionError catch (`529-535`), broken-definition catch any mode, below-enforce unresolvable/absent fallback (`516,526`); `recordContractOnlyFallback` warning naming mode + contract-only plus `ensureStateRoot` + `appendLedgerEntry({kind:"workflow-fallback",mode,workflow,default:"contract-only"})` (`437-460`); event-stream catch records `degradedByDirectory` + emits + keeps `console.error` (`1448-1458`); `tui.tsx:454-455` renders `ws:degraded` including inactive-degraded. `supervision.test.ts` gained only the two `degraded: null` keys (unlocked per `phase-3.md:3,670`) and the RED round-2 note anticipated exactly that.
- Completeness: reverse walk of Part IV leaves no bullet both unimplemented and unstated — every hook branch, server-mode matrix, persistence boundary, and state-absence assertion is pinned in `authority.test.ts`; live-host probes (RPC/permission/TUI footer/toast/schema host validation/plugin-load) are named in `.opencode/workflow-review/authority-red-evidence.md:90-109` and `authority-implementation-evidence.md:86-90`. Candidate guards (`server-mode.ts`, `cli-guard.ts`, authority RPC guards at `index.ts:248-250,303-305`) untouched; all 23 suite files green.
- Satisfiability/observable state: assertions target `badge.degraded`, `configurationError` payloads, `ledger.jsonl` on disk, `incidents.jsonl`, byte-identical ledger/absent state root; the disclosed decisions (in-memory dedup, enforce+absent degraded, best-effort fallback ledger write, policy-less inert null, footer deferred to live host) are coherent with `challenges.md:510`, `gap-audit.md:311`, `phase-4.md:85-104` and the capture.
- Mechanics: `authority-green.txt:15-18` = 29 pass / 0 fail / 119 expect() / 29 tests; `authority-full-suite-green.txt:21-24` = 438 pass / 0 fail / 1463 expect() / 438 tests / 23 files; diff covers exactly `index.ts`, `rpc.ts`, `supervision.ts`, `supervision.test.ts`, `tui.tsx`; locked `authority.test.ts` not in the diff; noise named matches raw output (four `NOT archived` lines, `event stream failed` + `stream dead` frame).

Not assessed or missing evidence (verbatim from the reviewer):
- Read-only limits: cannot compute the sha256 of `authority.test.ts`, compare the working tree to HEAD (`.git/refs/heads/main` = `4a7db63`, whose log shows the suite committed at `ce972c48` and the RED gate recorded), run `git status --short` / `git diff --check` / fresh tests, or confirm the diff file covers every working-tree delta. Spot checks found no `degraded`/`workflow-fallback` code outside the diff hunks and the cited line contents match.
- `authority-full-suite-green.txt` is a 24-line tail capture (summary pages only); aggregate counts are verified, per-file listings are not.
- Live-host verification is not done and is not claimed: RPC/permission/TUI degraded footer and toast/schema host validation/plugin-load state remain the next acceptance step per the capture's repair sequence.
- Observation outside this diff (not a gate finding): `docs/glossary.md:77` calls the Incident list "the full set as implemented" but omits `cli_fence_denied` (`index.ts:844`, added by candidate commit `2deb07f`); pre-existing doc drift, not introduced by these five files.

## Closure of the two minors

Evidence-only edits, no code or suite file changed (working tree diff and
locked suite hash unchanged): the restart sentence now states that
dedup is per plugin instance and each restart re-emits the warning once
and appends one more `workflow-fallback` record (records accumulate
across restarts); the `exit 0` attribution now reads as the capture
runner's recorded child exit status with "the raw text prints no exit
code".

Outcome: implementation accepted against the locked suite.

## Post-gate live-host verification (2026-12-18)

Live probes on OpenCode v2.6.4 recorded in
`docs/phase-ratchet/authority-repair-live-verification.md` (degraded /
fallback toasts and footer, private vs shared/default authority routes,
CLI denial before/with an active instance plus incidents, quoted-shell
residual, persistence-boundary refusal, automatic turn-end checkpoint).
The probe found one defect in the uncommitted-later `tui.tsx` command
failure toasts (`context.ui.toast(...)` is not callable on this host);
fixed to `context.ui.toast.show(...)` for all four failure toasts,
re-verified live, full suite 438/438. Locked suite unchanged.
Limits listed separately in the live-verification record.
