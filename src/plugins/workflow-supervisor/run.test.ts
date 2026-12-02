// Phase 4, Increment 5 — Run execution. RED suite written against
// docs/phase-ratchet/workflow-supervisor-phase-4-plan.md (Increment 5)
// and workflow-supervisor-phase-4.md §7 (`run`), adopting the companion
// run semantics (workflow-format.md §6: exit match, output_matches on
// combined output, per-rule evidence, truncation marked with the result
// computed on the full output before truncation).
//
// Deliberate decisions, stated for the gate:
// - Execution is by the plugin's own server process (settled per the
//   contract (i)): cwd is the worktree, commands run through
//   /bin/sh -c, environment is the process environment.
// - Combined output is stdout followed by stderr (concatenation,
//   documented; no fixture distinguishes true interleave order —
//   shell-sequential writes look identical under both, so order
//   beyond concatenation is recorded, not pinned).
// - The 600 s proposal is confirmed by pinning: DEFAULT_RUN_TIMEOUT_MS
//   is 600_000, and the record carries the effective timeoutMs, so an
//   omitted timeout applying the default is behaviorally pinned.
// - The output cap is authorized by Amendment A12: RUN_OUTPUT_LIMIT
//   is 64 KiB. Over-limit output is cut to the cap with truncated:true
//   on the full output before truncation.
// - A timed-out run returns a timeout record (exitCode null), and
//   evaluation maps it to fail naming the timeout — a timeout denies
//   the gate with evidence, it never throws through evaluation.
// - An invalid output_matches regex fails the rule naming it (fail
//   closed, named), rather than throwing.
// - Keying run evidence by rule ID is pinned here, not deferred:
//   the persistence test calls transitions.ts's keyed write path
//   (extracted as persistRuleEvidence during implementation, pure
//   move, A11 suite stays green) with a run evidence object and reads
//   back rules/<slug>.json asserting exit/duration/output. The wiring
//   that calls it for run rules is increment 10's.
// - First-hand-authoritative correlation is increment-10 wiring
//   policy; what this increment pins is the evidence record's
//   self-sufficiency for correlation (recorded as Amendment A12
//   alongside the 64 KiB cap authorization).
//
// 21 tests, all pinning new behavior on the missing ./run.ts module.
// No implementation exists for any of them. All execution tests run
// real host-side commands (POSIX shell utilities only).
// Amended once (A24, 2026-12-02): executeCommand records touched
// files (created/modified/deleted by content hash; identical
// rewrite untouched). Now 24 tests.

import { afterEach, describe, expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

describe("command lookup", () => {
  test("a bound command role resolves to its command string", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const { resolveCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const command = resolveCommand({ definition: resolved.definition, policy: { commands: { test: "bun test" } }, role: "test" })
    expect(command).toBe("bun test")
  })

  test("an unknown command role throws naming it", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const { resolveCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(() =>
      resolveCommand({ definition: resolved.definition, policy: { commands: { test: "bun test" } }, role: "lint" }),
    ).toThrow(/lint/)
  })

  test("an unbound required role throws naming it", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const { resolveCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(() =>
      resolveCommand({ definition: resolved.definition, policy: { commands: {} }, role: "test" }),
    ).toThrow(/test/)
  })
})

describe("command execution", () => {
  test("exit codes are captured: true gives 0, false gives 1", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const passed = await executeCommand({ worktree, command: "true" })
    expect(passed.exitCode).toBe(0)
    expect(passed.timedOut).toBe(false)
    const failed = await executeCommand({ worktree, command: "false" })
    expect(failed.exitCode).toBe(1)
    expect(failed.timedOut).toBe(false)
  })

  test("the worktree is the cwd: a relative write lands in the project", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    await executeCommand({ worktree, command: "touch touched-by-run.txt" })
    expect(await readFile(join(worktree, "touched-by-run.txt"), "utf8")).toBe("")
  })

  test("commands run through a shell: operators work, stdout and stderr combine in order", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const result = await executeCommand({ worktree, command: "echo a && echo b; echo err >&2" })
    expect(result.exitCode).toBe(0)
    expect(result.output).toBe("a\nb\nerr\n")
  })

  test("duration is measured and present", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const result = await executeCommand({ worktree, command: "true" })
    expect(typeof result.durationMs).toBe("number")
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
  })

  test("a run past the injected timeout is killed and recorded, not thrown", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const result = await executeCommand({ worktree, command: "sleep 30", timeoutMs: 300 })
    expect(result.timedOut).toBe(true)
    expect(result.exitCode).toBeNull()
    expect(result.durationMs).toBeGreaterThanOrEqual(250)
  })

  test("the default timeout is the confirmed 600 s proposal", async () => {
    const { DEFAULT_RUN_TIMEOUT_MS } = await import("./run.ts")
    expect(DEFAULT_RUN_TIMEOUT_MS).toBe(600_000)
  })

  test("an omitted timeout applies the default: the record carries it", async () => {
    const { executeCommand, DEFAULT_RUN_TIMEOUT_MS } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "true" })
    expect(record.timeoutMs).toBe(DEFAULT_RUN_TIMEOUT_MS)
    expect(record.timeoutMs).toBe(600_000)
  })
})

describe("run evaluation", () => {
  test("expect pass and fail follow the exit code", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const ok = await executeCommand({ worktree, command: "true" })
    expect(evaluateRun({ rule: { run: "test", expect: "pass" }, record: ok }).result).toBe("pass")
    expect(evaluateRun({ rule: { run: "test", expect: "fail" }, record: ok }).result).toBe("fail")
    const bad = await executeCommand({ worktree, command: "false" })
    expect(evaluateRun({ rule: { run: "test", expect: "fail" }, record: bad }).result).toBe("pass")
  })

  test("expect with an integer exit code matches exactly", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "exit 3" })
    expect(record.exitCode).toBe(3)
    expect(evaluateRun({ rule: { run: "test", expect: 3 }, record }).result).toBe("pass")
    expect(evaluateRun({ rule: { run: "test", expect: 4 }, record }).result).toBe("fail")
  })

  test("output_matches runs against the full output alongside the exit check", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "echo AssertionError: expected 1; exit 1" })
    expect(
      evaluateRun({ rule: { run: "test", expect: "fail", output_matches: "AssertionError" }, record }).result,
    ).toBe("pass")
    expect(
      evaluateRun({ rule: { run: "test", expect: "fail", output_matches: "All green" }, record }).result,
    ).toBe("fail")
    expect(
      evaluateRun({ rule: { run: "test", expect: "pass", output_matches: "AssertionError" }, record }).result,
    ).toBe("fail")
  })

  test("output_matches sees past the truncation cut", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    // NEEDLE sits past the 64 KiB cut: a truncate-then-match engine fails.
    const record = await executeCommand({ worktree, command: "head -c 70000 /dev/zero | tr '\\0' 'A'; echo NEEDLE" })
    expect(record.truncated).toBe(true)
    expect(
      evaluateRun({ rule: { run: "test", expect: "pass", output_matches: "NEEDLE" }, record }).result,
    ).toBe("pass")
  })

  test("output_matches sees stderr: the match runs on combined output", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    // Nothing on stdout: a stdout-only matcher fails.
    const record = await executeCommand({ worktree, command: "echo err-only >&2" })
    expect(record.output).toContain("err-only")
    expect(
      evaluateRun({ rule: { run: "test", expect: "pass", output_matches: "err-only" }, record }).result,
    ).toBe("pass")
  })

  test("a timed-out run fails naming the timeout", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "sleep 30", timeoutMs: 300 })
    const verdict = evaluateRun({ rule: { run: "test", expect: "pass" }, record })
    expect(verdict.result).toBe("fail")
    expect(verdict.detail).toMatch(/timeout/i)
  })

  test("an invalid output_matches regex fails naming it, not throwing", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "true" })
    const verdict = evaluateRun({ rule: { run: "test", expect: "pass", output_matches: "(unclosed" }, record })
    expect(verdict.result).toBe("fail")
    expect(verdict.detail).toMatch(/regex/i)
  })
})

describe("truncation and evidence shape", () => {
  test("over-limit output is cut to the cap, marked, with the result on the full output", async () => {
    const { executeCommand, evaluateRun, RUN_OUTPUT_LIMIT_BYTES } = await import("./run.ts")
    expect(RUN_OUTPUT_LIMIT_BYTES).toBe(64 * 1024)
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "head -c 100000 /dev/zero | tr '\\0' 'A'" })
    expect(record.outputBytes).toBe(100000)
    expect(record.truncated).toBe(true)
    expect(Buffer.byteLength(record.output, "utf8")).toBe(64 * 1024)
    // Result computed on the full output: expect pass still passes.
    expect(evaluateRun({ rule: { run: "test", expect: "pass" }, record }).result).toBe("pass")
  })

  test("under-limit output is kept whole and unmarked", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "echo hello" })
    expect(record.output).toBe("hello\n")
    expect(record.outputBytes).toBe(6)
    expect(record.truncated).toBe(false)
  })

  test("the evidence record is self-contained for correlation", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const worktree = await temporaryDirectory()
    const record = await executeCommand({ worktree, command: "echo hello" })
    const verdict = evaluateRun({ rule: { run: "test", expect: "pass" }, record })
    for (const key of ["command", "exitCode", "durationMs", "output", "truncated"] as const) {
      expect(verdict.evidence[key]).toBeDefined()
    }
    expect(verdict.evidence.command).toBe("echo hello")
  })
})

describe("rule-ID persistence", () => {
  test("run evidence persists keyed by rule ID and reads back", async () => {
    const { executeCommand, evaluateRun } = await import("./run.ts")
    const { persistRuleEvidence } = await import("./transitions.ts")
    const worktree = await temporaryDirectory()
    // No instance needed: the keyed write path creates its parents.
    // A bare temp dir keeps this test about persistence, not setup.
    const instanceId = "2026-12-01T00-00-00Z-ab12"
    const record = await executeCommand({ worktree, command: "echo hi" })
    const verdict = evaluateRun({ rule: { run: "test", expect: "pass" }, record })
    await persistRuleEvidence({
      worktree,
      instanceId,
      requestId: "req-runpersist",
      id: "red -> green#1",
      record: { kind: "rule", primitive: "run", result: verdict.result, evidence: verdict.evidence },
    })
    const back = JSON.parse(
      await readFile(
        join(worktree, ".opencode", "workflow-state", "instances", instanceId, "transitions", "req-runpersist", "rules", "red-green-1.json"),
        "utf8",
      ),
    )
    expect(back.evidence.exitCode).toBe(0)
    expect(back.evidence.output).toBe("hi\n")
    expect(back.evidence.truncated).toBe(false)
  })
})

describe("touched files (Amendment A24)", () => {
  // Amendment A24 (increment 10): executeCommand snapshots the
  // tree before and after the spawn and records content-hash
  // differences as touched. Created, modified, and deleted files
  // count; an identical rewrite does not (same bytes, not a touch).
  // The opt-in overlap check consumes this record; the check itself
  // lives in wiring.ts (verifyRunOverlap) and the rule option in
  // transitions.ts (A25).
  async function gitWorktree(): Promise<string> {
    const worktree = await temporaryDirectory()
    await writeFile(join(worktree, "keep.txt"), "keep\n")
    await writeFile(join(worktree, "change.txt"), "before\n")
    await writeFile(join(worktree, "gone.txt"), "gone\n")
    const proc = Bun.spawnSync(["git", "init"], { cwd: worktree })
    if (proc.exitCode !== 0) throw new Error("git init failed")
    const add = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "add", "-A"], { cwd: worktree })
    if (add.exitCode !== 0) throw new Error("git add failed")
    const commit = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-m", "init"], { cwd: worktree })
    if (commit.exitCode !== 0) throw new Error("git commit failed")
    return worktree
  }

  test("created, modified, and deleted files are all touched", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await gitWorktree()
    const record = await executeCommand({
      worktree,
      command: "echo new > created.txt && echo after > change.txt && rm gone.txt",
      timeoutMs: 10_000,
    })
    expect(record.exitCode).toBe(0)
    expect(record.touched.sort()).toEqual(["change.txt", "created.txt", "gone.txt"])
  })

  test("an identical rewrite is not a touch", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await gitWorktree()
    const record = await executeCommand({ worktree, command: "printf 'before\\n' > change.txt", timeoutMs: 10_000 })
    expect(record.exitCode).toBe(0)
    expect(record.touched).toEqual([])
  })

  test("a read-only run touches nothing", async () => {
    const { executeCommand } = await import("./run.ts")
    const worktree = await gitWorktree()
    const record = await executeCommand({ worktree, command: "cat keep.txt", timeoutMs: 10_000 })
    expect(record.exitCode).toBe(0)
    expect(record.touched).toEqual([])
  })
})
