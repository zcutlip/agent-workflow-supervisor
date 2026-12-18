# Workflow supervisor — packaging increment 1: Doctor

Status: implemented and gated 2026-12-18. RED suite locked (15
tests, 1 guard / 14 RED; sha256
`ca9e992867ae226c43b94f81de6a2d84e7ebc6a698c8a5de231b2006a6ae7c54`;
RED gate `docs/phase-ratchet/packaging-doctor-red-gate.md`:
SUPPORTS_TRANSITION, no findings; implementation gate
`docs/phase-ratchet/packaging-doctor-implementation-gate.md`:
SUPPORTS_TRANSITION, one minor evidence-wording finding resolved; GREEN
15/15 doctor, 453/453 full suite; live host pass/fail invocation
verified).
Parent plan: `docs/packaging-plan.md` ("Doctor first"). This document is
the governing contract for the doctor deliverable.

## Purpose

A user who installs the supervisor should be able to ask the host whether
the installation is complete and functioning, and get a visible answer
instead of an empty review later. The doctor is a read-only server-side
command: it checks the three install surfaces the packaging plan names and
reports pass/fail.

## Surface

- Command name `workflow-doctor`, no arguments, registered by the server
  plugin through `ctx.command.transform` (`editor.add`) during setup.
  Registration is additive and feature-detected (`ctx.command?.transform`):
  the real OpenCode host provides it; contexts without the command API
  (including the fakes in locked suites) keep their current behavior.
- The command resolves the invoking session's project directory with
  `ctx.session.get({ sessionID })` (`session.location?.directory`), falling
  back to `ctx.location.directory` if the lookup fails (same convention as
  the plugin's other session-scoped handlers).
- Output is one synthetic message appended to the invoking session
  (`ctx.session.synthetic({ sessionID, text, metadata: { workflowDoctor: true } })`);
  no model turn, no prompt, no tool call.
- On any failed check, the command also emits one existing
  `configurationError` RPC event (`{ code: "doctor_failed", message,
  fingerprint }`) so the failure surfaces through the existing toast
  channel. A passing doctor emits no event.
- The doctor works without a `workflow.jsonc` policy (it checks install,
  not project supervision) and never writes, creates, deletes, or modifies
  any file or directory. It uses read-only filesystem inspection only.

## Report format

Plain text, deterministic order: `reviewer-agent`, `plugin-registration`,
`state-dir`.

```
Workflow supervisor doctor: PASS

[pass] reviewer-agent: workflow-reviewer is available
[pass] plugin-registration: 1 active registration (local.workflow-supervisor)
[pass] state-dir: readable (.opencode/workflow-state)

All 3 checks passed.
```

On failure use `Workflow supervisor doctor: FAIL`, `[fail]` for the
failed check lines, and:

```
2/3 checks passed; failed: plugin-registration.
```

The `configurationError` event message on failure names the failed check
ids, e.g. `Workflow supervisor doctor found failed checks:
plugin-registration`; its `fingerprint` is `doctor:plugin-registration`
(comma-joined failed ids in report order). A single synthetic message and
a single event are produced per invocation regardless of how many checks
fail.

## Checks

1. `reviewer-agent` — the host can resolve the `workflow-reviewer` agent.
   Read `ctx.agent.list()` (host shape verified 2026-12-18:
   `{ location, data: [{ id, ... }] }`); pass when an entry with
   `id === "workflow-reviewer"` exists:
   `[pass] reviewer-agent: workflow-reviewer is available`.
   Missing: `[fail] reviewer-agent: workflow-reviewer is not registered —
   install src/agents/workflow-reviewer.md in the host agents directory`.
   A rejected list call fails with the error message.
2. `plugin-registration` — exactly one active registration of this plugin
   exists. Read `ctx.plugin.list()` (host shape verified 2026-12-18:
   `{ location, data: [{ id, source, features, state }] }`); count entries
   with `id === "local.workflow-supervisor"` (the plugin id registered by
   `index.ts`). Pass iff the count is one:
   `[pass] plugin-registration: 1 active registration
   (local.workflow-supervisor)`. Zero: `[fail] plugin-registration: no
   local.workflow-supervisor registration is loaded`. More than one:
   `[fail] plugin-registration: expected 1 registration, found N
   (source1, source2, ...)` naming each source path/target. A rejected
   list call fails with the error message.
3. `state-dir` — `<project>/.opencode/workflow-state` is readable (path
   via `state.ts` `STATE_DIR`). Read-only checks:
   - exists and is a directory, reachable/readable → `[pass] state-dir:
     readable (.opencode/workflow-state)`;
   - absent (ENOENT) → `[pass] state-dir: not created yet
     (.opencode/workflow-state)` — a fresh install has no state until
     first use; absence is not a defect;
   - exists but is not a directory → `[fail] state-dir: exists but is not
     a directory (.opencode/workflow-state)`;
   - stat/access error (e.g. EACCES) → `[fail] state-dir: <code/message>
     (.opencode/workflow-state)`.

## Acceptance (RED suite `src/plugins/workflow-supervisor/doctor.test.ts`)

1. Production setup registers `workflow-doctor` (name, description, and
   callable execute) through the host command editor; setup stays
   compatible with a context that has no command API.
2. All-pass project (no policy needed): report text matches the format,
   one synthetic message with `metadata.workflowDoctor === true`, no
   configurationError event, no state directory or files created.
3. Missing reviewer agent: fail line + install hint, `FAIL` summary with
   failed id, one `configurationError` event with code `doctor_failed`,
   message and fingerprint.
4. Plugin duplicates: exactly one matching id passes while unrelated
   entries (builtins, other plugins) are ignored; two matching entries
   fail naming count and both sources; zero matching entries fail with
   the no-registration message.
5. State directory: readable directory passes; absent passes with the
   "not created yet" detail; a regular file at the state path fails as
   not-a-directory; an unreadable directory fails with the access error.
6. Combined failure: all three failing surfaces produce one report with
   three `[fail]` lines, correct `0/3 checks passed; failed:
   reviewer-agent, plugin-registration, state-dir.` summary, one event
   naming all failed ids, and one synthetic message.
7. The invoking session's directory is used (not `ctx.location.directory`)
   when they differ; session lookup failure falls back to the context
   directory.
8. Rejected `agent.list` and `plugin.list` calls fail their check with the
   error message rather than throwing out of the command.
9. No filesystem mutation: recursive listing/content snapshot before and
   after an invocation is identical (passing and failing projects alike).

## Non-goals (this increment)

- Installer/symlink automation, package naming/flattening, and any
  package.json/publish work (increment 2 or later).
- Any host agent-registration feature request, any config or permission
  edits, and any change to an existing command or RPC method.
- Repairing a missing policy or deleting existing workflow state.

## Verified host facts (2026-12-18, OpenCode v2.6.4)

- `ctx.command.transform` exists and is used by `project-config` as
  `editor.add({ name, description, execute })`; `execute` receives
  `{ sessionID, ... }`.
- `ctx.agent.list()` returns `{ location, data }`; `workflow-reviewer` is
  present in `data` after initialization; `ctx.agent.get({ agentID })`
  returns `{ location, data }`.
- `ctx.plugin.list()` returns `{ location, data }`; local plugin entries
  carry `id`, `source: { type: "local", path }`, `features`, and `state`.
- `ctx.session.synthetic` appends without a model turn (used by
  `project-config`); failing configuration toasts are driven by the
  existing `configurationError` RPC event.
