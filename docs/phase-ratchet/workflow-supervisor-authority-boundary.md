# Authority boundary of the grant channel — measured findings

Status: guard implemented and verified live (2026-12-11); residuals named
below. The host mechanism was read from the installed binary's embedded
sources and confirmed by direct probes.

Configuration measured: OpenCode 2.5.1, macOS, two TUI sessions, each
started `--standalone` under nono (`--profile opencode-local`). Both
sessions' servers were the private `serve --stdio --port 0` children of
their TUIs. Later probes also exercised the shared background service
(`opencode service`).

## The question

The authority design says a stage grant must come from a channel the
agent cannot reach, and on this host that channel is the `/ws-transition`
TUI command calling the supervisor's plugin RPC, recorded as a ledger
entry with `source: "user-command"`. The question: can a supervised
agent's shell forge such a grant by calling the same RPC directly?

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

## Guard implemented (server-mode.ts, 2026-12-11)

Authority RPCs are refused unless the plugin is running in a private
stdio server:

- `workflowStart` and `workflowTransition` check
  `isPrivateAuthorityServer(process.argv)`: `--stdio` present and
  `--service` absent. The shared service and default-mode servers
  (neither flag) refuse with "authority requires a private server: run
  the TUI with --standalone".
- Live proof against the service, authenticated with its own
  same-user-readable password:
  `POST /api/rpc/workflow-supervisor/workflowStart` with
  `{"input":{"sessionID":"ses_probe"}}` → HTTP 200,
  `{"reason":"authority requires a private server: run the TUI with
  --standalone"}`. Before the guard the same call proceeded past the
  authority check.
- Unit pin: `server-mode.test.ts` (stdio allowed; service refused;
  default refused; `--service` wins over `--stdio`). Suite: 409 pass,
  0 fail.

## CLI guard implemented (cli-guard.ts, 2026-12-11)

The authority guard leaves the self-spawned private server open, and
every such end-run starts with the opencode binary. The permission
hook therefore also evaluates `shell` actions in a supervised project
and denies commands that invoke the CLI:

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
- Live proof in filament (2026-12-11): the builder ran
  `opencode --standalone api get /api/info` and received the denial
  verbatim; the incident log recorded
  `{"kind":"cli_fence_denied","sessionID":"ses_e1519c90…","detail":"opencode --standalone api get /api/info"}`.
- Residuals, stated: quoting and script indirection defeat a lexical
  fence (`bash -c '…'`, a script file, `python -c`); these stay. The
  fence removes the convenient paths, not the determined ones.

## Residuals (stated, not solved)

- **Quoting and script indirection.** The CLI fence is lexical: a
  `bash -c '…'`, a written script, or an interpreter defeats it. This
  is accepted for now; the remaining invocation is deliberate,
  transcript-visible, and no longer the first thing an agent reaches
  for.
- **The state directory.** It is writable by a same-user process: a
  grant can be appended without any API at all. This is the next
  problem, and the largest one left; it closes only with an integrity
  boundary the agent cannot write — OS isolation, or an authority
  process holding a key in memory that is not reachable over the API.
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
- After: reaching authority requires deliberately obfuscating the
  binary invocation, or abandoning the API for the filesystem. Those
  are decisions, not reflexes, and they leave a trail.

Verdict: **meaningful for the model we have, marginal against a
determined adversary.** The API end-run is closed as a convenient
path; the remaining boundary problem is the state store.

## Open actions

1. State-store integrity (the next problem): an authority process with
   an in-memory signing key, or OS isolation. Undecided.
2. Upstream report: the host publishes the service password to a
   same-user-readable file, which defeats the API's own authentication
   for every local plugin. Not yet filed.
3. Unconfined verification of the measurements above.

## What remains unmeasured

- Unconfined behaviour (the sandbox may hide state or environment that
  would otherwise be visible).
- Shared-daemon pairing and credential storage beyond the file above.
- Whether a future host version changes the spawn shape or stops
  deleting the password from the server environment.
