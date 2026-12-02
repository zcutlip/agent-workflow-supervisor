// Phase 4, Increment 8 — Locks. RED suite written against
// docs/phase-ratchet/workflow-supervisor-phase-4-plan.md (Increment 8)
// and workflow-supervisor-phase-4.md §11, adopting the companion lock
// semantics (workflow-format.md §5.5: manifest at lock time, hook
// denies role-matching writes, every transition re-verifies hash,
// missing, and new files) and the sanctioned reopen (user
// authorization, scoped temp permission, RED-entry reset, RED evidence,
// replacement manifest).
//
// Deliberate decisions, stated for the gate:
// - Active-lock state lives beside the manifests
//   (instances/<id>/locks/active.json), not in the instance record:
//   the 11-field record is locked (A9/A10) and the companion's
//   activeLocks field was never adopted. Manifests are content files
//   ({lockId, roles, at, files}); active.json is the mutable set
//   with reopening marks.
// - Enumeration for take and check is listWorktreeFiles both times
//   (tracked + non-ignored untracked). Ignored files are invisible
//   to both — consistent with the engine's git-based worldview,
//   and pinned as the boundary rather than hidden.
// - The permission hook's check is a pure function over
//   (policy, active locks, path); hook registration is wiring (10).
//   Role-matched writes deny, including files absent from the
//   manifest (a new file matching a locked role is a violation at
//   check time and a denial at write time — same rule, both ends).
// - Reopen splits along existing seams: requestReopen authorizes,
//   resets to RED entry via instances.ts enterStage (no import cycle:
//   enterStage moved there from transitions.ts, which re-exports it
//   for existing callers), marks, scopes, and records; completeReopen
//   validates a granted red->green evaluation for the same instance
//   and edge, then replaces the manifest and clears the mark. A
//   reopening lock is SKIPPED by checks with the skip recorded,
//   never silently passed.
// - A missing manifest for an active lock throws (broken engine
//   state, fail-closed and loud) rather than recording a rule
//   violation (which would blame the builder for engine state).
// - releaseLock exists so the tdd lifecycle is representable
//   (tests lock releases at refactor->red); unknown lockIds throw
//   (typo safety), release is otherwise idempotent.
// - The transitions.ts locks branch is amended by this increment
//   (in transitions.test.ts, recorded as Amendment A16): declared
//   locks now evaluate active manifests instead of deferring — the
//   exact replacement the A11 test named. No manifests taken means
//   nothing active: pass, vacuously.
//
// 25 tests: 24 pinning new behavior on the locks module, plus the
// double-reopen rejection. The module is implemented; the suite runs
// green against it. Persistence runs against real state directories
// in real git worktrees (signing disabled per A10).

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

const STATE_ROOT = join(".opencode", "workflow-state")

async function git(dir: string, ...args: string[]): Promise<void> {
  const proc = Bun.spawnSync(["git", ...args], { cwd: dir })
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`)
}

const GIT_IDENTITY = ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]

async function gitWorktree(): Promise<string> {
  const worktree = await temporaryDirectory()
  await writeFile(join(worktree, "a.txt"), "alpha\n")
  await mkdir(join(worktree, "test"), { recursive: true })
  await writeFile(join(worktree, "test", "a.test.ts"), "test one\n")
  await mkdir(join(worktree, "src"), { recursive: true })
  await writeFile(join(worktree, "src", "a.ts"), "export one\n")
  await writeFile(join(worktree, ".gitignore"), "ignored.log\n")
  await writeFile(join(worktree, "ignored.log"), "noise\n")
  await git(worktree, "init")
  await git(worktree, ...GIT_IDENTITY, "add", "-A")
  await git(worktree, ...GIT_IDENTITY, "commit", "-m", "init")
  return worktree
}

async function startTdd(worktree: string): Promise<{ instanceId: string; resolved: any }> {
  const { resolveDefinition } = await import("./definition.ts")
  const { startInstance } = await import("./instances.ts")
  const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
  const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
  return { instanceId, resolved }
}

function fullPolicy(): any {
  return {
    paths: { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] },
    commands: { test: "bun test" },
  }
}

async function manifestOf(worktree: string, instanceId: string, lockId: string): Promise<any> {
  return JSON.parse(await readFile(join(worktree, STATE_ROOT, "instances", instanceId, "locks", `${lockId}.json`), "utf8"))
}

describe("takeLock", () => {
  test("the manifest records every role-matching file with its byte hash", async () => {
    const { takeLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    expect(lockId).toBe("red-green-tests")
    const manifest = await manifestOf(worktree, instanceId, lockId)
    expect(manifest.roles).toEqual(["tests"])
    expect(manifest.at).toBe("red -> green")
    expect(manifest.files).toEqual({ "test/a.test.ts": expect.stringMatching(/^sha256:[0-9a-f]{64}$/) })
  })

  test("non-matching and ignored files are excluded", async () => {
    const { takeLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await mkdir(join(worktree, "logs"), { recursive: true })
    await writeFile(join(worktree, "logs", "run.log"), "x\n")
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests", "config"], policy: { ...fullPolicy(), paths: { ...fullPolicy().paths, logs: ["logs/**"] } }, at: "red -> green" })
    const manifest = await manifestOf(worktree, instanceId, lockId)
    expect(Object.keys(manifest.files).sort()).toEqual(["test/a.test.ts"])
  })

  test("re-taking the same lock overwrites the manifest in place", async () => {
    const { takeLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const first = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const second = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    expect(second.lockId).toBe(first.lockId)
    const manifest = await manifestOf(worktree, instanceId, first.lockId)
    expect(Object.keys(manifest.files)).toEqual(["test/a.test.ts"])
  })

  test("distinct role sets produce distinct lock IDs", async () => {
    const { takeLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const one = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    const two = await takeLock({ worktree, instanceId, roles: ["contract", "tests"], policy: fullPolicy(), at: "tests -> implement" })
    expect(one.lockId).not.toBe(two.lockId)
  })
})

describe("checkLocks", () => {
  test("no active locks passes", async () => {
    const { evaluateLocks } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(true)
    expect(result.results).toEqual([])
  })

  test("a clean lock passes with per-lock evidence", async () => {
    const { takeLock, evaluateLocks } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(true)
    expect(result.results).toEqual([{ lockId: "red-green-tests", ok: true, violations: [] }])
  })

  test("a modified hash fails naming the file", async () => {
    const { takeLock, evaluateLocks } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await writeFile(join(worktree, "test", "a.test.ts"), "tampered\n")
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(false)
    expect(result.results[0]?.violations.join(" ")).toMatch(/test\/a\.test\.ts/)
  })

  test("a missing file fails", async () => {
    const { takeLock, evaluateLocks } = await import("./locks.ts")
    const { rm } = await import("node:fs/promises")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await rm(join(worktree, "test", "a.test.ts"))
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(false)
  })

  test("a new file matching a locked role fails", async () => {
    const { takeLock, evaluateLocks } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await writeFile(join(worktree, "test", "b.test.ts"), "new\n")
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(false)
    expect(result.results[0]?.violations.join(" ")).toMatch(/test\/b\.test\.ts/)
  })

  test("a manifest missing for an active lock throws, not a rule failure", async () => {
    const { evaluateLocks } = await import("./locks.ts")
    const { rm } = await import("node:fs/promises")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const { takeLock } = await import("./locks.ts")
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await rm(join(worktree, STATE_ROOT, "instances", instanceId, "locks", `${lockId}.json`))
    await expect(evaluateLocks({ worktree, instanceId, policy: fullPolicy() })).rejects.toThrow(/manifest|state/i)
  })
})

describe("isLocked", () => {
  test("a path matching a locked role denies naming the lock", async () => {
    const { isLocked } = await import("./locks.ts")
    const verdict = isLocked({ policy: fullPolicy(), locks: [{ lockId: "red-green-tests", roles: ["tests"] }], path: "test/a.test.ts" })
    expect(verdict.denied).toBe(true)
    expect(verdict.lockId).toBe("red-green-tests")
  })

  test("a non-matching path is allowed", async () => {
    const { isLocked } = await import("./locks.ts")
    const verdict = isLocked({ policy: fullPolicy(), locks: [{ lockId: "red-green-tests", roles: ["tests"] }], path: "src/a.ts" })
    expect(verdict.denied).toBe(false)
  })

  test("the contract role binds the policy's contract path", async () => {
    const { isLocked } = await import("./locks.ts")
    const policy = { ...fullPolicy(), contract: "docs/contract.md" }
    const locked = isLocked({ policy, locks: [{ lockId: "x", roles: ["contract"] }], path: "docs/contract.md" })
    expect(locked.denied).toBe(true)
    const other = isLocked({ policy, locks: [{ lockId: "x", roles: ["contract"] }], path: "docs/other.md" })
    expect(other.denied).toBe(false)
  })
})

describe("releaseLock", () => {
  test("release removes the lock from the active set", async () => {
    const { takeLock, releaseLock, evaluateLocks } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await writeFile(join(worktree, "test", "a.test.ts"), "changed after lock\n")
    expect((await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })).pass).toBe(false)
    await releaseLock({ worktree, instanceId, lockId })
    expect((await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })).pass).toBe(true)
  })

  test("releasing an unknown lock throws", async () => {
    const { releaseLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startTdd(worktree)
    await expect(releaseLock({ worktree, instanceId, lockId: "nope" })).rejects.toThrow(/nope/)
  })
})

describe("sanctioned reopen", () => {
  test("a non-user source is rejected naming the source", async () => {
    const { takeLock, requestReopen } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await expect(requestReopen({ worktree, instanceId, lockId, source: "builder-chat: let me fix the tests", definition: resolved.definition })).rejects.toThrow(
      /builder-chat/,
    )
  })

  test("an unknown or inactive lock is rejected", async () => {
    const { requestReopen, takeLock, releaseLock } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    await expect(requestReopen({ worktree, instanceId, lockId: "ghost", source: USER_GRANT_SOURCE, definition: resolved.definition })).rejects.toThrow(/ghost/)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await releaseLock({ worktree, instanceId, lockId })
    await expect(requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })).rejects.toThrow(/not active|released/i)
  })

  test("request returns the locked scope and marks reopening, which checks skip on record", async () => {
    const { takeLock, requestReopen, evaluateLocks } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    const reopen = await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    expect(reopen.paths).toEqual(["test/a.test.ts"])
    await writeFile(join(worktree, "test", "a.test.ts"), "amended\n")
    const result = await evaluateLocks({ worktree, instanceId, policy: fullPolicy() })
    expect(result.pass).toBe(true)
    expect(result.results[0]).toMatchObject({ lockId, skipped: true })
  })

  test("request resets the instance to RED entry in a new cycle", async () => {
    const { takeLock, requestReopen } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { readInstance, diffSinceEntry } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    const reopen = await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    expect(reopen.stage).toBe("red")
    expect(reopen.cycle).toBe(2)
    const record = await readInstance({ worktree, instanceId })
    expect(record.stage).toBe("red")
    expect(record.cycle).toBe(2)
    // A fresh snapshot means no diff right after the reset.
    expect(await diffSinceEntry({ worktree, instanceId })).toEqual([])
  })

  test("completion requires a granted red->green evaluation for the same instance", async () => {
    const { takeLock, requestReopen, completeReopen } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const policy = fullPolicy()
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    await expect(
      completeReopen({
        worktree,
        instanceId,
        lockId,
        policy,
        redEvaluation: { instanceId, from: "red", to: "green", outcome: "denied" },
      }),
    ).rejects.toThrow(/denied|granted/i)
    await expect(
      completeReopen({
        worktree,
        instanceId,
        lockId,
        policy,
        redEvaluation: { instanceId: "other", from: "red", to: "green", outcome: "granted" },
      }),
    ).rejects.toThrow(/other|instance/i)
  })

  test("completion requires the lock's own edge", async () => {
    const { takeLock, requestReopen, completeReopen } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const policy = fullPolicy()
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    await expect(
      completeReopen({
        worktree,
        instanceId,
        lockId,
        policy,
        redEvaluation: { instanceId, from: "green", to: "refactor", outcome: "granted" },
      }),
    ).rejects.toThrow(/red -> green/)
  })

  test("re-taking a reopening lock is rejected, naming the open reopen", async () => {
    const { takeLock, requestReopen } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { readFile } = await import("node:fs/promises")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const policy = fullPolicy()
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    const manifestPath = join(worktree, ".opencode", "workflow-state", "instances", instanceId, "locks", `${lockId}.json`)
    const before = await readFile(manifestPath, "utf8")
    await expect(takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })).rejects.toThrow(/reopen/i)
    // The rejected re-take is side-effect-free: the manifest still
    // records the lock-time hashes.
    expect(await readFile(manifestPath, "utf8")).toBe(before)
  })

  test("releasing a reopening lock is rejected, naming the open reopen", async () => {
    const { takeLock, requestReopen, releaseLock } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    await expect(releaseLock({ worktree, instanceId, lockId })).rejects.toThrow(/reopen/i)
  })

  test("re-requesting reopen on an open reopen is rejected", async () => {
    const { takeLock, requestReopen } = await import("./locks.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startTdd(worktree)
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy: fullPolicy(), at: "red -> green" })
    await requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    await expect(requestReopen({ worktree, instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })).rejects.toThrow(/already open/i)
    // No second RED-entry reset happened: still cycle 2.
    expect((await readInstance({ worktree, instanceId })).cycle).toBe(2)
  })

  test("the full sanctioned flow: reopen, amend under a fresh RED, replace the manifest", async () => {
    const { takeLock, requestReopen, completeReopen, evaluateLocks } = await import("./locks.ts")
    const { evaluateTransition } = await import("./transitions.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await gitWorktree()
    // A deterministic-only flow with a lock: no run/review rules, so a
    // real granted evaluation is reachable internally.
    const flow = {
      format: 1,
      name: "relock",
      description: "RED with a lock, deterministic only.",
      roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
      initial: "red",
      stages: {
        red: { description: "Write tests.", next: ["green"] },
        green: { description: "Done.", terminal: true },
      },
      scope: { red: { write: ["tests", "docs"] }, green: { write: ["impl"] } },
      transitions: { "red -> green": [{ changed: "tests" }] },
      locks: [{ roles: ["tests"], at: "red -> green" }],
    }
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    await writeFile(join(worktree, ".opencode", "workflows", "relock.jsonc"), JSON.stringify(flow))
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const resolved = await resolveDefinition({ name: "relock", worktree, mode: "enforce" })
    const started = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const policy = { paths: { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] }, commands: { test: "bun test" } }
    const { lockId } = await takeLock({ worktree, instanceId: started.instanceId, roles: ["tests"], policy, at: "red -> green" })
    // A lock was taken in cycle 1. Reopen it: the API itself resets to
    // RED entry in cycle 2, then amend under the fresh snapshot.
    await requestReopen({ worktree, instanceId: started.instanceId, lockId, source: USER_GRANT_SOURCE, definition: resolved.definition })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    // The new RED passes despite the old manifest: reopening skips on record.
    const evaluation = await evaluateTransition({
      worktree,
      instanceId: started.instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-relock-red",
    })
    expect(evaluation.outcome).toBe("granted")
    await completeReopen({
      worktree,
      instanceId: started.instanceId,
      lockId,
      policy,
      redEvaluation: { instanceId: started.instanceId, from: "red", to: "green", outcome: evaluation.outcome },
    })
    // The replacement manifest matches the amended files: checks pass
    // with no skip, and the lock is active again.
    const after = await evaluateLocks({ worktree, instanceId: started.instanceId, policy })
    expect(after.pass).toBe(true)
    expect(after.results[0]).toMatchObject({ lockId, ok: true })
    expect(after.results[0]?.skipped).toBeUndefined()
  })
})
