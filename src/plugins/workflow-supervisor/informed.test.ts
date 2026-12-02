// Phase 4, Increment 6 — Informed advisory. RED suite written against
// docs/phase-ratchet/workflow-supervisor-phase-4-plan.md (Increment 6)
// and workflow-supervisor-phase-4.md §9, adopting the companion mode
// table (workflow-format.md §7) as overridden by the contract's §10
// authority: clean no-approval transitions advance on recorded
// results; pending is for failed checks and declared approval rules.
// Marker discipline per §9: exact marker from a contracted emitter
// flips state; echoes suppressed; malformed treated as absent.
//
// Deliberate decisions, stated for the gate:
// - Same evaluation code, not a parallel path: evaluateTransition
//   gains an optional `enforced` input (default true — locked A11
//   behavior byte-identical). With enforced:false every check is
//   annotated; validation failures stay denied (malformed requests
//   are not enforcement). Outcome follows contract §10's authority,
//   not the companion's pending-everything rule: denied on
//   validation failure; pending when a check fails or the transition
//   declares approval (needs judgment or a grant); deferred while
//   evaluation is incomplete; granted only for the clean
//   no-approval case, which advances on recorded results.
// - The tolerant legacy parsers (verdictOf, hasFindings, the repeat
//   and severity matchers) are locked and untouched. The contracted
//   marker table is a NEW additive module for the forward rule;
//   swapping live paths onto it is increment 10's wiring, disclosed
//   here, not smuggled in.
// - Echoes are defined mechanically: fenced code blocks and
//   quote-prefixed lines are stripped before contracted matching, so
//   a marker the reviewer quotes from evidence never flips state.
//   Emitter binding is by explicit input: an exact marker from a
//   non-contracted emitter is absent, never an error.
// - The stage rubric rides the envelope as {stage, description};
//   contract-only mode (no definition) sends no rubric. The
//   Verified-rules line already exists in the envelope; this
//   increment pins its presence and absence.
//
// 19 tests: 15 pin new behavior on the missing ./markers.ts module
// or the missing `enforced`/`stageRubric` surfaces (9 + 5 + 1);
// 4 are regression guards green on the current tree (validation
// still denies with enforced:false; contract-only envelope has no
// Stage lines; the verified-rules line renders when given and stays
// absent when not). No implementation exists for any new surface.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

async function git(dir: string, ...args: string[]): Promise<void> {
  const proc = Bun.spawnSync(["git", ...args], { cwd: dir })
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`)
}

const GIT_IDENTITY = ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]

async function gitWorktree(): Promise<string> {
  const worktree = await temporaryDirectory()
  await writeFile(join(worktree, "a.txt"), "alpha\n")
  await mkdir(join(worktree, "test"), { recursive: true })
  await writeFile(join(worktree, "test", "a.test.ts"), "test one\n")
  await git(worktree, "init")
  await git(worktree, "add", "-A")
  await git(worktree, ...GIT_IDENTITY, "commit", "-m", "init")
  return worktree
}

function simpleFlow(): Record<string, any> {
  return {
    format: 1,
    name: "simple",
    description: "Two stages, deterministic rules only, no locks.",
    roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
    initial: "red",
    stages: {
      red: { description: "Write tests.", next: ["green"] },
      green: { description: "Make them pass.", terminal: true },
    },
    scope: {
      red: { write: ["tests", "docs"] },
      green: { write: ["impl"] },
    },
    transitions: {
      "red -> green": [{ changed: "tests" }],
    },
    locks: [],
  }
}

async function startSimple(worktree: string): Promise<{ instanceId: string; resolved: any }> {
  const { resolveDefinition } = await import("./definition.ts")
  const { startInstance } = await import("./instances.ts")
  await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
  await writeFile(join(worktree, ".opencode", "workflows", "simple.jsonc"), JSON.stringify(simpleFlow()))
  const resolved = await resolveDefinition({ name: "simple", worktree, mode: "enforce" })
  const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
  return { instanceId, resolved }
}

function policyFor(paths: Record<string, string[]>): any {
  return { paths, commands: { test: "bun test" } }
}

function envelopeBase(): any {
  return {
    evidencePath: "evidence.json",
    eventsPath: "events.json",
    provenance: { sessionId: "ses_x", trigger: "execution", capturedAt: "2026-12-01T00:00:00Z" },
  }
}

describe("informed evaluation", () => {
  test("a clean transition with no approval rule advances: outcome granted, checks unenforced", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startSimple(worktree)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-informed-pass",
      enforced: false,
    })
    // Contract §10 over the companion's pending rule: a clean
    // no-approval transition advances on recorded results; the user
    // is summoned only for judgment, failure, and waiver.
    expect(result.outcome).toBe("granted")
    expect(result.checks.length).toBeGreaterThan(0)
    expect(result.checks.every((check: any) => check.enforced === false)).toBe(true)
    const record = JSON.parse(
      await readFile(
        join(worktree, ".opencode", "workflow-state", "instances", instanceId, "transitions", "req-informed-pass", "transition.json"),
        "utf8",
      ),
    )
    expect(record.outcome).toBe("granted")
    expect(record.checks.every((check: any) => check.enforced === false)).toBe(true)
  })

  test("an approval rule routes to pending even when every check passes", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow()
    flow.name = "with-approval"
    flow.transitions = { "red -> green": [{ changed: "tests" }, { approval: "user" }] }
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    await writeFile(join(worktree, ".opencode", "workflows", "with-approval.jsonc"), JSON.stringify(flow))
    const resolved = await resolveDefinition({ name: "with-approval", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-informed-approval",
      enforced: false,
    })
    // The deterministic check passes; the grant itself is the user's.
    // The approval check cannot execute internally (increment 7 owns
    // the grant surface), but the declared rule — not the missing
    // mechanism — is what routes to pending.
    expect(result.outcome).toBe("pending")
    expect(result.checks.find((check: any) => check.id === "red -> green#1").result).toBe("pass")
    const approval = result.checks.find((check: any) => check.primitive === "approval")
    expect(approval.enforced).toBe(false)
  })

  test("a failing rule is recorded, not denied: outcome pending with the failure named", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startSimple(worktree)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-informed-fail",
      enforced: false,
    })
    expect(result.outcome).toBe("pending")
    const failed = result.checks.filter((check: any) => check.result === "fail")
    expect(failed.length).toBeGreaterThan(0)
    expect(failed.every((check: any) => check.enforced === false)).toBe(true)
  })

  test("a scope violation is recorded with evidence and the outcome stays pending", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startSimple(worktree)
    await mkdir(join(worktree, "src"), { recursive: true })
    await writeFile(join(worktree, "src", "b.ts"), "export two\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-informed-scope",
      enforced: false,
    })
    const scope = result.checks.find((check: any) => check.id === "red -> green#scope")
    expect(scope.result).toBe("fail")
    expect(scope.enforced).toBe(false)
    expect(scope.detail).toMatch(/src\/b\.ts/)
    expect(result.outcome).toBe("pending")
    const evidence = JSON.parse(
      await readFile(
        join(worktree, ".opencode", "workflow-state", "instances", instanceId, "transitions", "req-informed-scope", "rules", "red-green-scope.json"),
        "utf8",
      ),
    )
    expect(evidence.result).toBe("fail")
    expect(evidence.enforced).toBe(false)
  })

  test("a validation failure in informed mode stays denied with nothing written", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startSimple(worktree)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "nowhere",
      events: [],
      requestId: "req-informed-bad",
      enforced: false,
    })
    expect(result.outcome).toBe("denied")
    expect(result.reason).toMatch(/nowhere/)
  })

  test("deferred stays deferred: unexecutable rules are not forced by informed mode", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow()
    flow.name = "with-review"
    flow.transitions = { "red -> green": [{ changed: "tests" }, { review: "Looks right." }] }
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    await writeFile(join(worktree, ".opencode", "workflows", "with-review.jsonc"), JSON.stringify(flow))
    const resolved = await resolveDefinition({ name: "with-review", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-informed-deferred",
      enforced: false,
    })
    expect(result.outcome).toBe("deferred")
    const review = result.checks.find((check: any) => check.primitive === "review")
    expect(review.result).toBe("deferred")
    expect(review.enforced).toBe(false)
  })
})

describe("envelope rubric and verified rules", () => {
  test("a stage rubric renders stage and description lines", async () => {
    const { envelope } = await import("./reviewer.ts")
    const text = envelope({ ...envelopeBase(), stageRubric: { stage: "red", description: "Write failing tests first." } })
    expect(text).toContain("Stage: red")
    expect(text).toContain("Stage rubric: Write failing tests first.")
  })

  test("no rubric sends no stage lines: contract-only mode", async () => {
    const { envelope } = await import("./reviewer.ts")
    const text = envelope(envelopeBase())
    expect(text).not.toContain("Stage rubric:")
    expect(text).not.toMatch(/^Stage: /m)
  })

  test("verified rules render as the mechanical list", async () => {
    const { envelope } = await import("./reviewer.ts")
    const text = envelope({ ...envelopeBase(), verifiedRules: ["red -> green#1: pass", "red -> green#scope: pass"] })
    expect(text).toContain("Verified rules: red -> green#1: pass, red -> green#scope: pass")
  })

  test("regression guard: absent verified rules render no line", async () => {
    const { envelope } = await import("./reviewer.ts")
    const text = envelope(envelopeBase())
    expect(text).not.toContain("Verified rules:")
  })
})

describe("contracted markers", () => {
  test("an exact verdict marker from the reviewer flips", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(parseMarker({ emitter: "reviewer", marker: "verdict", text: "Verdict: CONCERNS" })).toBe("CONCERNS")
  })

  test("a lowercase value is malformed: absent, never guessed", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(parseMarker({ emitter: "reviewer", marker: "verdict", text: "Verdict: concerns" })).toBeNull()
  })

  test("a space before the colon is malformed: absent", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(parseMarker({ emitter: "reviewer", marker: "verdict", text: "Verdict : CONCERNS" })).toBeNull()
  })

  test("an exact marker from a non-contracted emitter is absent", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(parseMarker({ emitter: "builder", marker: "verdict", text: "Verdict: CONCERNS" })).toBeNull()
  })

  test("a marker inside a fenced block is an echo: suppressed", async () => {
    const { parseMarker } = await import("./markers.ts")
    const text = ["Some analysis:", "```", "Verdict: CONCERNS", "```", "No findings."].join("\n")
    expect(parseMarker({ emitter: "reviewer", marker: "verdict", text })).toBeNull()
  })

  test("a marker inside quote lines is an echo: suppressed", async () => {
    const { parseMarker } = await import("./markers.ts")
    // Without quote-stripping the substring is present and would flip;
    // anchored verdict lines never match through a `>` prefix either way.
    const text = ["> previously steered, still unresolved", "All findings are new."].join("\n")
    expect(parseMarker({ emitter: "reviewer", marker: "repeat", text })).toBeNull()
  })

  test("the exact repeat phrase from the reviewer flips", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(
      parseMarker({ emitter: "reviewer", marker: "repeat", text: "Finding 1 (previously steered, still unresolved): x" }),
    ).toBe("repeat")
  })

  test("the repeat phrase from a non-contracted emitter is absent", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(
      parseMarker({ emitter: "builder", marker: "repeat", text: "previously steered, still unresolved" }),
    ).toBeNull()
  })

  test("an undeclared marker name is absent", async () => {
    const { parseMarker } = await import("./markers.ts")
    expect(parseMarker({ emitter: "reviewer", marker: "banana" as any, text: "Verdict: CONCERNS" })).toBeNull()
  })
})
