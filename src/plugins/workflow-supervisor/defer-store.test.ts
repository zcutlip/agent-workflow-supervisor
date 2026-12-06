import { afterEach, describe, expect, test } from "bun:test"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

describe("durable defer records (live defect 12)", () => {
  test("an armed defer round-trips and a cleared one is gone", async () => {
    const { persistDefer, clearDefer, listDefers } = await import("./defer-store.ts")
    const worktree = await temporaryDirectory()
    const now = Date.now()
    await persistDefer({ worktree, sessionID: "ses_cafe", directory: worktree, deadlineAt: now + 600_000 })
    const defers = await listDefers({ worktree })
    expect(defers).toHaveLength(1)
    expect(defers[0]?.sessionID).toBe("ses_cafe")
    expect(defers[0]?.directory).toBe(worktree)
    expect(defers[0]?.deadlineAt).toBe(now + 600_000)
    expect(typeof defers[0]?.armedAt).toBe("number")
    await clearDefer({ worktree, sessionID: "ses_cafe" })
    expect(await listDefers({ worktree })).toEqual([])
  })

  test("concurrent defers are independent files; a malformed one never hides the others", async () => {
    const { persistDefer, listDefers } = await import("./defer-store.ts")
    const worktree = await temporaryDirectory()
    await persistDefer({ worktree, sessionID: "ses_one", directory: worktree, deadlineAt: Date.now() + 1000 })
    await persistDefer({ worktree, sessionID: "ses_two", directory: worktree, deadlineAt: Date.now() + 2000 })
    const dir = join(worktree, ".opencode", "workflow-state", "deferred-runs")
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, "ses_broken.json"), "{not json")
    const defers = await listDefers({ worktree })
    expect(defers.map((entry) => entry.sessionID).sort()).toEqual(["ses_one", "ses_two"])
  })

  test("clearing an unknown defer is a no-op", async () => {
    const { clearDefer } = await import("./defer-store.ts")
    const worktree = await temporaryDirectory()
    await clearDefer({ worktree, sessionID: "ses_absent" })
    const ignore = await readFile(join(worktree, ".opencode", "workflow-state", "deferred-runs", "ses_absent.json"), "utf8").catch(() => null)
    expect(ignore).toBeNull()
  })
})
