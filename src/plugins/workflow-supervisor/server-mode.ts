// 2026-12-11 — authority server guard.
//
// The lockdown objective: the TUI and its server are 1:1 and share a
// password no other invocation of opencode can obtain. Measured on the
// installed host (OpenCode 2.5.1):
//
// - A private server (`--standalone` in the TUI) is spawned as
//   `serve --stdio --port 0` with a password the TUI minted and passed
//   in the environment; the server reads it and deletes
//   OPENCODE_PASSWORD / OPENCODE_SERVER_PASSWORD from its own
//   environment before plugins load, and never writes it anywhere. No
//   child process inherits it (verified: a tool shell has no such
//   variable; an unauthenticated HTTP request is refused).
// - The shared background service (`--service`) instead publishes its
//   password in `~/.local/state/opencode/service.json` (mode 0600,
//   same-user readable), and the official CLI uses it. Any process
//   running as the user can therefore drive that server — but not a
//   private one.
//
// Authority (starting an instance, granting a transition) is therefore
// allowed only in a private server. The shared service runs
// review-only: the same evaluation, records and steering, but no gate
// it could grant from a password lying on disk.
//
// Residual, stated rather than solved: a same-user process can start
// its own `serve --stdio` and reach the authority methods there; a
// plugin running inside that server cannot tell it apart from a
// TUI-spawned one. Closing that needs OS isolation, which stays
// optional and non-load-bearing. The guard closes the easy paths — the
// shared service and any default-mode server — and enforces the 1:1
// shape the design assumes.
export function isPrivateAuthorityServer(argv: readonly string[]): boolean {
  if (argv.includes("--service")) return false
  return argv.includes("--stdio")
}
