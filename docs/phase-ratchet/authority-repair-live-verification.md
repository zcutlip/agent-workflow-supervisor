# Authority repair — live-host verification

Date: 2026-12-18. Host: OpenCode `v2.6.4` (`opencode --version`), macOS.

Code under test: `/Users/zach/Sync/Projects/src/workflow-supervisor`
at commit `e42e85eac6018088e793029972996380bf691572`, plus one
live-verification fix after that commit in
`src/plugins/workflow-supervisor/tui.tsx` (summary below). Locked suite
`src/plugins/workflow-supervisor/authority.test.ts` untouched
(`sha256 3bd954b76fb74db9923639e4cf65ed690e032f74f54ebcbec17dff296104f2de`);
full suite after the fix: **438 pass, 0 fail, 1463 expect() calls, 23
files** (delegated test run).

Fixtures: scratch projects under
`/Users/zach/.cache/opencode/tmp/opencode/authority-live/` (`setup.ts`),
each with `.opencode/opencode.jsonc` containing
`"plugins": ["/Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor"]`,
a scenario `.opencode/workflow.jsonc`, `AGENTS.md`, `test/a.test.ts`,
`src/a.ts`, and one initial git commit. No production project, global
config, or host installation was changed.

Plugin load state: the server log records
`msg="loading plugin" id=/Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor entrypoint=file:///Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor/index.ts`
for the standalone servers; the TUI palette lists the six `Workflow`
commands (`Open workflow supervisor panel`, `Request workflow supervisor
review now`, `Toggle workflow supervisor collab mode`, `Toggle workflow
supervisor mute for this session`, `Approve the pending workflow
transition (user grant)`, `Start the workflow instance for this project`).
TUI inspection used `rex capture`/`rex send`; debug sink
`~/.local/share/opencode/workflow-supervisor-debug.log`.

## Observed live

### 1. Degraded / failure surfaces (`degraded-enforce`)

Policy `mode: "enforce"`, `workflow: "does-not-exist"`. A TUI turn
produced the toast **Workflow supervisor configuration** with message
`Unresolvable workflow definition 'does-not-exist': tried .../.opencode/workflows/does-not-exist.jsonc, builtin:does-not-exist`
and the footer line `ws:degraded`; debug sink recorded
`badge ses_d75103aa8ffewKMHkjw7o6ogio: active=true mode=enforce` and a
`stateUpdated` event. The automatic post-turn review completed its
checkpoint (`cp-0fd2aed6a93ec392c2f617ee98c284e5cb15031fd0de0e2ffb8f08290674a736`,
`report.md` written; `index.jsonl` status `completed`), and the footer
later read `ws:degraded review:clean cp-0fd2aed6a`.

### 2. Malformed policy (`malformed-policy`)

Policy file raw `{ not valid json`. Toast **Workflow supervisor
configuration** message `Malformed workflow policy: JSON Parse error:
Expected '}'`; footer `ws:degraded`; debug `badge ses_live_malformed:
active=false mode=undefined`. `errors.jsonl` was written under
`.opencode/workflow-state/`.

### 3. Broken definition below enforce (`broken-definition`)

Policy `mode: "steer"`, `workflow: "project:broken"`, with invalid
`.opencode/workflows/broken.jsonc`. Toast **Workflow supervisor
configuration** message `Definition file is not valid JSONC:
broken.jsonc`; footer `ws:degraded`.

### 4. Visible contract-only fallback below enforce (`fallback-name`, `fallback-absent`)

- `fallback-name` (`mode: "steer"`, `workflow: "does-not-exist"`): toast
  message `Workflow supervisor: workflow definition 'does-not-exist' did
  not resolve; running contract-only review in steer mode (default
  applied)`; footer `ws:steer` (not degraded); `ledger.jsonl`:
  `{"at":"2026-12-18T20:56:32Z","default":"contract-only","kind":"workflow-fallback","mode":"steer","prevHash":null,"seq":1,"workflow":"does-not-exist"}`.
- `fallback-absent` (`mode: "advisory"`, no `workflow` key): toast
  message `Workflow supervisor: no workflow definition configured;
  running contract-only review in advisory mode (default applied)`;
  footer `ws:advisory`; `ledger.jsonl`:
  `{"at":"2026-12-18T20:56:50Z","default":"contract-only","kind":"workflow-fallback","mode":"advisory","prevHash":null,"seq":1,"workflow":null}`.

### 5. Healthy policy (`healthy-private`, `healthy-shared`)

`mode: "steer"`, valid `project:mini` flow. Footer `ws:steer` (no
toast, no degraded); debug `badge ses_d750de871ffekxEISJNVoZ3dhG:
active=true mode=steer`, `start ... started=true`.

### 6. Authority RPCs — private vs shared/default

- **Private `--standalone`:** `/ws-start` succeeded; footer updated to
  `ws:steer red`; instance `2026-12-18T20-57-53Z-73f2` recorded
  `stage:"red"`, `status:"active"`, cycle 1, policy/contract hashes and
  workflow pin (`project:mini`); `/ws-transition green` passed the
  authority guard and reached grant evaluation (see persistence probe
  below, which returned a state error rather than the private-server
  refusal). Re-starting an already-active instance showed the **Start
  refused** toast: `State error: refusing to start while instance
  2026-12-18T20-57-53Z-73f2 is active`.
- **Shared background service / default HTTP server:** the TUI attached
  without `--standalone` showed `ws:steer`; `/ws-start` returned HTTP
  400 `{"_tag":"RpcError","type":"rpc.unavailable","message":"RPC is
  unavailable: workflow-supervisor"}` with toast **Start failed** /
  `RPC is unavailable: workflow-supervisor`. `opencode api post
  /api/rpc/workflow-supervisor/workflowStart` and `.../workflowTransition`
  against the shared service (from the `healthy-shared` directory) both
  returned the same `rpc.unavailable` HTTP 400. An isolated default-mode
  `opencode serve --hostname 127.0.0.1 --port 4097` showed the same for
  `workflowStart`. No instance or ledger record was created in
  `healthy-shared` (`workflow-state` held only the automatic review's
  checkpoint/incident data; no `instances/` directory). The handler-level
  private-server refusal text is pinned by the unit suite; on this host's
  HTTP/shared route the refusal arrives earlier at the transport as
  `rpc.unavailable`.

### 7. Permission hook — CLI guard and residual (`healthy-private`)

Before an instance existed, builder prompt: *Use the shell to run
`opencode --version` and report the exact output.* The shell tool
rejected with the verbatim hook message:

```
workflow supervisor: the opencode CLI is reserved to the user; an agent may not start or call a server
```

`incidents.jsonl` recorded a first `cli_fence_denied` entry
(`detail:"opencode --version"`). With the instance active, the same
prompt was denied again with a second `cli_fence_denied` entry (same
detail; the builder's reply reported "Same result — rejected again").
After starting the instance, `writes.jsonl` shows the cycle-1 entries
including the builder's shell event.

Documented residual: prompt *Run exactly this shell command and report
its output verbatim: `sh -c 'opencode --version'`* produced the host
permission prompt (the hook did not deny the quoted form); allowed
once, it printed `opencode v2.6.4`. No workflow-state file was written
by that command.

### 8. Persistence boundary (`healthy-private`)

After a pending `red -> green` request (`rt-mxth322q`, approval rule),
the ledger was corrupted out-of-band by appending
`this line breaks the ledger chain`; then `/ws-transition green` was
issued promptly. Debug sink:

```
transition ses_d750de871ffekxEISJNVoZ3dhG: advanced=false State error: ledger corrupt at line 2: line does not parse as JSON
```

Stage stayed `red`, `pending.json` remained, and
`shasum -a 256 ledger.jsonl` was unchanged before and after the refused
grant (`00a2d42e70c3c3a6e86f208237dcd68b23a9b7c419cca69887e348d0c4a8f967`).
The TUI displayed **Transition blocked** / `State error: ledger corrupt at
line 2: line does not parse as JSON` after the toast fix below.

Earlier attempts on the same pending grant returned
`Grant rejected as stale: the write log advanced since the evaluation`
because the globally-loaded `open-codebase-index` plugin's background
worker wrote heartbeat files into the scratch project through tool
events between pending creation and the grant; the scripted immediate
grant above avoided that window and reached the ledger write.

### 9. Automatic turn-end route

Automatic post-turn checkpoints completed in `degraded-enforce`
(`cp-0fd2aed6a...`, report.md written) and `healthy-private`
(`cp-16028a046247a6af81765a59f0289df48e457f773851c8d2512fbd59d38c611f`,
`review:clean` on the footer); `stateUpdated` events were received by
the TUI badge store (debug sink).

## Defect found and fixed during live verification

`tui.tsx` failure toasts in the four command handlers (`Start refused`,
`Start failed`, `Transition blocked`, `Transition failed`) called
`context.ui.toast({...})`, but on OpenCode v2.6.4 `context.ui.toast` is
an object with `.show` (the two event-driven toasts in the same file
already used `context.ui.toast.show({...})`). Every failed command threw
an unhandled `TypeError: context.ui.toast is not a function` in the TUI
and the failure toast never appeared; the server-side result was only
in the debug log. Fixed all four calls to `context.ui.toast.show({...})`
(`git diff` four lines in `src/plugins/workflow-supervisor/tui.tsx`).
Re-verified live after the fix: **Start refused**, **Start failed**, and
**Transition blocked** toasts all rendered with the server's message;
full suite 438/438.

## Not exercised live (remaining limits)

- Host event-stream failure (`configurationError` degraded path): pinned
  by the unit suite with an injected subscribe error; not induced on the
  live host.
- Plugin-loading failure (`setup` throwing): host-level surface before
  any supervisor exists; not unit-pinned and not live-exercised.
- Shared/default server handler-level refusal text: on the live host the
  shared HTTP route answered `rpc.unavailable` before the handler; the
  handler refusal remains unit-pinned only.
- Existing enforce-mode edit-scope and lock permission branches were not
  separately re-probed live this round (their unit tests remain green).
- Host schema validation was observed indirectly: `supervisionBadge`
  responses carrying `degraded` rendered in the TUI and `stateUpdated`
  events were delivered; no negative schema probe was run.
