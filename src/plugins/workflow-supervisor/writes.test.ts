// Phase 4, Increment 9 — the durable write log. RED suite written
// against docs/phase-ratchet/workflow-supervisor-phase-4-plan.md
// (Increment 9), workflow-supervisor-phase-4.md §8 + §15 step 9, and
// the companion journal shape (workflow-format.md §9.5: hash-chained
// exactly like the ledger, same encoding/fields/verification,
// crash-cut handling, incidents events-corrupt/events-truncated with
// ledgerSeq null; one event per Edit/Write/NotebookEdit with
// sessionId/agentId/tool/path, realpath-resolved, outside-worktree
// recording nothing).
//
// Deliberate decisions, stated for the gate:
// - One log per instance (instances/<id>/writes.jsonl), every entry
//   carrying its cycle; the rule's window is a cycle filter, so no
//   seq bookkeeping leaks into callers. Shell classifications ride
//   the same chain as kind:"shell" entries (same durability,
//   same verification); cycle markers ride it as kind:"cycle".
// - Tool allow-list is the host's own tools (edit, write), not the
//   companion's Edit/Write/NotebookEdit: an unknown tool recorded
//   as a write event would be false evidence, so unknown tools
//   throw fail-closed (same shape as the companion's ValueError).
// - Outside-worktree and non-absolute paths record nothing and
//   report recorded:false (companion: not a change to the project).
// - Restart survival is pinned as durability, not as a kill test:
//   concurrent-writer integrity (all present, chain verifies — the
//   A10 precedent) plus crash-cut tolerance. A literal host kill
//   stays a manual done-step; nothing in a unit test can kill the
//   host honestly.
// - The opt-in run/file overlap check (§8: a builder-claimed pass
//   counts only alongside a real exit-0 run touching the changed
//   files) is NOT in this increment: it needs run context only
//   wiring owns. Deferred to 10, like hook registration.
//
// 13 tests, all pinning new behavior on the missing ./writes.ts
// module. No implementation exists for any of them.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

const STATE_ROOT = join(".opencode", "workflow-state")

async function logLines(worktree: string, instanceId: string): Promise<string[]> {
  const raw = await readFile(join(worktree, STATE_ROOT, "instances", instanceId, "writes.jsonl"), "utf8")
  return raw.split("\n").filter((line) => line.length > 0)
}

describe("recordWrite", () => {
  test("a write round-trips with seq, cycle, session, agent, tool, and path", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    const first = await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "a.ts") })
    const second = await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: "a9", tool: "write", path: join(worktree, "test", "a.test.ts") })
    expect(first.seq).toBe(1)
    expect(second.seq).toBe(2)
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events.length).toBe(2)
    expect(events[0]).toMatchObject({ seq: 1, kind: "write", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: "src/a.ts" })
    expect(events[1]).toMatchObject({ seq: 2, kind: "write", cycle: 1, sessionId: "s1", agentId: "a9", tool: "write", path: "test/a.test.ts" })
    // Time is metadata: every entry carries a whole-seconds UTC stamp.
    expect(events[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(events[1]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  })

  test("an unknown tool throws instead of recording false evidence", async () => {
    const { recordWrite } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await expect(
      recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "Bash", path: join(worktree, "src", "a.ts") }),
    ).rejects.toThrow(/tool/i)
    await expect(
      recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "Edit", path: join(worktree, "src", "a.ts") }),
    ).rejects.toThrow(/tool/i)
  })

  test("an outside-worktree path records nothing", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    const verdict = await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: "/etc/hosts" })
    expect(verdict.recorded).toBe(false)
    expect(await readWriteEvents({ worktree, instanceId: "i1" })).toEqual([])
  })

  test("a non-absolute path records nothing", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    const verdict = await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: "relative/a.ts" })
    expect(verdict.recorded).toBe(false)
    expect(await readWriteEvents({ worktree, instanceId: "i1" })).toEqual([])
  })

  // 2026-12-11 (fence live probe) — host permission events deliver
  // resources[0] worktree-relative (verified live), so the fence
  // normalizes before resolveLogPath's containment walk. The record
  // path itself still refuses non-absolute input (the pin above).
  test("permissionResourcePath absolutizes a relative resource against the worktree", async () => {
    const { permissionResourcePath } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    expect(permissionResourcePath(worktree, "test/core/rng.test.ts")).toBe(`${worktree}/test/core/rng.test.ts`)
    expect(permissionResourcePath(worktree, "/abs/already.ts")).toBe("/abs/already.ts")
    expect(permissionResourcePath(worktree, "   ")).toBeUndefined()
  })

  test("a symlinked path resolves to the real worktree-relative file", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const { symlink } = await import("node:fs/promises")
    const worktree = await temporaryDirectory()
    await writeFile(join(worktree, "real.ts"), "x\n")
    await symlink(join(worktree, "real.ts"), join(worktree, "link.ts"))
    const verdict = await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "link.ts") })
    expect(verdict.recorded).toBe(true)
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events[0]?.path).toBe("real.ts")
  })

  test("a missing log reads as an empty window, not an error", async () => {
    const { readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    expect(await readWriteEvents({ worktree, instanceId: "nobody" })).toEqual([])
  })
})

describe("chain integrity", () => {
  test("tampering with a line fails closed on read", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "a.ts") })
    await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "b.ts") })
    const logPath = join(worktree, STATE_ROOT, "instances", "i1", "writes.jsonl")
    const lines = (await readFile(logPath, "utf8")).split("\n").filter((line) => line.length > 0)
    const tampered = { ...JSON.parse(lines[0]!), path: "src/evil.ts" }
    await writeFile(logPath, [JSON.stringify(tampered), ...lines.slice(1)].join("\n") + "\n")
    await expect(readWriteEvents({ worktree, instanceId: "i1" })).rejects.toThrow(/chain|hash|corrupt/i)
  })

  test("a crash-cut final line is skipped with a truncation incident", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "a.ts") })
    const logPath = join(worktree, STATE_ROOT, "instances", "i1", "writes.jsonl")
    await writeFile(logPath, (await readFile(logPath, "utf8")) + '{"seq":2,"kind":"wri')
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events.length).toBe(1)
    const incidents = (await readFile(join(worktree, STATE_ROOT, "incidents.jsonl"), "utf8")).split("\n").filter((line) => line.length > 0)
    expect(incidents.some((line) => line.includes("events-truncated"))).toBe(true)
  })

  test("twenty concurrent appends all land with the chain verifying", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await Promise.all(
      Array.from({ length: 20 }, (_, n) =>
        recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", `f${n}.ts`) }),
      ),
    )
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events.length).toBe(20)
    expect(events.map((event: any) => event.seq).sort((a: number, b: number) => a - b)).toEqual(Array.from({ length: 20 }, (_, n) => n + 1))
  })
})

describe("shell and cycle entries", () => {
  test("a shell classification round-trips on the same chain", async () => {
    const { recordShell, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await recordShell({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", command: "bun test", mayWrite: false, paths: [] })
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events.length).toBe(1)
    expect(events[0]).toMatchObject({ seq: 1, kind: "shell", cycle: 1, sessionId: "s1", command: "bun test", mayWrite: false, paths: [] })
    expect(events[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  })

  test("an overlong command is cut with the cut marked", async () => {
    const { recordShell, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await recordShell({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", command: `run ${"x".repeat(9000)}`, mayWrite: false, paths: [] })
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect((events[0]?.command as string).length).toBeLessThanOrEqual(4096)
    expect(events[0]).toMatchObject({ truncated: true })
  })

  test("a cycle marker round-trips with its snapshot ref", async () => {
    const { markCycleStart, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await markCycleStart({ worktree, instanceId: "i1", cycle: 2, snapshot: "abc123" })
    const events = await readWriteEvents({ worktree, instanceId: "i1" })
    expect(events[0]).toMatchObject({ kind: "cycle", cycle: 2, snapshot: "abc123" })
  })

  test("entries from other instances and cycles stay out of the window", async () => {
    const { recordWrite, readWriteEvents } = await import("./writes.ts")
    const worktree = await temporaryDirectory()
    await recordWrite({ worktree, instanceId: "i1", cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "a.ts") })
    await recordWrite({ worktree, instanceId: "i1", cycle: 2, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "b.ts") })
    await recordWrite({ worktree, instanceId: "i2", cycle: 1, sessionId: "s9", agentId: null, tool: "edit", path: join(worktree, "src", "c.ts") })
    expect((await readWriteEvents({ worktree, instanceId: "i1", cycle: 1 })).map((event: any) => event.path)).toEqual(["src/a.ts"])
    expect((await readWriteEvents({ worktree, instanceId: "i1", cycle: 2 })).map((event: any) => event.path)).toEqual(["src/b.ts"])
    expect((await readWriteEvents({ worktree, instanceId: "i2" })).map((event: any) => event.path)).toEqual(["src/c.ts"])
  })
})
