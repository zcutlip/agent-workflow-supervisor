# Authority boundary of the grant channel — measured findings

Status: measurements (2026-12-11) and two **candidate operational
guards**, not gate-accepted — the authority repair increment is their
acceptance path. Residuals and limits are named below. The host
mechanism was read from the installed binary's embedded sources and
confirmed by direct probes.

Configuration measured: OpenCode 2.5.1, macOS, two TUI sessions, each
started `--standalone` under nono (`--profile opencode-local`). Both
sessions' servers were the private `serve --stdio --port 0` children of
their TUIs. Later probes also exercised the shared background service
(`opencode service`).

## The question

The authority model separates requesting from granting: a transition is
granted either by the user interactively or automatically by gate code
when the declared rules are clean, and the requesting builder must never
grant its own request. On this host the interactive path is the
`/ws-transition` TUI command calling the supervisor's plugin RPC,
recorded as a ledger entry with `source: "user-command"`. The question:
can a supervised agent's shell forge such a grant by calling the same
RPC directly?

## Measurements

1. **Unauthenticated HTTP is refused.**
   `curl http://127.0.0.1:<port>/api/info` → `UnauthorizedError:
   Authentication required`. Same for `/api/pair` and for the plugin RPC
   route. Checked against both running servers, from a shell that is a
   descendant of one of them. The transport worked (an HTTP-level error
   came back), so this is the auth layer, not a sandboxed socket.

2. **The official CLI authenticates without the caller supplying
   anything.**
   `opencode api GET /api/info` → `{"version":"2.5.1","pid":…,…}`.
   `opencode api POST /api/rpc/workflow-supervisor/supervisionBadge -d
   '{"sessionID":"ses_x"}'` → reached the plugin RPC (`rpc.invalid_input`).
   Against an explicit `--server <url>` without the password, the CLI
   fails: "requires a password; set OPENCODE_PASSWORD".

3. **The credential is a same-user-readable file.**
   `~/.local/state/opencode/service.json` has keys
   `id, version, url, pid, password` (mode 0600); its `url`/`pid` match
   the running server. The CLI reads it, and `opencode api` will start
   the shared service if none is running (observed: `opencode service
   status` was `stopped`, then `opencode api get /api/info` returned a
   fresh service pid).

## Host mechanism (read from the installed binary, confirmed by probe)

The host already implements the ideal for a **private** server:

- The TUI mints a 32-byte random password, spawns
  `serve --stdio --port 0` with `OPENCODE_PASSWORD` in the child's
  environment, and keeps the password in its own memory for its client.
- The server reads that variable, then deletes `OPENCODE_PASSWORD` and
  `OPENCODE_SERVER_PASSWORD` from its own environment before plugins
  load. No child process inherits it (confirmed: a tool shell has no
  such variable), and in stdio mode the server writes no registration
  file — the password never reaches disk.
- Only the **shared service** (`--service`) publishes its password, to
  `~/.local/state/opencode/service.json`, because clients must be able
  to reach a server they did not spawn.

So the TUI↔server 1:1 model with a shared secret already exists; the
exposure is the service path, reachable by any same-user process. The
official CLI can also mint its own private pair on demand —
`opencode --standalone api …` spawned a private server (observed: pid
93386) and authenticated to it without the caller supplying anything —
which is why the shell fence below exists.

## Candidate guard: server-mode.ts (2026-12-11)

Authority RPCs are refused unless the plugin is running in a private
stdio server argument shape:

- `workflowStart` and `workflowTransition` check
  `isPrivateAuthorityServer(process.argv)`: `--stdio` present and
  `--service` absent. The shared service and default-mode servers
  (neither flag) refuse with "authority requires a private server: run
  the TUI with --standalone".
- Live probe against the service, authenticated with its own
  same-user-readable password:
  `POST /api/rpc/workflow-supervisor/workflowStart` with
  `{"input":{"sessionID":"ses_probe"}}` → HTTP 200,
  `{"reason":"authority requires a private server: run the TUI with
  --standalone"}`. The probe demonstrates that the service argument
  shape reaches the refusal before any authority work proceeds. It does
  **not** show who may call a private server: the check identifies an
  argument shape, not a TUI, and does not authenticate the caller.
- Unit pin: `server-mode.test.ts` (stdio allowed; service refused;
  default refused; `--service` wins over `--stdio`). Suite: 409 pass,
  0 fail.

## Candidate guard: cli-guard.ts (2026-12-11)

The server guard leaves a self-spawned private server open as an
ordinary path, and the convenient way to spawn one is the opencode
binary. The permission hook therefore also evaluates `shell` actions in
a supervised project and denies commands that invoke the CLI:

- `invokesOpenCodeCli` is lexical: it splits on sequencing and
  pipelines, skips `VAR=value` and wrapper words (`sudo`, `env`,
  `command`, `exec`, `nohup`, `time`), and matches the head's
  basename (`opencode`, `./opencode`, an absolute path) or
  `npx`/`bunx opencode`. Ordinary uses of the word (`grep opencode`,
  `git log --grep opencode`, `cat opencode.log`, `ls .opencode`) are
  untouched, pinned by `cli-guard.test.ts`.
- The denial runs before the instance check: the fence applies in any
  enabled project that resolves a workflow definition, even before an
  instance exists — otherwise an agent could mint the first instance
  through a self-spawned server.
- Denial carries the boundary in the message: "the opencode CLI is
  reserved to the user; an agent may not start or call a server".
  Incidents record `cli_fence_denied` with the command.
- Live probe in filament (2026-12-11): the builder ran
  `opencode --standalone api get /api/info` and received the denial
  verbatim; the incident log recorded
  `{"kind":"cli_fence_denied","sessionID":"ses_e1519c90…","detail":"opencode --standalone api get /api/info"}`.
  The probe shows the direct CLI form is denied; incident persistence
  is best effort (below), and same-user-writable incident records are
  not a tamper-resistant audit trail.
- Residuals, stated: quoting and script indirection defeat a lexical
  fence (`bash -c '…'`, a script file, `python -c`); see below.

## Residuals and limits (stated, not solved)

- **Same-user-writable inputs.** Loaded plugin code, project and user
  policy, workflow definitions, static permission rules, the ledger and
  the rest of the state directory are all writable by a same-user
  process — a grant can be appended without any API at all. This is a
  broader integrity limitation than one ledger file: a hash-chained
  ledger detects partial changes relative to retained trusted hashes,
  not integrity against a writer who can replace the chain, the trusted
  inputs and the verification code. It closes only with an integrity
  boundary the agent cannot write — OS isolation, or an authority
  process holding a key in memory that is not reachable over the API.
- **Quoting and script indirection.** The CLI fence is lexical: a
  `bash -c '…'`, a written script, or an interpreter defeats it. This
  is operational exposure, not only a far-away threat: an eager agent
  can follow a documented bypass. How far the repair narrows it is an
  acceptance decision, not a claim of complete shell parsing.
- **The permission hook fails open on error.** Its catch-all returns
  without a supervisor denial. Policy absence and no active instance
  also behave differently from an active enforce-mode instance. These
  are usability choices, not fail-closed security; each needs its own
  test and document.
- **CLI-denial incidents are best effort.** The incident append has an
  empty rejection handler: a denial does not guarantee an incident
  exists. An unrecorded denied command is a visibility failure, not
  proof of surveillance. A failed required gate record must block its
  transition.
- **Password theft** from process memory (or the TUI's environment)
  is unmeasured.
- The sandbox stays an optional enhancer, never load-bearing.

## Why this shape, and how much problem is left

The threat model is not "malicious agent"; it is one that is
over-motivated, creative, or confused and now doggedly off course. The
distance between those is a spectrum, so "not in our threat model" is
not an answer. The fences were chosen to narrow the spectrum from the
cheap end:

- Before: authority was one CLI command away (the service password is
  a same-user-readable file), or one flag away (`opencode --standalone
  api …`). Both are now refused, both verified live.
- After: reaching the grantable paths requires deliberately obfuscating
  the binary invocation, or abandoning the API for the filesystem. Those
  are decisions, not reflexes, and they leave a host transcript — though
  same-user-writable incident records are not a tamper-resistant audit
  trail.

The guards add friction against two ordinary bypass routes; they do not
establish a general user-only or non-self-granting boundary. **Preserved
guarantee:** operational workflow enforcement — ordinary supported
actions cannot bypass the declared workflow, and missing evidence or
supervisor failure prevents advancement. **Guarantee not promised:**
resistance to deliberate arbitrary-code evasion — a same-user process can
rewrite loaded code, policy, definitions, static permission rules or
state. **Exposure:** the builder executing code outside supported tools
(tests, scripts, interpreters), or any same-user process with filesystem
access. **Remaining defects:** any ordinary supported path (an RPC, a
tool write, a normal shell command, a documented CLI form) that bypasses
the workflow.

## Open actions

1. Integrity boundary for same-user-writable inputs (loaded code, policy,
   definitions, static permission rules, state): an authority process
   with an in-memory signing key, or OS isolation. Undecided.
2. Upstream report: the host publishes the service password to a
   same-user-readable file, which defeats the API's own authentication
   for every local plugin. Not yet filed.
3. Unconfined verification of the measurements above.

## What remains unmeasured

- Host seams: the unit run does not prove RPC registration,
  permission-hook delivery, TUI path use, or deployment of exactly one
  plugin copy; these need direct verification during the repair.
- Unconfined behaviour (the sandbox may hide state or environment that
  would otherwise be visible).
- Shared-daemon pairing and credential storage beyond the file above.
- Whether a future host version changes the spawn shape or stops
  deleting the password from the server environment.
