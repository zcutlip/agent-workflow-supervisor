# Authority boundary of the grant channel — measured findings

Status: discussion open. This note records measurements and their scope;
the design consequence at the end is proposed, not decided.

Configuration measured: OpenCode 2.5.1, macOS, two TUI sessions, each
started `--standalone` under nono (`--profile opencode-local`). Both
sessions' servers were the private `serve --stdio --port 0` children of
their TUIs.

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
   `id, version, url, pid, password`; its `url`/`pid` match the running
   server. The CLI reads it.

## What this establishes

- The local API has authentication, but that authentication is a boundary
  against *other users*, not against another process running as the same
  user. Any shell-capable agent can be a full API client: prompts,
  permission replies, filesystem writes, shell routes, and plugin RPCs —
  including whichever method a plugin exposes for grants.
- Configuration scope: measured only for `--standalone` sessions under
  nono. Unconfined sessions and the shared background service
  (`opencode service`) have a different topology and were not measured.

## What remains unmeasured

- Whether `opencode api` run from the filament builder's own shell
  resolves to an API server in this topology (`service.json` is per-user
  state pointing at whichever server wrote it last).
- Unconfined behaviour (the sandbox may hide state or environment that
  would otherwise be visible).
- Shared-daemon pairing and credential storage.

## Proposed consequence (not decided)

- The grant is an authority convention that prevents accidental
  advancement; it is not a security boundary without OS isolation. The
  documentation should say "user-only" only where that is meant as a
  convention, and name OS isolation as the mechanism that makes it
  mechanical.
- The deterministic rules, locks and evidence protect *output*; the
  hash-chained ledger is tamper-evident against partial edits, not
  against a writer with full filesystem access.
- The sandbox stays an optional enhancer, never load-bearing. In
  `enforce`, the stage shell fence is the practical control.
- Upstream: a same-user-readable API password means every local plugin
  RPC shares this exposure; worth reporting to the host maintainers as a
  documentation/security note.
