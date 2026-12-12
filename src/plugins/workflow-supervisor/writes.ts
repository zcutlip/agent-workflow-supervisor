// Phase 4, Increment 9 — the durable write log. Hash-chained
// per-instance event log (instances/<id>/writes.jsonl), following
// the ledger's chain mechanics: same line encoding, same engine
// fields, verification on read and on append, crash-cut tail
// truncation with an incident. Incidents are events-corrupt /
// events-truncated with ledgerSeq null, per the companion (§9.5).
// Two deliberate divergences, both stated: the verifier skips the
// ledger's duplicate-top-level-key scan (any tamper breaks the
// prevHash chain regardless, which is what fails closed); incident
// appends on the read path do not take the state mutex (O_APPEND
// line writes; the mutex serializes appends, not diagnostics).
// Locked suites: writes.test.ts (A21).
// Internal-only; hook registration feeding this log is wiring (10).

import { mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { isAbsolute, join, relative, resolve } from "node:path"
import {
  acquireMutex,
  appendIncident,
  canonicalize,
  ensureStateRoot,
  sha256Hex,
  statePath,
  StateError,
  utcNow,
} from "./state.ts"

function fail(code: string, message: string): never {
  throw new StateError(code, message)
}

/** Host tools that count as observed file writes. Unknown tools throw — recording one would be false evidence. */
const WRITE_TOOLS = ["edit", "write"]

function writesPath(worktree: string, instanceId: string): string {
  return statePath(worktree, "instances", instanceId, "writes.jsonl")
}

async function corrupt(worktree: string, lineNo: number, why: string): Promise<never> {
  await appendIncident(worktree, {
    kind: "events-corrupt",
    detail: `Write log corrupt at line ${lineNo}: ${why}`,
    ledgerSeq: null,
  })
  fail("state_error", `State error: write log corrupt at line ${lineNo}: ${why}`)
}

async function verifyWriteLog(worktree: string, lines: string[]): Promise<void> {
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      await corrupt(worktree, index + 1, "line does not parse as JSON")
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      await corrupt(worktree, index + 1, "line is not a JSON object")
    }
    const record = entry as Record<string, unknown>
    if (typeof record.seq !== "number" || !Number.isInteger(record.seq) || record.seq !== index + 1) {
      await corrupt(worktree, index + 1, `seq ${String(record.seq)} does not match position ${index + 1}`)
    }
    const expectedPrev = index === 0 ? null : sha256Hex(new TextEncoder().encode(lines[index - 1] as string))
    if (record.prevHash !== expectedPrev) {
      await corrupt(worktree, index + 1, "prevHash does not match the previous line")
    }
    if (typeof record.kind !== "string" || record.kind === "") {
      await corrupt(worktree, index + 1, "kind is not a nonempty string")
    }
  }
}

async function readRawLines(worktree: string, instanceId: string): Promise<string[]> {
  let raw = ""
  try {
    raw = await readFile(writesPath(worktree, instanceId), "utf8")
  } catch (error: any) {
    if (error?.code === "ENOENT") return []
    fail("state_error", `State error: cannot read write log: ${error?.message ?? error}`)
  }
  // A final segment with no trailing newline is a crash-cut tail:
  // skip it in memory and record the truncation. The file itself
  // is truncated on the next mutex-held append.
  if (raw !== "" && !raw.endsWith("\n")) {
    const cut = raw.lastIndexOf("\n")
    const tail = cut === -1 ? raw : raw.slice(cut + 1)
    raw = cut === -1 ? "" : raw.slice(0, cut + 1)
    await appendIncident(worktree, {
      kind: "events-truncated",
      detail: `Write log truncated ${Buffer.byteLength(tail, "utf8")} bytes of crash-cut tail`,
      ledgerSeq: null,
    })
  }
  return raw === "" ? [] : raw.slice(0, -1).split("\n")
}

async function appendLogEntry(
  worktree: string,
  instanceId: string,
  entry: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if ("at" in entry || "seq" in entry || "prevHash" in entry) {
    fail("state_error", "State error: a log entry must not supply the engine fields 'at', 'seq', or 'prevHash'")
  }
  await ensureStateRoot(worktree)
  await mkdir(statePath(worktree, "instances", instanceId), { recursive: true })
  // Same mutual exclusion as the ledger: concurrent appends
  // serialize on the state mutex, so seqs stay dense and no write
  // is lost. The 20-concurrent-appends test pins this directly.
  const release = await acquireMutex(worktree, 10_000)
  try {
    const lines = await readRawLines(worktree, instanceId)
    await verifyWriteLog(worktree, lines)
    const seq = lines.length + 1
    const prevHash = lines.length === 0 ? null : sha256Hex(new TextEncoder().encode(lines[lines.length - 1] as string))
    const full = canonicalize({ ...entry, at: utcNow(), kind: entry.kind, prevHash, seq }) as Record<string, unknown>
    const logPath = writesPath(worktree, instanceId)
    let existing = ""
    try {
      existing = await readFile(logPath, "utf8")
      if (existing !== "" && !existing.endsWith("\n")) {
        const cut = existing.lastIndexOf("\n")
        existing = cut === -1 ? "" : existing.slice(0, cut + 1)
      }
    } catch (error: any) {
      if (error?.code !== "ENOENT") fail("state_error", `State error: cannot read write log: ${error?.message ?? error}`)
    }
    await writeFile(logPath, existing + JSON.stringify(full) + "\n")
    return full
  } finally {
    await release()
  }
}

/**
 * 2026-12-11 (fence live probe) — the host's permission events deliver
 * `resources[0]` either absolute or relative to the session's worktree
 * (verified live: an edit arrived as `test/core/rng.test.ts`). The
 * fence needs an absolute path for resolveLogPath's containment walk;
 * this normalizes both forms. Containment and symlink resolution stay
 * in resolveLogPath, never here.
 */
export function permissionResourcePath(worktree: string, resource: string): string | undefined {
  if (resource.trim() === "") return undefined
  return isAbsolute(resource) ? resource : resolve(worktree, resource)
}

/**
 * Resolve a reported path to the worktree-relative file whose content
 * changed, following symlinks. Returns null when the path is not an
 * absolute path inside the worktree: not a change to the project.
 *
 * The file itself may not exist yet (a Write of a new file, or a
 * fixture): fall back to the nearest existing ancestor, resolved,
 * with the remainder appended lexically. Containment is always
 * verified on the final path, so the fallback cannot smuggle an
 * escape past the check.
 */
export async function resolveLogPath(worktree: string, reported: string): Promise<string | null> {
  if (!reported.startsWith("/")) return null
  let realWorktree: string
  try {
    realWorktree = await realpath(worktree)
  } catch {
    return null
  }
  let current = reported
  const segments: string[] = []
  for (let depth = 0; depth < 32; depth++) {
    try {
      const real = await realpath(current)
      const rel = relative(realWorktree, join(real, ...segments))
      if (rel === "" || rel.startsWith("..")) return null
      return rel.split("/").join("/")
    } catch {
      const slash = current.lastIndexOf("/")
      if (slash <= 0) return null
      segments.unshift(current.slice(slash + 1))
      current = current.slice(0, slash)
    }
  }
  return null
}

/** Record one observed tool write. Outside-worktree paths record nothing. */
export async function recordWrite(input: {
  worktree: string
  instanceId: string
  cycle: number
  sessionId: string
  agentId: string | null
  tool: string
  path: string
}): Promise<{ recorded: boolean; seq?: number }> {
  if (!WRITE_TOOLS.includes(input.tool)) {
    fail("state_error", `State error: unknown write tool '${input.tool}' — refusing to record as a write event`)
  }
  const path = await resolveLogPath(input.worktree, input.path)
  if (path === null) return { recorded: false }
  const entry = await appendLogEntry(input.worktree, input.instanceId, {
    agentId: input.agentId,
    cycle: input.cycle,
    kind: "write",
    path,
    sessionId: input.sessionId,
    tool: input.tool,
  })
  return { recorded: true, seq: entry.seq as number }
}

/** Record one shell classification on the same chain. Commands are capped with the cut marked. */
export async function recordShell(input: {
  worktree: string
  instanceId: string
  cycle: number
  sessionId: string
  command: string
  mayWrite: boolean
  paths: string[]
}): Promise<{ seq: number }> {
  const MAX_COMMAND = 4096
  const truncated = input.command.length > MAX_COMMAND
  const entry = await appendLogEntry(input.worktree, input.instanceId, {
    command: truncated ? input.command.slice(0, MAX_COMMAND) : input.command,
    cycle: input.cycle,
    kind: "shell",
    mayWrite: input.mayWrite,
    paths: input.paths,
    sessionId: input.sessionId,
    truncated,
  })
  return { seq: entry.seq as number }
}

/** Mark a cycle start with its entry snapshot ref. Entered by instance start and stage entries. */
export async function markCycleStart(input: {
  worktree: string
  instanceId: string
  cycle: number
  snapshot: string
}): Promise<{ seq: number }> {
  const entry = await appendLogEntry(input.worktree, input.instanceId, {
    cycle: input.cycle,
    kind: "cycle",
    snapshot: input.snapshot,
  })
  return { seq: entry.seq as number }
}

/**
 * Read the verified log, optionally windowed to one instance and
 * cycle. Missing log reads as an empty window, never an error.
 */
export async function readWriteEvents(input: {
  worktree: string
  instanceId: string
  cycle?: number
}): Promise<Array<Record<string, unknown>>> {
  const lines = await readRawLines(input.worktree, input.instanceId)
  await verifyWriteLog(input.worktree, lines)
  const events = lines.map((line) => JSON.parse(line) as Record<string, unknown>)
  return input.cycle === undefined
    ? events
    : events.filter((event) => event.cycle === input.cycle)
}

/**
 * The entry snapshot ref marking the start of a cycle: the first
 * cycle marker with that number. Null when the cycle never started
 * (no writes yet, or a pre-marker instance).
 */
export async function cycleStartSnapshot(input: {
  worktree: string
  instanceId: string
  cycle: number
}): Promise<string | null> {
  const events = await readWriteEvents(input)
  const marker = events.find((event) => event.kind === "cycle" && event.cycle === input.cycle)
  return typeof marker?.snapshot === "string" ? (marker.snapshot as string) : null
}
