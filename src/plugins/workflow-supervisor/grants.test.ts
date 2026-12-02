// Phase 4, Increment 7 — Review and approval primitives, approval
// half. RED suite written against docs/phase-ratchet/workflow-
// supervisor-phase-4-plan.md (Increment 7) and workflow-supervisor-
// phase-4.md §10 (approval), adopting the authority split, the
// user-only grant surface, the narrow waiver (n), and clean
// auto-advance as the deliberate divergence it is.
//
// Deliberate decisions, stated for the gate:
// - The grant source is the user-only command path, pinned as the
//   constant USER_GRANT_SOURCE. Anything else — builder chat text
//   (including a literal "Approved and committed" typed by a builder),
//   subagent reports, scheduled prompts, other sessions — is rejected
//   naming the source. The command itself is increment 10/11 wiring;
//   the source check and ledger record are this increment.
// - `recordGrant` is deliberately dumb: source check, then record.
//   It does not validate the edge — a grant for a nonexistent edge
//   simply never matches at satisfaction time, which is harmless.
//   Smart matching lives in `isGrantSatisfied`, which binds the
//   exact (instanceId, from, to) triple.
// - Grants are existence-checked, not consumed: a matching unused
//   grant satisfies every later request for the same triple.
//   Consumption lifecycle is increment 10's wiring decision,
//   disclosed here, not smuggled in.
// - The narrow waiver (n) permits only reviewer-failure denials:
//   every failing check must carry evidence.reviewerFailure of
//   error, timeout, or unparseable. One deterministic failure, one
//   adverse review verdict, or a non-user waiver source denies and
//   names the blocker. A permitted waiver lands as a ledger record
//   with the failed rule IDs — the audit trail the companion
//   requires.
// - Clean auto-advance is a satisfaction outcome, not a bypass:
//   with no approval rule declared, satisfaction holds without any
//   grant record. The divergence is pinned by the no-approval test,
//   not by prose.
//
// 13 tests, all pinning new behavior on the missing ./grants.ts
// module (grant recording/satisfaction) and the missing
// narrow-waiver evaluation. No implementation exists for any of them.

import { afterEach, describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

async function ledgerLines(worktree: string): Promise<any[]> {
  const raw = await readFile(join(worktree, ".opencode", "workflow-state", "ledger.jsonl"), "utf8")
  return raw
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line))
}

describe("recordGrant", () => {
  test("a grant through the user-only source lands as a ledger record with its source", async () => {
    const { recordGrant, USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const grant = await recordGrant({ worktree, instanceId: "2026-12-01T00-00-00Z-ab12", from: "red", to: "green", source: USER_GRANT_SOURCE })
    expect(grant.instanceId).toBe("2026-12-01T00-00-00Z-ab12")
    const entries = await ledgerLines(worktree)
    const recorded = entries[entries.length - 1]
    expect(recorded.kind).toBe("grant")
    expect(recorded.instanceId).toBe("2026-12-01T00-00-00Z-ab12")
    expect(recorded.from).toBe("red")
    expect(recorded.to).toBe("green")
    expect(recorded.source).toBe(USER_GRANT_SOURCE)
  })

  test("builder chat text never satisfies approval, even worded as approval", async () => {
    const { recordGrant } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    await expect(
      recordGrant({ worktree, instanceId: "x", from: "red", to: "green", source: "builder-chat: Approved and committed." }),
    ).rejects.toThrow(/builder-chat/)
  })

  test("subagent and scheduled sources are rejected naming the source", async () => {
    const { recordGrant } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    await expect(
      recordGrant({ worktree, instanceId: "x", from: "red", to: "green", source: "subagent-report" }),
    ).rejects.toThrow(/subagent-report/)
    await expect(
      recordGrant({ worktree, instanceId: "x", from: "red", to: "green", source: "scheduled-prompt" }),
    ).rejects.toThrow(/scheduled-prompt/)
  })
})

describe("isGrantSatisfied", () => {
  const rulesWithApproval = [{ approval: "user" }]
  const rulesWithout = [{ run: "test", expect: "pass" }]

  test("no approval rule declared: satisfied with no grant record", async () => {
    const { isGrantSatisfied } = await import("./grants.ts")
    expect(
      isGrantSatisfied({ rules: rulesWithout, instanceId: "i1", from: "red", to: "green", grants: [] }).satisfied,
    ).toBe(true)
  })

  test("approval declared with a matching grant: satisfied", async () => {
    const { isGrantSatisfied } = await import("./grants.ts")
    const grants = [{ kind: "grant", instanceId: "i1", from: "red", to: "green", at: "2026-12-01T00:00:00Z", source: "user-command" }]
    expect(
      isGrantSatisfied({ rules: rulesWithApproval, instanceId: "i1", from: "red", to: "green", grants }).satisfied,
    ).toBe(true)
  })

  test("a grant for another transition never satisfies", async () => {
    const { isGrantSatisfied } = await import("./grants.ts")
    const grants = [{ kind: "grant", instanceId: "i1", from: "green", to: "refactor", at: "2026-12-01T00:00:00Z", source: "user-command" }]
    const verdict = isGrantSatisfied({ rules: rulesWithApproval, instanceId: "i1", from: "red", to: "green", grants })
    expect(verdict.satisfied).toBe(false)
    expect(verdict.reason).toMatch(/red -> green/)
  })

  test("a grant for another instance never satisfies", async () => {
    const { isGrantSatisfied } = await import("./grants.ts")
    const grants = [{ kind: "grant", instanceId: "other", from: "red", to: "green", at: "2026-12-01T00:00:00Z", source: "user-command" }]
    const verdict = isGrantSatisfied({ rules: rulesWithApproval, instanceId: "i1", from: "red", to: "green", grants })
    expect(verdict.satisfied).toBe(false)
    expect(verdict.reason).toMatch(/i1/)
  })

  test("approval declared with no grant: unsatisfied, named", async () => {
    const { isGrantSatisfied } = await import("./grants.ts")
    const verdict = isGrantSatisfied({ rules: rulesWithApproval, instanceId: "i1", from: "red", to: "green", grants: [] })
    expect(verdict.satisfied).toBe(false)
    expect(verdict.reason).toMatch(/approval/)
  })
})

describe("narrow waiver", () => {
  test("only reviewer-failures: permitted with the failed rule IDs recorded", async () => {
    const { evaluateOverride, USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const checks = [
      { id: "red -> green#1", kind: "rule", primitive: "changed", result: "pass", enforced: true },
      { id: "red -> green#2", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { reviewerFailure: "timeout" } },
      { id: "red -> green#3", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { reviewerFailure: "unparseable" } },
    ]
    const verdict = await evaluateOverride({ worktree, checks, waiver: { source: USER_GRANT_SOURCE } })
    expect(verdict.permitted).toBe(true)
    expect(verdict.override?.ruleIds).toEqual(["red -> green#2", "red -> green#3"])
    const entries = await ledgerLines(worktree)
    const recorded = entries[entries.length - 1]
    expect(recorded.kind).toBe("override")
    expect(recorded.ruleIds).toEqual(["red -> green#2", "red -> green#3"])
    expect(recorded.source).toBe(USER_GRANT_SOURCE)
  })

  test("a deterministic failure denies and names it", async () => {
    const { evaluateOverride, USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const checks = [
      { id: "red -> green#1", kind: "rule", primitive: "run", result: "fail", enforced: true, evidence: { exitCode: 1 } },
      { id: "red -> green#2", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { reviewerFailure: "timeout" } },
    ]
    const verdict = await evaluateOverride({ worktree, checks, waiver: { source: USER_GRANT_SOURCE } })
    expect(verdict.permitted).toBe(false)
    expect(verdict.reason).toMatch(/red -> green#1/)
  })

  test("an adverse review verdict denies: not a reviewer failure", async () => {
    const { evaluateOverride, USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const checks = [
      { id: "red -> green#1", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { verdict: "CONCERNS" } },
    ]
    const verdict = await evaluateOverride({ worktree, checks, waiver: { source: USER_GRANT_SOURCE } })
    expect(verdict.permitted).toBe(false)
    expect(verdict.reason).toMatch(/red -> green#1/)
  })

  test("a non-user waiver source denies", async () => {
    const { evaluateOverride } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const checks = [
      { id: "red -> green#1", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { reviewerFailure: "error" } },
    ]
    const verdict = await evaluateOverride({ worktree, checks, waiver: { source: "builder-chat: just waive it" } })
    expect(verdict.permitted).toBe(false)
    expect(verdict.reason).toMatch(/builder-chat/)
  })

  test("an unparseable reviewer failure is waivable", async () => {
    const { evaluateOverride, USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    const checks = [
      { id: "red -> green#1", kind: "rule", primitive: "changed", result: "pass", enforced: true },
      { id: "red -> green#2", kind: "rule", primitive: "review", result: "fail", enforced: true, evidence: { reviewerFailure: "unparseable" } },
    ]
    const verdict = await evaluateOverride({ worktree, checks, waiver: { source: USER_GRANT_SOURCE } })
    expect(verdict.permitted).toBe(true)
    expect(verdict.override?.ruleIds).toEqual(["red -> green#2"])
  })
})
