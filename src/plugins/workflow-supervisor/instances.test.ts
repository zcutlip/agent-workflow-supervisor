// Phase 4, Increment 3 — Instances, snapshots, ledger. RED suite
// written against docs/phase-ratchet/workflow-supervisor-phase-4-plan.md
// (Increment 3) and workflow-supervisor-phase-4.md §5 plus §15 step 3,
// adopting the companion state machinery (docs/claude-port/
// workflow-format.md §§9.1–9.4): state root with generated .gitignore,
// atomic writes, exclusive-create claims, a hash-chained ledger
// verified on every append, crash-cut truncation, advisory mutex,
// instance records with pins and baseline, `current` tracking, and the
// terminal lifecycle.
//
// Deliberate divergences per the contract §5: state lives under
// `.opencode/workflow-state/` (not .workflow/state); the new chained
// ledger is a new `ledger.jsonl` alongside the existing phase-1-3
// `index.jsonl`, which is untouched here and rewires in increment 10;
// stage-entry snapshots are a read-and-hash manifest enumerated through
// git (`ls-files --cached --others --exclude-standard`), not a git tree
// object; the existing `cp-` checkpoint formula is untouched (kept per
// the contract). The state mutex is the PID-file port recorded as
// Amendment A8: an exclusive-create lock file with liveness-based
// reclamation, not the companion's flock, with the same advisory
// semantics and fail-closed timeout. Start-rule evaluation and start
// locks are deferred to the rules increments (§15 steps 4, 5, 8), and
// the restart-only-by-user-command gate is increment 10's wiring: no
// user command surface exists in an internal-only increment, so this
// suite pins that restart-after-end works and the ended instance
// persists, not who may call it. Instance start here records state
// only — pins, baseline, entry snapshot, cycle 1, initial stage.
//
// Persistence is tested against real state directories in real git
// worktrees (git init/commit through Bun's spawn), per the plan's done
// criterion — no fakes alone.
//
// 19 tests: all pin new behavior on the missing ./state.ts and
// ./instances.ts modules. No implementation exists for any of them.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

const STATE_ROOT = join(".opencode", "workflow-state")

async function git(dir: string, ...args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const proc = Bun.spawnSync(["git", ...args], { cwd: dir })
  return { stdout: proc.stdout.toString().trim(), exitCode: proc.exitCode }
}

/** A real git worktree: initialized, with a commit and some files. */
async function gitWorktree(): Promise<string> {
  const worktree = await temporaryDirectory()
  await writeFile(join(worktree, "a.txt"), "alpha\n")
  await mkdir(join(worktree, "sub"))
  await writeFile(join(worktree, "sub", "b.txt"), "bravo\n")
  await writeFile(join(worktree, ".gitignore"), "ignored.log\n")
  await writeFile(join(worktree, "ignored.log"), "noise\n")
  await git(worktree, "init")
  await git(worktree, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "add", "-A")
  await git(worktree, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-m", "init")
  return worktree
}

function sha256Hex(bytes: Uint8Array): string {
  return Bun.SHA256.hash(bytes, "hex")
}

describe("state root, ledger, mutex, claims", () => {
  test("ensureStateRoot creates the state tree, rewrites a wrong .gitignore, and is idempotent", async () => {
    const { ensureStateRoot } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    const root = join(worktree, STATE_ROOT)
    await ensureStateRoot(worktree)
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe("*\n")
    // Bun.file(dir).exists() is false for directories on this runtime —
    // assert through stat instead.
    expect((await stat(join(root, "instances"))).isDirectory()).toBe(true)
    await writeFile(join(root, ".gitignore"), "wrong\n")
    await ensureStateRoot(worktree)
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe("*\n")
    await ensureStateRoot(worktree)
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe("*\n")
  })

  test("appendLedgerEntry chains entries with sorted keys and compact encoding", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await appendLedgerEntry(worktree, { kind: "checkpoint", banana: 1 })
    await appendLedgerEntry(worktree, { kind: "checkpoint" })
    const raw = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    const lines = raw.split("\n")
    expect(lines).toHaveLength(3) // two entries plus trailing newline
    const first = JSON.parse(lines[0] as string)
    const second = JSON.parse(lines[1] as string)
    expect(first.seq).toBe(1)
    expect(first.prevHash).toBeNull()
    expect(second.seq).toBe(2)
    expect(second.prevHash).toBe(sha256Hex(new TextEncoder().encode(lines[0] as string)))
    // Global key sort with all four engine fields present: at leads, then
    // caller fields in sorted order, then prevHash, then seq.
    expect(lines[0]?.startsWith('{"at":"')).toBe(true)
    expect(lines[0]).toContain('"kind":"checkpoint"')
    expect(lines[0]).toContain('"prevHash":null')
    expect(lines[0]).toContain('"seq":1')
    const banana = (lines[0] as string).indexOf('"banana":1')
    const kind = (lines[0] as string).indexOf('"kind":"checkpoint"')
    const prevHash = (lines[0] as string).indexOf('"prevHash":null')
    const seq = (lines[0] as string).indexOf('"seq":1')
    expect(banana).toBeGreaterThan(0)
    expect(banana).toBeLessThan(kind)
    expect(kind).toBeLessThan(prevHash)
    expect(prevHash).toBeLessThan(seq)
    expect(lines[0]).not.toContain(": ")
  })

  test("caller-supplied engine fields throw before any write", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await expect(appendLedgerEntry(worktree, { kind: "x", seq: 5 })).rejects.toThrow(/seq/)
    await expect(appendLedgerEntry(worktree, { kind: "x", prevHash: "0".repeat(64) })).rejects.toThrow(/prevHash/)
    await expect(appendLedgerEntry(worktree, { kind: "x", at: "2026-01-01T00:00:00Z" })).rejects.toThrow(/at/)
    // Nothing was written by the rejected calls.
    expect(await Bun.file(join(worktree, STATE_ROOT, "ledger.jsonl")).exists()).toBe(false)
  })

  test("non-finite numbers throw before writing", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await expect(appendLedgerEntry(worktree, { kind: "x", depth: Number.NaN })).rejects.toThrow(/NaN|finite/i)
    expect(await Bun.file(join(worktree, STATE_ROOT, "ledger.jsonl")).exists()).toBe(false)
  })

  test("a corrupt ledger line fails closed with a ledger-corrupt incident naming the line", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await appendLedgerEntry(worktree, { kind: "one" })
    await appendLedgerEntry(worktree, { kind: "two" })
    const path = join(worktree, STATE_ROOT, "ledger.jsonl")
    const raw = await readFile(path, "utf8")
    const lines = raw.split("\n")
    lines[0] = '{"tampered":true}'
    await writeFile(path, lines.join("\n"))
    await expect(appendLedgerEntry(worktree, { kind: "three" })).rejects.toThrow(/corrupt/i)
    const incidents = await readFile(join(worktree, STATE_ROOT, "incidents.jsonl"), "utf8")
    expect(incidents).toContain("ledger-corrupt")
    expect(incidents).toContain("1")
  })

  test("an interrupted final segment is truncated with a ledger-truncated incident and the append continues", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await appendLedgerEntry(worktree, { kind: "one" })
    await appendLedgerEntry(worktree, { kind: "two" })
    const path = join(worktree, STATE_ROOT, "ledger.jsonl")
    const raw = await readFile(path, "utf8")
    await writeFile(path, raw.slice(0, -1)) // cut the trailing newline
    const droppedBytes = (raw.split("\n")[1] as string).length
    await appendLedgerEntry(worktree, { kind: "three" })
    const after = await readFile(path, "utf8")
    const lines = after.split("\n").filter((line) => line !== "")
    expect(lines).toHaveLength(2)
    expect(JSON.parse(lines[1] as string).kind).toBe("three")
    expect(JSON.parse(lines[1] as string).seq).toBe(2)
    const incidents = await readFile(join(worktree, STATE_ROOT, "incidents.jsonl"), "utf8")
    expect(incidents).toContain("ledger-truncated")
    expect(incidents).toContain(String(droppedBytes))
  })

  test("concurrent appends serialize with no gaps or duplicates", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    await Promise.all(
      Array.from({ length: 10 }, (_, index) => appendLedgerEntry(worktree, { kind: "k", n: index })),
    )
    const raw = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    const lines = raw.split("\n").filter((line) => line !== "")
    expect(lines).toHaveLength(10)
    expect(lines.map((line) => JSON.parse(line).seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    let previous: string | null = null
    for (const line of lines) {
      const entry = JSON.parse(line)
      expect(entry.prevHash).toBe(previous)
      previous = sha256Hex(new TextEncoder().encode(line))
    }
  })

  test("a stale mutex with a dead pid is reclaimed; a live foreign lock times out to a state error", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    // Stale: a pid that cannot be alive.
    await writeFile(join(worktree, STATE_ROOT, ".mutex"), JSON.stringify({ pid: 99999999, at: Date.now() }))
    await appendLedgerEntry(worktree, { kind: "after-stale" })
    const raw = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    expect(raw).toContain("after-stale")
    // Live: this process's own pid, short timeout.
    await writeFile(join(worktree, STATE_ROOT, ".mutex"), JSON.stringify({ pid: process.pid, at: Date.now() }))
    await expect(
      appendLedgerEntry(worktree, { kind: "blocked" }, { lockTimeoutMs: 200 }),
    ).rejects.toThrow(/mutex|lock/i)
  })

  test("an unparseable mutex file is not reclaimed while its pid is alive", async () => {
    const { ensureStateRoot, appendLedgerEntry, acquireMutex } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    // A holder mid-write shows a partial file; its pid is still alive.
    // Reclaiming on the parse error would delete a live lock and let
    // two holders in — the mutex's entire reason to exist.
    await writeFile(join(worktree, STATE_ROOT, ".mutex"), JSON.stringify({ pid: process.pid, at: Date.now() }).slice(0, 12))
    await expect(
      appendLedgerEntry(worktree, { kind: "must-not-pass" }, { lockTimeoutMs: 200 }),
    ).rejects.toThrow(/mutex|lock/i)
    // The live holder's file is still there — not deleted by a waiter.
    const raw = await readFile(join(worktree, STATE_ROOT, ".mutex"), "utf8")
    expect(raw.length).toBeGreaterThan(0)
  })

  test("an empty mutex file is never reclaimed: waiters time out loud", async () => {
    const { ensureStateRoot, appendLedgerEntry } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    // Empty or truncated-before-pid: no pid to prove death, so no
    // waiter may delete it. The deadline fails closed instead of
    // silently letting two holders in.
    await writeFile(join(worktree, STATE_ROOT, ".mutex"), "")
    await expect(
      appendLedgerEntry(worktree, { kind: "must-not-pass" }, { lockTimeoutMs: 200 }),
    ).rejects.toThrow(/mutex|lock/i)
    expect(await readFile(join(worktree, STATE_ROOT, ".mutex"), "utf8")).toBe("")
  })

  test("claimFile is exclusive-create: a second claim reports duplicate without overwriting", async () => {
    const { ensureStateRoot, claimFile } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    const first = await claimFile(worktree, join("claims", "c1.json"), { who: "first" })
    expect(first.status).toBe("created")
    const second = await claimFile(worktree, join("claims", "c1.json"), { who: "second" })
    expect(second.status).toBe("duplicate")
    expect(JSON.parse(await readFile(join(worktree, STATE_ROOT, "claims", "c1.json"), "utf8")).who).toBe("first")
  })

  test("JSON state writes are atomic: readers never see partial content and no temp files remain", async () => {
    const { ensureStateRoot, writeJsonAtomic } = await import("./state.ts")
    const worktree = await temporaryDirectory()
    await ensureStateRoot(worktree)
    const target = join(worktree, STATE_ROOT, "instances", "probe.json")
    await writeJsonAtomic(worktree, join("instances", "probe.json"), { n: 0 })
    // Concurrent writers and a reader loop: every read must parse and see
    // one of the written values — the observable property of
    // temp-file-plus-rename atomicity (companion §9.4). Mechanism note:
    // the rename itself is not directly observable from a test; the
    // never-partial property and the no-leftover-temp check are the
    // pinned evidence.
    const writers = Array.from({ length: 20 }, (_, n) =>
      writeJsonAtomic(worktree, join("instances", "probe.json"), { n: n + 1 }),
    )
    const seen = new Set<number>()
    for (let i = 0; i < 200; i++) {
      const text = await readFile(target, "utf8")
      const parsed = JSON.parse(text)
      expect(typeof parsed.n).toBe("number")
      seen.add(parsed.n)
    }
    await Promise.all(writers)
    const final = JSON.parse(await readFile(target, "utf8"))
    expect(typeof final.n).toBe("number")
    const leftovers = new Bun.Glob("*.tmp").scanSync({ cwd: join(worktree, STATE_ROOT, "instances") })
    expect(Array.from(leftovers)).toEqual([])
  })
})

describe("instances and snapshots", () => {
  test("startInstance writes the record with pins, baseline, entry snapshot, and current", async () => {
    const { startInstance } = await import("./instances.ts")
    const { resolveDefinition, recordPins } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const pins = recordPins({ resolved, policySha256: "policyhash1" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "policyhash1", contractPath: null })
    expect(instanceId).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[0-9a-f]{4}$/)
    const instance = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", instanceId, "instance.json"), "utf8"),
    )
    expect(Object.keys(instance).sort()).toEqual(
      [
        "baseline",
        "cycle",
        "endedAt",
        "instanceId",
        "policySha256",
        "stage",
        "stageEnteredAt",
        "stageEntrySnapshot",
        "startedAt",
        "status",
        "workflow",
      ].sort(),
    )
    expect(instance.status).toBe("active")
    expect(instance.instanceId).toBe(instanceId)
    expect(instance.endedAt).toBeNull()
    expect(instance.cycle).toBe(1)
    expect(instance.stage).toBe("red")
    expect(instance.workflow).toEqual(pins.workflow)
    expect(instance.policySha256).toBe("policyhash1")
    const head = await git(worktree, "rev-parse", "HEAD")
    expect(instance.baseline.commit).toBe(head.stdout)
    expect(instance.baseline.contractSha256).toBeNull()
    expect(await readFile(join(worktree, STATE_ROOT, "current"), "utf8")).toBe(`${instanceId}\n`)
    // The instance-started ledger entry carries id, name, pins, baseline.
    const ledger = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    const started = JSON.parse(ledger.split("\n")[0] as string)
    expect(started.kind).toBe("instance-started")
    expect(started.instanceId).toBe(instanceId)
    expect(started.workflow).toEqual(pins.workflow)
    expect(started.baseline).toEqual(instance.baseline)
  })

  test("baseline.commit is null before the first commit; contractSha256 hashes the contract when present", async () => {
    const { startInstance, endInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeFile(join(worktree, "a.txt"), "x\n")
    await git(worktree, "init")
    const resolved = await resolveDefinition({ name: "scope-guard", worktree, mode: "enforce" })
    const first = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const instance = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", first.instanceId, "instance.json"), "utf8"),
    )
    expect(instance.baseline.commit).toBeNull()
    expect(instance.baseline.contractSha256).toBeNull()
    // A later instance, after this one ends, records the contract hash.
    const contractBytes = new TextEncoder().encode("the contract\n")
    await mkdir(join(worktree, "docs"), { recursive: true })
    await writeFile(join(worktree, "docs", "contract.md"), contractBytes)
    await endInstance({ worktree, instanceId: first.instanceId })
    const second = await startInstance({
      worktree,
      resolved: await resolveDefinition({ name: "scope-guard", worktree, mode: "enforce" }),
      policySha256: "p",
      contractPath: "docs/contract.md",
    })
    const secondInstance = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", second.instanceId, "instance.json"), "utf8"),
    )
    expect(secondInstance.baseline.contractSha256).toBe(sha256Hex(contractBytes))
  })

  test("starting while current names an active instance is refused without writing", async () => {
    const { startInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const before = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    await expect(
      startInstance({
        worktree,
        resolved: await resolveDefinition({ name: "tdd", worktree, mode: "enforce" }),
        policySha256: "p",
        contractPath: null,
      }),
    ).rejects.toThrow(/active|refused/i)
    const after = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    expect(after).toBe(before)
  })

  test("endInstance sets ended with endedAt and appends instance-ended; ending again is a state error", async () => {
    const { startInstance, endInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    await endInstance({ worktree, instanceId })
    const instance = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", instanceId, "instance.json"), "utf8"),
    )
    expect(instance.status).toBe("ended")
    expect(instance.endedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    const ledger = await readFile(join(worktree, STATE_ROOT, "ledger.jsonl"), "utf8")
    expect(ledger).toContain("instance-ended")
    await expect(endInstance({ worktree, instanceId })).rejects.toThrow(/ended|state/i)
  })

  test("restart after end creates a new instance and keeps the ended one on disk", async () => {
    const { startInstance, endInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const first = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    await endInstance({ worktree, instanceId: first.instanceId })
    const second = await startInstance({
      worktree,
      resolved: await resolveDefinition({ name: "tdd", worktree, mode: "enforce" }),
      policySha256: "p2",
      contractPath: null,
    })
    expect(second.instanceId).not.toBe(first.instanceId)
    expect(await readFile(join(worktree, STATE_ROOT, "current"), "utf8")).toBe(`${second.instanceId}\n`)
    const ended = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", first.instanceId, "instance.json"), "utf8"),
    )
    expect(ended.status).toBe("ended")
  })

  test("a tampered current file is rejected before path use", async () => {
    const { readCurrent } = await import("./instances.ts")
    const worktree = await temporaryDirectory()
    await mkdir(join(worktree, STATE_ROOT), { recursive: true })
    await writeFile(join(worktree, STATE_ROOT, "current"), "../../escape\n")
    await expect(readCurrent(worktree)).rejects.toThrow(/current|format/i)
  })

  test("an instance record with a missing, extra, or mistyped field is a state error on read", async () => {
    const { startInstance, readInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const path = join(worktree, STATE_ROOT, "instances", instanceId, "instance.json")
    const good = JSON.parse(await readFile(path, "utf8"))
    const { cycle: _removed, ...missing } = good
    void _removed
    await writeFile(path, JSON.stringify(missing))
    await expect(readInstance({ worktree, instanceId })).rejects.toThrow(/field|missing/i)
    await writeFile(path, JSON.stringify({ ...good, surprise: 1 }))
    await expect(readInstance({ worktree, instanceId })).rejects.toThrow(/field|extra|unknown/i)
    await writeFile(path, JSON.stringify({ ...good, cycle: "one" }))
    await expect(readInstance({ worktree, instanceId })).rejects.toThrow(/cycle|type/i)
  })

  test("the stage-entry snapshot manifest hashes real bytes, excludes ignored and state files", async () => {
    const { startInstance } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const instance = JSON.parse(
      await readFile(join(worktree, STATE_ROOT, "instances", instanceId, "instance.json"), "utf8"),
    )
    const manifest = JSON.parse(
      await readFile(
        join(worktree, STATE_ROOT, "instances", instanceId, "snapshots", instance.stageEntrySnapshot),
        "utf8",
      ),
    )
    const paths = Object.keys(manifest.files).sort()
    expect(paths).toEqual([".gitignore", "a.txt", "sub/b.txt"])
    expect(manifest.files["a.txt"]).toBe(`sha256:${sha256Hex(new TextEncoder().encode("alpha\n"))}`)
    expect(paths).not.toContain("ignored.log")
    expect(paths.some((p) => p.startsWith(".opencode/"))).toBe(false)
  })

  test("diffSinceEntry reports modified, added, and deleted against the manifest, not HEAD", async () => {
    const { startInstance, diffSinceEntry } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    // Change the tree after the entry snapshot, then commit everything so
    // the tree is clean against HEAD — the diff must still report the
    // changes because it compares against the entry manifest, not HEAD.
    await writeFile(join(worktree, "a.txt"), "alpha changed\n")
    await writeFile(join(worktree, "new.txt"), "new\n")
    await rm(join(worktree, "sub", "b.txt"))
    await git(worktree, "add", "-A")
    await git(
      worktree,
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "second",
    )
    const status = await git(worktree, "status", "--short")
    expect(status.stdout).toBe("")
    const diff = await diffSinceEntry({ worktree, instanceId })
    const byPath = new Map(diff.map((entry) => [entry.path, entry.status]))
    expect(byPath.get("a.txt")).toBe("modified")
    expect(byPath.get("new.txt")).toBe("added")
    expect(byPath.get("sub/b.txt")).toBe("deleted")
    expect(diff.some((entry) => entry.path === ".gitignore")).toBe(false)
  })
})
