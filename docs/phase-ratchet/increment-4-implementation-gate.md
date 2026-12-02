# Increment 4 — Transitions and deterministic rules: implementation gate

One round, by a fresh fenced workflow-reviewer session with the
four-question envelope.

## (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

By question, as verified:

- **Fidelity** — `transitions.ts` traces to §§6–7: scope-then-locks,
  then all deterministic rules, review/approval held as deferred, and
  outcome denied-on-any-fail → deferred → granted. All four rule
  semantics match the contract and companion. The three disclosed
  build corrections match the code: blobs in the sibling
  `snapshots/blobs/<ref>/` tree with the manifest still written
  byte-identically at `snapshots/<ref>`; evidence writes
  instance-relative, matching `writeJsonAtomic`'s prefixing; the
  `since:stage` filter by strict `ct > entryEpoch` with `--` dropped
  from `git show`.
- **Completeness** — every non-deferred bullet genuinely delivered:
  validation with named reasons and no writes; the full rule loop
  with all failures recorded; all parameters; per-rule evidence keyed
  by rule ID. Scope role mapping (policy globs + contract binding,
  unassigned default-deny) consistent with §5.3. The committed check
  leaves no hole for the pinned behavior: staged-but-uncommitted
  changes are caught by the status first column, and ignored files
  matching a role fail as untracked. Deferrals match the plan and the
  RED gate.
- **Satisfiability and mechanics** — the writer produces exactly what
  the reader asserts; no placeholder returns, empty evidence, or
  permissive validation. Imports confined to node builtins,
  `./instances.ts`, and `./state.ts`; `instances.ts` adds only the two
  exports and the blob store with no locked behavior changed; no
  locked suite modified.

Not assessed or missing evidence (verbatim from the reviewer):

- Locked suite hash `79e1c69a…c40c4716` and "no locked file modified"
  cannot be independently recomputed with read-only tools; accepted
  as supplied (status: `instances.ts` modified, `transitions.ts`
  new, nothing else).
- The fresh GREEN run was not witnessed; 205/205, 888 assertions, 10
  files, and the 31-test A11 decomposition are taken from
  `.opencode/workflow-review/increment-4-green.txt` and corroborated
  statically where possible (test count = 174 baseline + 31 A11).
- Deferred behavior (review/approval/run/written_before, locks,
  `unknown`, runtime wiring) is out of this checkpoint's scope per
  the disclosed plan; not verified here.

Outcome: Increment 4's implementation gate closes. The increment is
complete per the plan's ritual: RED suite locked (A11) → implementation
→ independent review of the implementation.
