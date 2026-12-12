// 2026-12-11 — CLI guard.
//
// The authority guard refuses grants outside a private server, but a
// same-user shell can spawn its own private pair with
// `opencode --standalone api …` and call authority there. The widest
// remaining lever is to deny the supervised agent the opencode CLI
// itself: a builder never needs it, every bypass through the API starts
// with the binary, and the denial carries a message that states the
// boundary — which matters more for the confused-but-determined agent
// than for a malicious one.
//
// Deliberately lexical: this is a fence, not a sandbox. Quoting and
// script indirection can defeat it (documented residual); the goal is
// to remove the convenient paths and make the remaining ones contrived.
const PREFIX_WORDS = new Set(["sudo", "env", "command", "exec", "nohup", "time"])

// Split on shell sequencing, pipelines, subshell openers and
// backticks; quoted strings are not split, so `bash -c '…'` stays a
// residual rather than a false positive.
const SEGMENT_SPLIT = /;|&&|\|\||\||\n|\r|`|\$\(|\)|\{|\}/

export function invokesOpenCodeCli(command: string): boolean {
  for (const raw of command.split(SEGMENT_SPLIT)) {
    const words = raw.trim().split(/\s+/).filter(Boolean)
    let index = 0
    // Skip leading VAR=value assignments and wrapper commands.
    while (index < words.length) {
      const word = words[index]
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) || PREFIX_WORDS.has(word)) {
        index += 1
        continue
      }
      break
    }
    if (index >= words.length) continue
    const head = words[index].replace(/^['"]|['"]$/g, "")
    const base = head.split("/").pop() ?? head
    if (base === "opencode") return true
    // `bunx opencode …` / `npx opencode …`
    if ((base === "bunx" || base === "npx") && words[index + 1] === "opencode") return true
  }
  return false
}
