// Phase 4, Increment 3 — state machinery: state root, hash-chained
// ledger, advisory mutex, exclusive-create claims, atomic writes.
// Contract: docs/phase-ratchet/workflow-supervisor-phase-4.md §5 and
// §15 step 3, adopting the companion §§9.4 (ledger, incidents, mutex,
// atomic writes, claims). Locked suite: instances.test.ts (A9).
//
// Divergence recorded as Amendment A8: the mutex is an exclusive-create
// PID-file lock with liveness-based reclamation, not the companion's
// OS-level flock — Bun's node:fs surface exposes no flock, and an FFI
// route would add platform-specific libc paths to an otherwise pure
// TypeScript plugin. Same advisory semantics: orders the engine's own
// processes, reclaims dead holders, bounded acquisition (10 s default,
// injectable for tests), expiry fails closed.

import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises"
import { createHash, randomBytes } from "node:crypto"
import { join } from "node:path"

export const STATE_DIR = join(".opencode", "workflow-state")

export class StateError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "StateError"
    this.code = code
  }
}

function fail(code: string, message: string): never {
  throw new StateError(code, message)
}

export function statePath(worktree: string, ...parts: string[]): string {
  return join(worktree, STATE_DIR, ...parts)
}

export function utcNow(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "Z")
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Canonical JSON value: plain objects with sorted keys, applied recursively. */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key])
    }
    return sorted
  }
  return value
}

/** Reject NaN and infinities anywhere in the value, before anything is written. */
function assertFiniteJson(value: unknown): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("invalid_value", "Ledger and state values must be finite: NaN and infinities are rejected")
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) assertFiniteJson(item)
    return
  }
  if (isPlainObject(value)) {
    for (const item of Object.values(value)) assertFiniteJson(item)
  }
}

const ENGINE_FIELDS = ["seq", "prevHash", "at"] as const

function assertCallerEntry(entry: unknown): asserts entry is Record<string, unknown> {
  if (!isPlainObject(entry)) fail("invalid_entry", "A ledger entry must be an object")
  for (const field of ENGINE_FIELDS) {
    if (field in (entry as Record<string, unknown>)) {
      fail("invalid_entry", `A ledger entry must not supply the engine field '${field}'`)
    }
  }
  if (typeof (entry as Record<string, unknown>).kind !== "string" || ((entry as Record<string, unknown>).kind as string) === "") {
    fail("invalid_entry", "A ledger entry must carry a nonempty string kind")
  }
  assertFiniteJson(entry)
}

export async function ensureStateRoot(worktree: string): Promise<void> {
  const root = statePath(worktree)
  await mkdir(root, { recursive: true })
  await mkdir(join(root, "instances"), { recursive: true })
  const gitignore = join(root, ".gitignore")
  let current: string | null = null
  try {
    current = await readFile(gitignore, "utf8")
  } catch (error: any) {
    if (error?.code !== "ENOENT") fail("state_error", `Cannot read state gitignore: ${error?.message ?? error}`)
  }
  if (current !== "*\n") {
    await writeFile(gitignore, "*\n")
  }
}

// ---------------------------------------------------------------------------
// Advisory mutex: exclusive-create lock file carrying { pid, at }.
// ---------------------------------------------------------------------------

function isPidAlive(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error: any) {
    return error?.code === "EPERM"
  }
}

export async function acquireMutex(worktree: string, timeoutMs: number): Promise<() => Promise<void>> {
  const mutexPath = statePath(worktree, ".mutex")
  const deadline = Date.now() + timeoutMs
  const mine = JSON.stringify({ at: utcNow(), pid: process.pid })
  for (;;) {
    try {
      await writeFile(mutexPath, mine, { flag: "wx" })
      return async () => {
        try {
          await rm(mutexPath, { force: true })
        } catch {
          // Release is best-effort; a stale file is reclaimed on next acquire.
        }
      }
    } catch (error: any) {
      if (error?.code !== "EEXIST") fail("state_error", `Cannot acquire state mutex: ${error?.message ?? error}`)
      // Only a file that parses to a provably dead pid is reclaimed.
      // An unparseable file means a live holder mid-write as often as
      // a dead holder's wreckage — deleting it lets two holders in
      // (the bug the concurrent-appends suite caught, which the
      // pid-scan narrowed but did not close: an empty file or a
      // truncation before the pid field still matched nothing and
      // was deleted from under a live holder). So an unparseable
      // file is never deleted: waiters sleep until the holder
      // finishes or the deadline fails closed and loud.
      let dead = false
      try {
        const raw = await readFile(mutexPath, "utf8")
        const pid = JSON.parse(raw)?.pid
        dead = typeof pid === "number" && Number.isInteger(pid) && pid > 0 && !isPidAlive(pid)
      } catch {
        dead = false
      }
      if (dead) {
        try {
          await rm(mutexPath, { force: true })
        } catch {
          // Lost a race with another reclaimer; loop back and retry.
        }
        continue
      }
      if (Date.now() >= deadline) {
        fail("state_error", `State error: could not acquire the state mutex within ${timeoutMs}ms`)
      }
      await Bun.sleep(25)
    }
  }
}

// ---------------------------------------------------------------------------
// Incidents: diagnostic append-only log, no chain, no state derived.
// ---------------------------------------------------------------------------

export async function appendIncident(
  worktree: string,
  incident: { kind: string; detail: string; ledgerSeq: number | null },
): Promise<void> {
  const line = JSON.stringify(canonicalize({ at: utcNow(), ...incident })) + "\n"
  await writeFile(statePath(worktree, "incidents.jsonl"), line, { flag: "a" })
}

// ---------------------------------------------------------------------------
// Hash-chained ledger, verified on every append.
// ---------------------------------------------------------------------------

/** Top-level keys of a JSON object line, or null when unscannable. */
function topLevelKeys(line: string): string[] | null {
  const keys: string[] = []
  let i = 0
  const n = line.length
  const skipWs = () => {
    while (i < n && (line[i] === " " || line[i] === "\t" || line[i] === "\n" || line[i] === "\r")) i++
  }
  skipWs()
  if (line[i] !== "{") return null
  i++
  let depth = 1
  let expectKey = true
  while (i < n) {
    skipWs()
    if (i >= n) break
    const ch = line[i]
    if (ch === '"') {
      let j = i + 1
      let terminated = false
      while (j < n) {
        if (line[j] === "\\") {
          j += 2
          continue
        }
        if (line[j] === '"') {
          terminated = true
          break
        }
        j++
      }
      if (!terminated) return null
      let k = j + 1
      while (k < n && (line[k] === " " || line[k] === "\t" || line[k] === "\n" || line[k] === "\r")) k++
      if (depth === 1 && expectKey && line[k] === ":") {
        let key: string
        try {
          key = JSON.parse(line.slice(i, j + 1))
        } catch {
          return null
        }
        keys.push(key)
        expectKey = false
      }
      i = j + 1
      continue
    }
    if (ch === "{" || ch === "[") {
      depth++
      i++
      continue
    }
    if (ch === "}") {
      depth--
      i++
      if (depth === 1) expectKey = true
      if (depth === 0) break
      continue
    }
    if (ch === "]") {
      depth--
      i++
      continue
    }
    if (ch === "," && depth === 1) {
      expectKey = true
      i++
      continue
    }
    i++
  }
  return keys
}

async function verifyLedger(worktree: string, lines: string[]): Promise<void> {
  const corrupt = async (lineNo: number, why: string): Promise<never> => {
    await appendIncident(worktree, {
      kind: "ledger-corrupt",
      detail: `Ledger corrupt at line ${lineNo}: ${why}`,
      ledgerSeq: null,
    })
    fail("state_error", `State error: ledger corrupt at line ${lineNo}: ${why}`)
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      await corrupt(index + 1, "line does not parse as JSON")
    }
    if (!isPlainObject(entry)) await corrupt(index + 1, "line is not a JSON object")
    if (typeof entry.seq !== "number" || !Number.isInteger(entry.seq) || entry.seq !== index + 1) {
      await corrupt(index + 1, `seq ${String(entry.seq)} does not match position ${index + 1}`)
    }
    const expectedPrev = index === 0 ? null : sha256Hex(new TextEncoder().encode(lines[index - 1] as string))
    if (entry.prevHash !== expectedPrev) await corrupt(index + 1, "prevHash does not match the previous line")
    if (typeof entry.kind !== "string" || entry.kind === "") await corrupt(index + 1, "kind is not a nonempty string")
    const keys = topLevelKeys(line)
    if (keys === null) await corrupt(index + 1, "line structure is unscannable")
    if (new Set(keys as string[]).size !== (keys as string[]).length) {
      await corrupt(index + 1, "duplicate top-level key")
    }
  }
}

export async function appendLedgerEntry(
  worktree: string,
  entry: Record<string, unknown>,
  options?: { lockTimeoutMs?: number },
): Promise<Record<string, unknown>> {
  assertCallerEntry(entry)
  const release = await acquireMutex(worktree, options?.lockTimeoutMs ?? 10_000)
  try {
    const ledgerPath = statePath(worktree, "ledger.jsonl")
    let raw = ""
    try {
      raw = await readFile(ledgerPath, "utf8")
    } catch (error: any) {
      if (error?.code !== "ENOENT") fail("state_error", `Cannot read ledger: ${error?.message ?? error}`)
    }
    // A final segment with no trailing newline is a crash-cut tail:
    // truncate to the last complete line whether or not it parses.
    if (raw !== "" && !raw.endsWith("\n")) {
      const cut = raw.lastIndexOf("\n")
      const tail = cut === -1 ? raw : raw.slice(cut + 1)
      const dropped = Buffer.byteLength(tail, "utf8")
      raw = cut === -1 ? "" : raw.slice(0, cut + 1)
      await writeFile(ledgerPath, raw)
      await appendIncident(worktree, {
        kind: "ledger-truncated",
        detail: `Ledger truncated ${dropped} bytes of crash-cut tail`,
        ledgerSeq: null,
      })
    }
    const lines = raw === "" ? [] : raw.slice(0, -1).split("\n")
    await verifyLedger(worktree, lines)
    const seq = lines.length + 1
    const prevHash = lines.length === 0 ? null : sha256Hex(new TextEncoder().encode(lines[lines.length - 1] as string))
    const full = canonicalize({ ...entry, at: utcNow(), prevHash, seq }) as Record<string, unknown>
    await writeFile(ledgerPath, raw + JSON.stringify(full) + "\n")
    return full
  } finally {
    await release()
  }
}

// ---------------------------------------------------------------------------
// Exclusive-create claims and atomic writes.
// ---------------------------------------------------------------------------

export async function claimFile(
  worktree: string,
  relativePath: string,
  content: unknown,
): Promise<{ status: "created" | "duplicate" }> {
  const path = statePath(worktree, relativePath)
  await mkdir(join(path, ".."), { recursive: true })
  try {
    await writeFile(path, JSON.stringify(canonicalize(content)) + "\n", { flag: "wx" })
    return { status: "created" }
  } catch (error: any) {
    if (error?.code === "EEXIST") return { status: "duplicate" }
    fail("state_error", `Cannot claim ${relativePath}: ${error?.message ?? error}`)
  }
}

/** Temp file in the same directory, fsync, rename — readers see old or new, never partial. */
export async function writeTextAtomic(worktree: string, relativePath: string, text: string): Promise<void> {
  const path = statePath(worktree, relativePath)
  await mkdir(join(path, ".."), { recursive: true })
  const temp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  const handle = await open(temp, "w")
  try {
    await handle.writeFile(text)
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(temp, path)
}

/** Temp file in the same directory, fsync, rename — readers see old or new, never partial. */
export async function writeJsonAtomic(worktree: string, relativePath: string, value: unknown): Promise<void> {
  assertFiniteJson(value)
  await writeTextAtomic(worktree, relativePath, JSON.stringify(canonicalize(value)) + "\n")
}
