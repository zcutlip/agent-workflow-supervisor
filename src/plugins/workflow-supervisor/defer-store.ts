// A9 follow-up (live defect 12) — durable defer records.
//
// The A9 defer timer lives in memory: a checkpoint held for an
// in-flight helper dies with any plugin reload, and the turn goes
// unreviewed. Each armed defer is mirrored here as a small file under
// the worktree's state root; on the first activity in a directory
// after a reload the run re-arms (or force-runs past its deadline).
// Per-session files keep concurrent defers from racing.

import { mkdir, readFile } from "node:fs/promises"
import { rm } from "node:fs/promises"
import { dirname } from "node:path"
import { ensureStateRoot, statePath, writeJsonAtomic } from "./state.ts"

export interface DeferredRun {
  sessionID: string
  directory: string
  armedAt: number
  deadlineAt: number
}

function deferPath(worktree: string, sessionID: string): string {
  return statePath(worktree, "deferred-runs", `${sessionID}.json`)
}

/** Mirror an armed defer to disk so a reload can resume it. */
export async function persistDefer(input: {
  worktree: string
  sessionID: string
  directory: string
  deadlineAt: number
  armedAt?: number
}): Promise<void> {
  await ensureStateRoot(input.worktree)
  const file = deferPath(input.worktree, input.sessionID)
  await mkdir(dirname(file), { recursive: true })
  await writeJsonAtomic(input.worktree, `deferred-runs/${input.sessionID}.json`, {
    sessionID: input.sessionID,
    directory: input.directory,
    armedAt: input.armedAt ?? Date.now(),
    deadlineAt: input.deadlineAt,
  })
}

/** Remove a defer record once its run fired or was cancelled. Unknown is a no-op. */
export async function clearDefer(input: { worktree: string; sessionID: string }): Promise<void> {
  await rm(deferPath(input.worktree, input.sessionID), { force: true })
}

/** Every outstanding defer recorded for the worktree. Malformed records are skipped. */
export async function listDefers(input: { worktree: string }): Promise<DeferredRun[]> {
  const { readdir } = await import("node:fs/promises")
  let entries: string[]
  try {
    entries = await readdir(statePath(input.worktree, "deferred-runs"))
  } catch {
    return []
  }
  const defers: DeferredRun[] = []
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue
    try {
      const record = JSON.parse(
        await readFile(statePath(input.worktree, "deferred-runs", entry), "utf8"),
      ) as Partial<DeferredRun>
      if (
        typeof record.sessionID === "string" &&
        typeof record.directory === "string" &&
        typeof record.armedAt === "number" &&
        typeof record.deadlineAt === "number"
      ) {
        defers.push(record as DeferredRun)
      }
    } catch {
      // A malformed record never hides the others.
    }
  }
  return defers
}
