// Phase 4, Increment 8 — locks: hash manifests at lock time,
// re-verification against the manifest at every transition, the
// write-deny check, release, and the sanctioned reopen. Contract:
// workflow-supervisor-phase-4.md §11, adopting the companion lock
// semantics (workflow-format.md §5.5). Locked suites: locks.test.ts
// and the amended A11 locks tests (A17). Internal-only: the
// permission-hook registration and consumption of grants/overrides
// are increment 10's wiring.

import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { USER_GRANT_SOURCE } from "./grants.ts"
import {
  enterStage,
  listWorktreeFiles,
} from "./instances.ts"
import {
  appendLedgerEntry,
  ensureStateRoot,
  sha256Hex,
  statePath,
  StateError,
  utcNow,
  writeJsonAtomic,
} from "./state.ts"

function fail(code: string, message: string): never {
  throw new StateError(code, message)
}

export interface LockManifest {
  lockId: string
  roles: string[]
  at: string
  files: Record<string, string>
}

export interface ActiveLock {
  lockId: string
  reopening?: boolean
}

function slug(id: string): string {
  return id.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")
}

function lockDir(worktree: string, instanceId: string): string {
  return join("instances", instanceId, "locks")
}

function roleGlobs(policy: { paths?: Record<string, string[]>; contract?: string }, role: string): string[] {
  if (role === "contract") {
    return policy.contract !== undefined ? [policy.contract] : []
  }
  return policy.paths?.[role] ?? []
}

function matchesAny(globs: string[], path: string): boolean {
  return globs.some((glob) => new Bun.Glob(glob).match(path))
}

/** The active lock set. Missing file means no active locks — never an error. */
export async function activeLocks(input: { worktree: string; instanceId: string }): Promise<ActiveLock[]> {
  let raw: string
  try {
    raw = await readFile(statePath(input.worktree, lockDir(input.worktree, input.instanceId), "active.json"), "utf8")
  } catch (error: any) {
    if (error?.code === "ENOENT") return []
    fail("state_error", `State error: cannot read active locks: ${error?.message ?? error}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    fail("state_error", "State error: active locks do not parse as JSON")
  }
  if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as any).active)) {
    fail("state_error", "State error: active locks have the wrong shape")
  }
  return (parsed as any).active as ActiveLock[]
}

async function writeActiveLocks(worktree: string, instanceId: string, active: ActiveLock[]): Promise<void> {
  await writeJsonAtomic(worktree, join(lockDir(worktree, instanceId), "active.json"), { active })
}

async function manifestOf(worktree: string, instanceId: string, lockId: string): Promise<LockManifest> {
  let raw: string
  try {
    raw = await readFile(statePath(worktree, lockDir(worktree, instanceId), `${lockId}.json`), "utf8")
  } catch (error: any) {
    if (error?.code === "ENOENT") {
      fail("state_error", `State error: active lock '${lockId}' has no manifest on disk`)
    }
    fail("state_error", `State error: cannot read lock manifest '${lockId}': ${error?.message ?? error}`)
  }
  const manifest: unknown = JSON.parse(raw)
  if (typeof manifest !== "object" || manifest === null || typeof (manifest as any).files !== "object") {
    fail("state_error", `State error: lock manifest '${lockId}' has the wrong shape`)
  }
  return manifest as LockManifest
}

/** Hash manifest at lock time: every role-matching file with its content hash. */
export async function takeLock(input: {
  worktree: string
  instanceId: string
  roles: string[]
  policy: { paths?: Record<string, string[]>; contract?: string }
  at: string
}): Promise<{ lockId: string; files: string[] }> {
  await ensureStateRoot(input.worktree)
  const lockId = slug(`${input.at} ${input.roles.join(" ")}`)
  // The reopening guard sits before any write: a rejected re-take
  // must leave state untouched, not throw after overwriting.
  const active = await activeLocks(input)
  const existing = active.find((entry) => entry.lockId === lockId)
  if (existing?.reopening === true) {
    throw new Error(`Cannot take lock '${lockId}': a sanctioned reopen is open — completeReopen is the sole closer`)
  }
  const files = await readRoleFiles(input.worktree, input.roles, input.policy)
  await writeJsonAtomic(input.worktree, join(lockDir(input.worktree, input.instanceId), `${lockId}.json`), {
    lockId,
    roles: input.roles,
    at: input.at,
    files,
  })
  const rest = active.filter((entry) => entry.lockId !== lockId)
  await writeActiveLocks(input.worktree, input.instanceId, [...rest, { lockId }])
  await appendLedgerEntry(input.worktree, { kind: "lock-taken", instanceId: input.instanceId, lockId, roles: input.roles })
  return { lockId, files: Object.keys(files).sort() }
}

/** Remove a lock from the active set. Unknown lockIds throw (fail closed on typos). */
export async function releaseLock(input: { worktree: string; instanceId: string; lockId: string }): Promise<void> {
  const active = await activeLocks(input)
  const entry = active.find((candidate) => candidate.lockId === input.lockId)
  if (entry === undefined) {
    fail("state_error", `State error: cannot release unknown lock '${input.lockId}'`)
  }
  if (entry?.reopening === true) {
    throw new Error(`Cannot release lock '${input.lockId}': a sanctioned reopen is open — completeReopen is the sole closer`)
  }
  await writeActiveLocks(
    input.worktree,
    input.instanceId,
    active.filter((entry) => entry.lockId !== input.lockId),
  )
  await appendLedgerEntry(input.worktree, { kind: "lock-released", instanceId: input.instanceId, lockId: input.lockId })
}

export interface LockCheckResult {
  lockId: string
  ok: boolean
  violations: string[]
  skipped?: boolean
}

/**
 * Re-verify active locks against their manifests: a changed hash, a
 * missing file, or a new file matching a locked role is a violation
 * naming the file. Reopening locks are skipped with the skip recorded,
 * never silently passed.
 */
export async function evaluateLocks(input: {
  worktree: string
  instanceId: string
  policy: { paths?: Record<string, string[]>; contract?: string }
}): Promise<{ pass: boolean; results: LockCheckResult[] }> {
  const active = await activeLocks(input)
  const results: LockCheckResult[] = []
  for (const entry of active) {
    const manifest = await manifestOf(input.worktree, input.instanceId, entry.lockId)
    if (entry.reopening === true) {
      results.push({ lockId: entry.lockId, ok: true, violations: [], skipped: true })
      continue
    }
    const violations: string[] = []
    const current = new Map<string, string>()
    for (const path of listWorktreeFiles(input.worktree)) {
      let bytes: Buffer
      try {
        bytes = await readFile(join(input.worktree, path))
      } catch (error: any) {
        // Deleted between enumeration and read (or otherwise
        // unreadable): leave it out of the current map so the
        // manifest loop below reports it as missing.
        if (error?.code === "ENOENT" || error?.code === "EACCES") continue
        throw error
      }
      current.set(path, `sha256:${sha256Hex(bytes)}`)
    }
    for (const [path, hash] of Object.entries(manifest.files)) {
      const now = current.get(path)
      if (now === undefined) violations.push(`${path}: locked file missing`)
      else if (now !== hash) violations.push(`${path}: locked file changed`)
    }
    for (const path of current.keys()) {
      if (manifest.files[path] !== undefined) continue
      if (manifest.roles.some((role) => matchesAny(roleGlobs(input.policy, role), path))) {
        violations.push(`${path}: new file matches locked role(s) [${manifest.roles.join(", ")}]`)
      }
    }
    results.push({ lockId: entry.lockId, ok: violations.length === 0, violations })
  }
  return { pass: results.every((result) => result.ok), results }
}

/**
 * The permission hook's check as a pure function (hook registration is
 * increment 10's wiring): deny writes to any file matching a locked
 * role — including files absent from the manifest, since a new file
 * matching the role is a violation at check time and a denial at
 * write time.
 */
export function isLocked(input: {
  policy: { paths?: Record<string, string[]>; contract?: string }
  locks: Array<{ lockId: string; roles: string[] }>
  path: string
}): { denied: boolean; lockId?: string } {
  for (const lock of input.locks) {
    for (const role of lock.roles) {
      const globs = role === "contract"
        ? input.policy.contract !== undefined ? [input.policy.contract] : []
        : (input.policy.paths?.[role] ?? [])
      if (matchesAny(globs, input.path)) return { denied: true, lockId: lock.lockId }
    }
  }
  return { denied: false }
}

export interface ReopenRequest {
  lockId: string
  paths: string[]
  stage: string
  cycle: number
}

/**
 * Sanctioned reopen, opening half: user authorization,.RED-entry reset
 * via the instance primitive, reopening mark, scoped write permission
 * set returned for the hook, ledger record. The reset runs before the
 * mark so a failed reset never leaves a mark without a fresh snapshot.
 */
export async function requestReopen(input: {
  worktree: string
  instanceId: string
  lockId: string
  source: string
  definition: Record<string, any>
}): Promise<ReopenRequest> {
  if (input.source !== USER_GRANT_SOURCE) {
    throw new Error(`Reopen of '${input.lockId}' denied: '${input.source}' is not the user-only grant path`)
  }
  const active = await activeLocks(input)
  const entry = active.find((candidate) => candidate.lockId === input.lockId)
  if (entry === undefined) {
    throw new Error(`Reopen of '${input.lockId}' denied: lock is not active (unknown or released)`)
  }
  if (entry.reopening === true) {
    throw new Error(`Reopen of '${input.lockId}' denied: a sanctioned reopen is already open — completeReopen is the sole closer`)
  }
  const manifest = await manifestOf(input.worktree, input.instanceId, input.lockId)
  const updated = await enterStage({
    worktree: input.worktree,
    instanceId: input.instanceId,
    stage: input.definition.initial,
    definition: input.definition,
  })
  await writeActiveLocks(
    input.worktree,
    input.instanceId,
    active.map((candidate) => (candidate.lockId === input.lockId ? { lockId: candidate.lockId, reopening: true } : candidate)),
  )
  await appendLedgerEntry(input.worktree, {
    kind: "reopen-requested",
    instanceId: input.instanceId,
    lockId: input.lockId,
    source: input.source,
  })
  const paths = Object.keys(manifest.files).sort()
  return { lockId: input.lockId, paths, stage: updated.stage as string, cycle: updated.cycle as number }
}

export interface RedEvidence {
  instanceId: string
  from: string
  to: string
  outcome: string
}

async function readRoleFiles(
  worktree: string,
  roles: string[],
  policy: { paths?: Record<string, string[]>; contract?: string },
): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const path of listWorktreeFiles(worktree).sort()) {
    const matches = roles.some((role) => matchesAny(roleGlobs(policy, role), path))
    if (!matches) continue
    const bytes = await readFile(join(worktree, path))
    files[path] = `sha256:${sha256Hex(bytes)}`
  }
  return files
}

/**
 * Sanctioned reopen, closing half: requires the granted RED
 * evaluation for the same instance on the lock's own edge, then
 * replaces the manifest with current bytes and clears the mark.
 * Anything else is rejected naming the gap — no silent amendments,
 * no side doors.
 */
export async function completeReopen(input: {
  worktree: string
  instanceId: string
  lockId: string
  policy: { paths?: Record<string, string[]>; contract?: string }
  redEvaluation: RedEvidence
}): Promise<{ lockId: string; files: string[] }> {
  const active = await activeLocks(input)
  const entry = active.find((candidate) => candidate.lockId === input.lockId)
  if (entry === undefined || entry.reopening !== true) {
    throw new Error(`Reopen of '${input.lockId}' denied: lock is not marked reopening`)
  }
  const manifest = await manifestOf(input.worktree, input.instanceId, input.lockId)
  if (input.redEvaluation.instanceId !== input.instanceId) {
    throw new Error(`Reopen of '${input.lockId}' denied: RED evidence is for instance '${input.redEvaluation.instanceId}'`)
  }
  if (`${input.redEvaluation.from} -> ${input.redEvaluation.to}` !== manifest.at) {
    throw new Error(
      `Reopen of '${input.lockId}' denied: RED evidence covers '${input.redEvaluation.from} -> ${input.redEvaluation.to}', lock was taken at '${manifest.at}'`,
    )
  }
  if (input.redEvaluation.outcome !== "granted") {
    throw new Error(`Reopen of '${input.lockId}' denied: RED evidence outcome is '${input.redEvaluation.outcome}', need 'granted'`)
  }
  const files = await readRoleFiles(input.worktree, manifest.roles, input.policy)
  await writeJsonAtomic(input.worktree, join(lockDir(input.worktree, input.instanceId), `${input.lockId}.json`), {
    lockId: input.lockId,
    roles: manifest.roles,
    at: manifest.at,
    files,
  })
  await writeActiveLocks(
    input.worktree,
    input.instanceId,
    active.map((candidate) => (candidate.lockId === input.lockId ? { lockId: candidate.lockId } : candidate)),
  )
  await appendLedgerEntry(input.worktree, { kind: "reopen-completed", instanceId: input.instanceId, lockId: input.lockId })
  return { lockId: input.lockId, files: Object.keys(files).sort() }
}
