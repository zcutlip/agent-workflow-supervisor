// Phase 4 RED suite, part 2 — transitions, rules, locks, write log.
// Written RED against docs/phase-ratchet/workflow-supervisor-phase-4.md
// (§§6-11, 15-16): 16 tests pinning new behavior on missing surfaces
// (transition.ts, rules.ts, run.ts, locks.ts, writelog.ts) plus one
// new-behavior assertion on the existing reviewer envelope. No
// implementation modules touched.

import { describe, expect, test } from "bun:test"
import { cleanupTemporaryDirectories } from "./contract-support.ts"
import { afterEach } from "bun:test"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

function passEvidence(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    changed: { pass: true },
    diffBudget: { pass: true },
    artifact: { pass: true },
    committed: { pass: true },
    writtenBefore: { pass: true },
    ...overrides,
  }
}

describe("transition evaluation order", () => {
  test("every deterministic rule runs and every failure is recorded", async () => {
    const { evaluateTransition } = await import("./transition.ts")
    const reviewed: string[] = []
    const result = await evaluateTransition({
      instance: { stage: "red", cycle: 2 },
      target: "green",
      evidence: passEvidence({ changed: { pass: false, detail: "impl moved during RED" } }),
      reviewer: async () => {
        reviewed.push("called")
        return { verdict: "SUPPORTS_TRANSITION" }
      },
    })
    expect(result.verdict).toBe("CONCERNS")
    expect(result.ruleResults.changed.pass).toBe(false)
    expect(result.ruleResults.diffBudget.pass).toBe(true)
    expect(reviewed).toEqual([])
  })

  test("review is skipped unless scope, locks, and every deterministic rule passed", async () => {
    const { evaluateTransition } = await import("./transition.ts")
    const reviewed: string[] = []
    const clean = await evaluateTransition({
      instance: { stage: "red", cycle: 2 },
      target: "green",
      evidence: passEvidence(),
      reviewer: async () => {
        reviewed.push("called")
        return { verdict: "SUPPORTS_TRANSITION" }
      },
    })
    expect(clean.reviewed).toBe(true)
    expect(reviewed).toEqual(["called"])
    const scopedOut = await evaluateTransition({
      instance: { stage: "red", cycle: 2 },
      target: "green",
      evidence: passEvidence(),
      scope: { pass: false, detail: "out of scope" },
      reviewer: async () => {
        reviewed.push("called-twice")
        return { verdict: "SUPPORTS_TRANSITION" }
      },
    })
    expect(scopedOut.reviewed).toBe(false)
    expect(reviewed).toEqual(["called"])
  })

  test("approval is optional per transition: clean without a rule advances, a rule needs a user grant", async () => {
    const { approvalSatisfied } = await import("./transition.ts")
    expect(approvalSatisfied(undefined, [])).toBe(true)
    expect(approvalSatisfied({ approval: "user" }, [])).toBe(false)
    expect(approvalSatisfied({ approval: "user" }, [{ source: "tui", transition: "red:green" }])).toBe(true)
  })

  test("a builder-originated grant never satisfies approval", async () => {
    const { approvalSatisfied } = await import("./transition.ts")
    expect(
      approvalSatisfied({ approval: "user" }, [{ source: "builder-message", transition: "red:green" }]),
    ).toBe(false)
  })
})

describe("deterministic rules", () => {
  test("changed counts only files written in the current cycle", async () => {
    const { evaluateChanged } = await import("./rules.ts")
    const result = evaluateChanged({
      roleFiles: ["src/core/a.ts", "src/core/b.ts"],
      cycleFiles: ["src/core/b.ts"],
    })
    expect(result.pass).toBe(true)
    expect(result.files).toEqual(["src/core/b.ts"])
    const quiet = evaluateChanged({ roleFiles: ["src/core/a.ts"], cycleFiles: ["src/core/b.ts"] })
    expect(quiet.pass).toBe(false)
  })

  test("diff_budget is measured since stage entry and reports numbers", async () => {
    const { evaluateDiffBudget } = await import("./rules.ts")
    const over = evaluateDiffBudget({ files: 9, lines: 400, limits: { files: 5, lines: 300 } })
    expect(over.pass).toBe(false)
    expect(over.files).toBe(9)
    const under = evaluateDiffBudget({ files: 2, lines: 40, limits: { files: 5, lines: 300 } })
    expect(under.pass).toBe(true)
  })

  test("artifact checks the file as it stands, never a diff", async () => {
    const { evaluateArtifact } = await import("./rules.ts")
    expect(evaluateArtifact({ exists: true, sections: ["## Usage"] }).pass).toBe(true)
    expect(evaluateArtifact({ exists: false, sections: [] }).pass).toBe(false)
  })

  test("committed requires tracked, identical, and nothing untracked or modified", async () => {
    const { evaluateCommitted } = await import("./rules.ts")
    expect(evaluateCommitted({ tracked: true, identical: true, untracked: [], modified: [] }).pass).toBe(true)
    expect(evaluateCommitted({ tracked: true, identical: true, untracked: ["scratch.ts"], modified: [] }).pass).toBe(
      false,
    )
  })

  test("written_before grades observed order and unknown for unobserved paths", async () => {
    const { gradeWrittenBefore } = await import("./rules.ts")
    expect(gradeWrittenBefore({ order: ["test/x.test.ts", "src/x.ts"] }).result).toBe("pass")
    expect(gradeWrittenBefore({ order: ["src/x.ts", "test/x.test.ts"] }).result).toBe("fail")
  })

  test("unobserved chronology is unknown below enforce and denied in enforce", async () => {
    const { gradeWrittenBefore } = await import("./rules.ts")
    expect(gradeWrittenBefore({ order: null, mode: "advisory" }).result).toBe("unknown")
    expect(gradeWrittenBefore({ order: null, mode: "enforce" }).result).toBe("deny")
  })
})

describe("run evidence", () => {
  test("a plugin run persists exit, duration, and output keyed by rule ID with truncation marked", async () => {
    const { buildRunEvidence } = await import("./run.ts")
    const evidence = buildRunEvidence({
      ruleID: "step#0",
      exit: 0,
      durationMs: 4100,
      output: "x".repeat(3000),
      outputLimit: 1000,
    })
    expect(evidence.ruleID).toBe("step#0")
    expect(evidence.exit).toBe(0)
    expect(evidence.truncated).toBe(true)
    expect(evidence.output.length).toBeLessThanOrEqual(1000)
  })

  test("first-hand plugin execution is authoritative; builder claims need an exit-0 in task history", async () => {
    const { runAuthoritative } = await import("./run.ts")
    expect(runAuthoritative({ source: "plugin", exit: 1 }).verdict).toBe("fail")
    expect(runAuthoritative({ source: "plugin", exit: 0 }).verdict).toBe("pass")
    expect(runAuthoritative({ source: "builder-claim", exit: 0, exitWitnessed: false }).verdict).toBe(
      "insufficient",
    )
    expect(runAuthoritative({ source: "builder-claim", exit: 0, exitWitnessed: true }).verdict).toBe("pass")
  })
})

describe("locks and the write log", () => {
  test("a lock verifies against its own manifest, not the stage snapshot", async () => {
    const { lockManifest, verifyLocks } = await import("./locks.ts")
    const manifest = lockManifest([{ path: "src/core/a.ts", sha256: "aaa" }])
    expect(verifyLocks(manifest, [{ path: "src/core/a.ts", sha256: "aaa" }]).pass).toBe(true)
    const changed = verifyLocks(manifest, [{ path: "src/core/a.ts", sha256: "bbb" }])
    expect(changed.pass).toBe(false)
    expect(changed.violations[0]).toMatch(/src\/core\/a\.ts/)
    const added = verifyLocks(manifest, [
      { path: "src/core/a.ts", sha256: "aaa" },
      { path: "src/core/b.ts", sha256: "ccc" },
    ])
    expect(added.pass).toBe(false)
  })

  test("amending a locked test without authorization is denied; authorized reopen resets to RED entry", async () => {
    const { reopenLock } = await import("./locks.ts")
    await expect(reopenLock({ manifest: {}, authorized: false })).rejects.toThrow()
    const reopened = await reopenLock({ manifest: {}, authorized: true, scope: ["test/core/a.test.ts"] })
    expect(reopened.stageReset).toBe("red-entry")
    expect(reopened.requiresRedEvidence).toBe(true)
    expect(reopened.replacementManifest).toBeDefined()
  })

  test("the write log orders first writes and chains entries", async () => {
    const { appendWrite, firstWriteOrder } = await import("./writelog.ts")
    const log: any[] = []
    appendWrite(log, { path: "test/x.test.ts", sessionID: "ses_a", time: 100 })
    appendWrite(log, { path: "src/x.ts", sessionID: "ses_a", time: 200 })
    expect(firstWriteOrder(log, ["test/x.test.ts"], ["src/x.ts"])).toBe("first-before-then")
    expect(log[1].prevHash).toBe(log[0].hash)
  })

  test("the reviewer envelope lists mechanically verified rules", async () => {
    const { envelope } = await import("./reviewer.ts")
    const text = envelope({
      evidencePath: "/project/A/.opencode/workflow-state/checkpoints/cp-1/evidence.json",
      eventsPath: "/project/A/.opencode/workflow-state/checkpoints/cp-1/events.json",
      provenance: { trigger: "explicit", sessionID: "ses_observed" },
      verifiedRules: ["changed:pass", "run:pass"],
    } as any)
    expect(text).toContain("changed:pass")
    expect(text).toContain("run:pass")
  })
})
