// Phase 4, Increment 3 — instances: lifecycle, stage-entry snapshots,
// current tracking, strict reads, diff-since-entry. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §5, adopting the
// companion instance lifecycle (§9.1, §9.3). Locked suite:
// instances.test.ts (A9). Internal-only: no user-command gate here —
// restart after end works and the ended instance persists; who may
// start one is increment 10's wiring.

import { createHash, randomBytes } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  appendIncident,
  appendLedgerEntry,
  ensureStateRoot,
  sha256Hex,
  statePath,
  StateError,
  utcNow,
  writeJsonAtomic,
  writeTextAtomic,
} from "./state.ts"
import { recordPins, type ResolvedDefinition } from "./definition.ts"
import { markCycleStart } from "./writes.ts"

const CURRENT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[0-9a-f]{4}\n?$/

function fail(code: string, message: string): never {
  throw new StateError(code, message)
}

function runGit(worktree: string, ...args: string[]): { stdout: string; exitCode: number } {
  const proc = Bun.spawnSync(["git", ...args], { cwd: worktree })
  return { stdout: proc.stdout.toString().trim(), exitCode: proc.exitCode }
}

export function newInstanceId(at: Date = new Date()): string {
  const stamp = at.toISOString().replace(/\.\d+Z$/, "Z")
  const compact = stamp.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/, "$1T$2-$3-$4Z")
  return `${compact}-${randomBytes(2).toString("hex")}`
}

export async function readCurrent(worktree: string): Promise<string> {
  let raw: string
  try {
    raw = await readFile(statePath(worktree, "current"), "utf8")
  } catch (error: any) {
    if (error?.code === "ENOENT") fail("state_error", "State error: no current instance recorded")
    fail("state_error", `State error: cannot read current instance: ${error?.message ?? error}`)
  }
  if (!CURRENT_PATTERN.test(raw)) {
    fail("state_error", `State error: current file has an invalid format: ${JSON.stringify(raw.slice(0, 40))}`)
  }
  return raw.trim()
}

const INSTANCE_FIELDS: Record<string, (value: unknown) => boolean> = {
  baseline: (value): boolean =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    ((value as any).commit === null || typeof (value as any).commit === "string") &&
    ((value as any).contractSha256 === null || typeof (value as any).contractSha256 === "string"),
  cycle: (value): boolean => typeof value === "number" && Number.isInteger(value),
  endedAt: (value): boolean => value === null || typeof value === "string",
  instanceId: (value): boolean => typeof value === "string",
  policySha256: (value): boolean => typeof value === "string",
  stage: (value): boolean => typeof value === "string",
  stageEnteredAt: (value): boolean => typeof value === "string",
  stageEntrySnapshot: (value): boolean => typeof value === "string",
  startedAt: (value): boolean => typeof value === "string",
  status: (value): boolean => value === "active" || value === "ended",
  workflow: (value): boolean =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as any).name === "string" &&
    typeof (value as any).tier === "string" &&
    typeof (value as any).path === "string" &&
    typeof (value as any).sha256 === "string",
}

export async function readInstance(input: { worktree: string; instanceId: string }): Promise<Record<string, any>> {
  let raw: string
  try {
    raw = await readFile(statePath(input.worktree, "instances", input.instanceId, "instance.json"), "utf8")
  } catch (error: any) {
    fail("state_error", `State error: cannot read instance ${input.instanceId}: ${error?.message ?? error}`)
  }
  let record: unknown
  try {
    record = JSON.parse(raw)
  } catch {
    fail("state_error", `State error: instance ${input.instanceId} does not parse as JSON`)
  }
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    fail("state_error", `State error: instance ${input.instanceId} is not a JSON object`)
  }
  const fields = record as Record<string, unknown>
  for (const name of Object.keys(INSTANCE_FIELDS)) {
    if (!(name in fields)) fail("state_error", `State error: instance record is missing field '${name}'`)
    if (!INSTANCE_FIELDS[name]!(fields[name])) {
      fail("state_error", `State error: instance record field '${name}' has the wrong type`)
    }
  }
  for (const name of Object.keys(fields)) {
    if (!(name in INSTANCE_FIELDS)) fail("state_error", `State error: instance record has unknown field '${name}'`)
  }
  return fields as Record<string, any>
}

async function gitHead(worktree: string): Promise<string | null> {
  const result = runGit(worktree, "rev-parse", "--verify", "--quiet", "HEAD")
  if (result.exitCode !== 0) return null
  return result.stdout === "" ? null : result.stdout
}

async function contractHash(worktree: string, contractPath: string | null): Promise<string | null> {
  if (contractPath === null) return null
  try {
    const bytes = await readFile(join(worktree, contractPath))
    return createHash("sha256").update(bytes).digest("hex")
  } catch (error: any) {
    if (error?.code === "ENOENT") return null
    fail("state_error", `State error: cannot read contract ${contractPath}: ${error?.message ?? error}`)
  }
}

function listWorktreeFiles(worktree: string): string[] {
  const result = runGit(worktree, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
  if (result.exitCode !== 0) {
    fail("state_error", `State error: cannot enumerate the worktree: git ls-files failed`)
  }
  return result.stdout.split("\0").filter((entry) => entry !== "")
}

export { listWorktreeFiles }

async function takeStageEntrySnapshot(worktree: string, instanceId: string): Promise<string> {
  const files: Record<string, string> = {}
  const blobs: Array<{ path: string; bytes: Uint8Array }> = []
  for (const path of listWorktreeFiles(worktree).sort()) {
    const bytes = await readFile(join(worktree, path))
    files[path] = `sha256:${sha256Hex(bytes)}`
    blobs.push({ path, bytes })
  }
  const manifest = { files }
  const ref = sha256Hex(new TextEncoder().encode(JSON.stringify(manifest)))
  // Entry content, for line-level diffs against the manifest (increment
  // 4): the manifest stays hashes-only at snapshots/<ref>; blobs ride
  // in the sibling snapshots/blobs/<ref>/ tree.
  for (const blob of blobs) {
    const target = join(statePath(worktree, "instances", instanceId, "snapshots", "blobs", ref), blob.path)
    await mkdir(join(target, ".."), { recursive: true })
    await writeFile(target, blob.bytes)
  }
  await writeJsonAtomic(worktree, join("instances", instanceId, "snapshots", ref), manifest)
  return ref
}

export { takeStageEntrySnapshot }

/**
 * Enter a stage: validate the target, take a fresh entry snapshot,
 * refresh stageEnteredAt, and advance the cycle on starts_cycle
 * stages (the initial stage always starts a cycle). Moved here from
 * transitions.ts in increment 8: it is an instance-state primitive,
 * and locks.ts needs it for the sanctioned reopen without an
 * import cycle. transitions.ts re-exports it for existing callers.
 */
export async function enterStage(input: {
  worktree: string
  instanceId: string
  stage: string
  definition: Record<string, any>
}): Promise<Record<string, any>> {
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  if (record.status !== "active") {
    throw new Error(`Cannot enter stage '${input.stage}': instance ${input.instanceId} has already ended`)
  }
  const stages = (input.definition.stages ?? {}) as Record<string, any>
  if (typeof stages[input.stage] !== "object") {
    throw new Error(`Unknown stage '${input.stage}': not defined in the workflow`)
  }
  const ref = await takeStageEntrySnapshot(input.worktree, input.instanceId)
  const startsCycle = stages[input.stage].starts_cycle === true || input.stage === input.definition.initial
  const updated = {
    ...record,
    stage: input.stage,
    stageEnteredAt: utcNow(),
    stageEntrySnapshot: ref,
    cycle: startsCycle ? (record.cycle as number) + 1 : record.cycle,
  }
  await writeJsonAtomic(input.worktree, join("instances", input.instanceId, "instance.json"), updated)
  // Every stage entry marks its cycle so the chronology rule can
  // diff against the cycle's first snapshot.
  await markCycleStart({ worktree: input.worktree, instanceId: input.instanceId, cycle: updated.cycle as number, snapshot: ref })
  return updated
}

export async function startInstance(input: {
  worktree: string
  resolved: ResolvedDefinition
  policySha256: string
  contractPath: string | null
}): Promise<{ instanceId: string }> {
  await ensureStateRoot(input.worktree)
  try {
    const currentId = await readCurrent(input.worktree)
    const current = await readInstance({ worktree: input.worktree, instanceId: currentId })
    if (current.status === "active") {
      fail("state_error", `State error: refusing to start while instance ${currentId} is active`)
    }
  } catch (error: any) {
    if (error instanceof StateError && /refusing to start while/.test(error.message)) throw error
    if (error instanceof StateError && /no current instance recorded/.test(error.message)) {
      // First start in this worktree: no current file yet.
    } else {
      throw error
    }
  }

  const pins = recordPins({ resolved: input.resolved, policySha256: input.policySha256 })
  const startedAt = utcNow()
  let instanceId = newInstanceId()
  for (;;) {
    try {
      await mkdir(statePath(input.worktree, "instances", instanceId), { recursive: false })
      break
    } catch (error: any) {
      if (error?.code !== "EEXIST") fail("state_error", `State error: cannot create instance: ${error?.message ?? error}`)
      instanceId = newInstanceId()
    }
  }

  const baseline = {
    commit: await gitHead(input.worktree),
    contractSha256: await contractHash(input.worktree, input.contractPath),
  }
  const stageEntrySnapshot = await takeStageEntrySnapshot(input.worktree, instanceId)
  // Cycle 1 begins here: mark it so the chronology rule can diff
  // the current tree against the cycle's start.
  await markCycleStart({ worktree: input.worktree, instanceId, cycle: 1, snapshot: stageEntrySnapshot })
  const record = {
    baseline,
    cycle: 1,
    endedAt: null,
    instanceId,
    policySha256: input.policySha256,
    stage: input.resolved.definition.initial,
    stageEnteredAt: startedAt,
    stageEntrySnapshot,
    startedAt,
    status: "active",
    workflow: pins.workflow,
  }
  await writeJsonAtomic(input.worktree, join("instances", instanceId, "instance.json"), record)
  await writeTextAtomic(input.worktree, "current", `${instanceId}\n`)
  await appendLedgerEntry(input.worktree, {
    baseline,
    instanceId,
    kind: "instance-started",
    policySha256: input.policySha256,
    workflow: pins.workflow,
    workflowName: input.resolved.name,
  })
  return { instanceId }
}

export async function endInstance(input: { worktree: string; instanceId: string }): Promise<void> {
  const record = await readInstance(input)
  if (record.status !== "active") {
    fail("state_error", `State error: instance ${input.instanceId} has already ended`)
  }
  await writeJsonAtomic(
    input.worktree,
    join("instances", input.instanceId, "instance.json"),
    { ...record, endedAt: utcNow(), status: "ended" },
  )
  await appendLedgerEntry(input.worktree, { instanceId: input.instanceId, kind: "instance-ended" })
}

export async function diffSinceEntry(input: {
  worktree: string
  instanceId: string
}): Promise<Array<{ path: string; status: "modified" | "added" | "deleted" }>> {
  const record = await readInstance(input)
  return diffSinceSnapshot({ worktree: input.worktree, instanceId: input.instanceId, snapshot: record.stageEntrySnapshot as string })
}

/** Changed paths since an arbitrary snapshot ref (entry snapshots, cycle-start markers). */
export async function diffSinceSnapshot(input: {
  worktree: string
  instanceId: string
  snapshot: string
}): Promise<Array<{ path: string; status: "modified" | "added" | "deleted" }>> {
  let manifest: unknown
  try {
    manifest = JSON.parse(
      await readFile(statePath(input.worktree, "instances", input.instanceId, "snapshots", input.snapshot), "utf8"),
    )
  } catch (error: any) {
    fail("state_error", `State error: cannot read stage-entry snapshot: ${error?.message ?? error}`)
  }
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    Array.isArray(manifest) ||
    typeof (manifest as any).files !== "object" ||
    (manifest as any).files === null ||
    Array.isArray((manifest as any).files)
  ) {
    fail("state_error", "State error: stage-entry snapshot has the wrong shape")
  }
  const entryFiles = (manifest as any).files as Record<string, unknown>
  const currentFiles: Record<string, string> = {}
  for (const path of listWorktreeFiles(input.worktree)) {
    const bytes = await readFile(join(input.worktree, path))
    currentFiles[path] = `sha256:${sha256Hex(bytes)}`
  }
  const diff: Array<{ path: string; status: "modified" | "added" | "deleted" }> = []
  for (const path of new Set([...Object.keys(entryFiles), ...Object.keys(currentFiles)].sort())) {
    const before = entryFiles[path]
    const after = currentFiles[path]
    if (typeof before === "string" && after === undefined) diff.push({ path, status: "deleted" })
    else if (before === undefined && after !== undefined) diff.push({ path, status: "added" })
    else if (before !== after) diff.push({ path, status: "modified" })
  }
  return diff
}

export { appendIncident }
