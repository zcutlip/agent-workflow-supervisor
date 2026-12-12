// Phase 4, Increment 10 — Core runtime wiring. RED suite written
// against docs/phase-ratchet/workflow-supervisor-phase-4-plan.md
// (Increment 10), contract §12 + §15 step 10, and the deferred
// opt-in overlap check (contract §8). This is the integration
// seam: pure wiring decisions plus the request/advance/consume
// flows over real instances, real state, and the real engine — no
// server, no ctx, no fakes beyond the event inputs the wiring
// itself takes. Host-coupled registrations (the workflow_transition
// tool, the user-only grant command, the observer's calls into
// these functions, hook subscription) are implementation verified
// live per the done-criterion, not pinned here.
//
// Deliberate decisions, stated for the gate:
// - Instance tracking is the worktree's current instance: one
//   active instance per worktree by construction (start refuses
//   while active), so turn routing needs no per-session map. Ended
//   or absent current resolves null (nothing to log, no routing);
//   requestTransition rejects ended explicitly (a gate on a dead
//   instance is a caller error, not a silent pass).
// - `driven` defaults to agent everywhere it is absent (current
//   behavior preserved); unknown stages default agent (fail-open
//   to reviews, never silent). The default lives in one function
//   (stageDriven), never scattered.
// - The write-logging decision is mechanical: edit/write record,
//   shell classifies through the real classifier, everything else
//   is ignored. Subagent attribution comes from the caller, which
//   knows the parent map; the decision takes it as input.
// - requestTransition advances only on granted + (no approval or
//   satisfied grant); everything else returns without advancing.
//   Approval-only denial surfaces as awaitingApproval (not a dead
//   end — the user grants next); the pending record carries the
//   tree fingerprint so a changed tree rejects the grant as stale.
// - grantTransition re-checks everything the request established:
//   pending exists, source is the user-only path, edge matches,
//   tree unchanged. No re-evaluation (the pending record IS the
//   evaluation; re-running without the turn's events would invent
//   a new window).
// - The hook decision (isPathWritable) is pinned though no hook
//   API exists on this host yet: the decision is testable, the
//   subscription is a live-verification step. Same split as the
//   classifier before its wiring.
// - Overlap (verifyRunOverlap) is pure: touched vs changed, with
//   vacuous pass on empty changed. Who snapshots around execution
//   is wiring; the run module records touched files (A24).
// - Collab auto-off rides the advance path (episodes injected,
//   real EpisodeState in tests), never a separate step that can
//   be forgotten.
//
// 44 tests: 39 decision/advance/grant/hook/scope/ledger tests plus
// 3 review-runner tests and 2 informed-scope trigger tests — all
// pinning new behavior on the missing ./wiring.ts module (plus
// listGrants from ./grants.ts and evaluateStageScope from
// ./transitions.ts — both missing). No implementation exists.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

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
  await git(worktree, "init")
  await git(worktree, ...GIT_IDENTITY, "add", "-A")
  await git(worktree, ...GIT_IDENTITY, "commit", "-m", "init")
  return worktree
}

function flowFor(name: string, transitions: Record<string, unknown[]>, scope?: Record<string, unknown>): Record<string, any> {
  return {
    format: 1,
    name,
    description: "Wiring fixture.",
    roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
    initial: "red",
    stages: {
      red: { description: "Write.", next: ["green"] },
      green: { description: "Done.", terminal: true },
    },
    scope: scope ?? { red: { write: ["tests", "docs"] }, green: { write: ["impl"] } },
    transitions,
    locks: [],
  }
}

async function writeFlow(worktree: string, name: string, value: Record<string, any>): Promise<void> {
  await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
  await writeFile(join(worktree, ".opencode", "workflows", `${name}.jsonc`), JSON.stringify(value))
}

function policyFor(paths: Record<string, string[]>): any {
  return { paths, commands: { test: "bun test" } }
}

const wideScope = { red: { write: ["tests", "impl", "docs"] }, green: { write: ["impl"] } }

async function startFlow(worktree: string, flow: Record<string, any>): Promise<{ instanceId: string; resolved: any }> {
  const { resolveDefinition } = await import("./definition.ts")
  const { startInstance } = await import("./instances.ts")
  await writeFlow(worktree, flow.name, flow)
  const resolved = await resolveDefinition({ name: flow.name, worktree, mode: "enforce" })
  const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
  return { instanceId, resolved }
}

describe("resolveTurnInstance", () => {
  test("returns the worktree's active instance", async () => {
    const { resolveTurnInstance } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startFlow(worktree, flowFor("ri-active", { "red -> green": [{ changed: "tests" }] }))
    await expect(resolveTurnInstance({ worktree })).resolves.toEqual({ instanceId })
  })

  test("no current instance resolves null, never an error", async () => {
    const { resolveTurnInstance } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    await expect(resolveTurnInstance({ worktree })).resolves.toBeNull()
  })

  test("an ended instance resolves null (supervision stopped with it)", async () => {
    const { resolveTurnInstance } = await import("./wiring.ts")
    const { endInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId } = await startFlow(worktree, flowFor("ri-ended", { "red -> green": [{ changed: "tests" }] }))
    await endInstance({ worktree, instanceId })
    await expect(resolveTurnInstance({ worktree })).resolves.toBeNull()
  })
})

describe("stage-driven routing", () => {
  test("a user-driven stage suppresses automatics in every episode", async () => {
    const { stageSuppressesAutomatics } = await import("./wiring.ts")
    const definition = { stages: { shape: { driven: "user", next: ["build"] }, build: { terminal: true } } }
    for (const episode of ["delegate", "collab"] as const) {
      const verdict = stageSuppressesAutomatics({ definition, stage: "shape", episodeMode: episode })
      expect(verdict).toMatchObject({ suppress: true })
      expect(verdict.reason).toMatch(/user-driven|driven: user/i)
    }
  })

  test("an agent-driven stage follows the episode", async () => {
    const { stageSuppressesAutomatics } = await import("./wiring.ts")
    const definition = { stages: { build: { driven: "agent", terminal: true } } }
    expect(stageSuppressesAutomatics({ definition, stage: "build", episodeMode: "delegate" }).suppress).toBe(false)
    expect(stageSuppressesAutomatics({ definition, stage: "build", episodeMode: "collab" }).suppress).toBe(true)
  })

  test("absent driven defaults to agent (current behavior preserved)", async () => {
    const { stageDriven, stageSuppressesAutomatics } = await import("./wiring.ts")
    const definition = { stages: { build: { terminal: true } } }
    expect(stageDriven({ definition, stage: "build" })).toBe("agent")
    expect(stageSuppressesAutomatics({ definition, stage: "build", episodeMode: "delegate" }).suppress).toBe(false)
  })

  test("an unknown stage defaults agent (fail-open to reviews, never silent)", async () => {
    const { stageDriven } = await import("./wiring.ts")
    expect(stageDriven({ definition: { stages: {} }, stage: "atlantis" })).toBe("agent")
  })
})

describe("decideWriteLogging", () => {
  test("edit records with the worktree-relative path", async () => {
    const { decideWriteLogging } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    const verdict = await decideWriteLogging({ worktree, tool: "edit", path: join(worktree, "src", "a.ts") })
    expect(verdict).toEqual({ action: "record-write", path: "src/a.ts" })
  })

  test("write records the same way", async () => {
    const { decideWriteLogging } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    const verdict = await decideWriteLogging({ worktree, tool: "write", path: join(worktree, "test", "b.test.ts") })
    expect(verdict).toEqual({ action: "record-write", path: "test/b.test.ts" })
  })

  test("shell classifies through the real classifier", async () => {
    const { decideWriteLogging } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    expect(await decideWriteLogging({ worktree, tool: "shell", command: "echo hi > out.txt" })).toEqual({
      action: "classify-shell",
      command: "echo hi > out.txt",
      mayWrite: true,
      paths: ["out.txt"],
    })
    expect(await decideWriteLogging({ worktree, tool: "shell", command: "git status --short" })).toMatchObject({
      action: "classify-shell",
      mayWrite: false,
      paths: [],
    })
  })

  test("every other tool is ignored", async () => {
    const { decideWriteLogging } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    for (const tool of ["read", "grep", "glob", "subagent"]) {
      await expect(decideWriteLogging({ worktree, tool, path: join(worktree, "src", "a.ts") })).resolves.toEqual({ action: "ignore" })
    }
  })
})

describe("verifyRunOverlap", () => {
  // A28: verifyRunOverlap is imported from run.ts, its real home;
  // the wiring re-export was test-only scaffolding and is gone.
  test("a run touching a changed file overlaps", async () => {
    const { verifyRunOverlap } = await import("./run.ts")
    expect(verifyRunOverlap({ touchedFiles: ["src/a.ts", "src/b.ts"], changedPaths: ["src/a.ts"] })).toMatchObject({ overlap: true })
  })

  test("a run touching nothing changed does not overlap, naming the gap", async () => {
    const { verifyRunOverlap } = await import("./run.ts")
    const verdict = verifyRunOverlap({ touchedFiles: ["coverage/x.json"], changedPaths: ["src/a.ts"] })
    expect(verdict.overlap).toBe(false)
    expect(verdict.reason).toMatch(/src\/a\.ts/)
  })

  test("empty changed vacuous-passes (nothing to verify against)", async () => {
    const { verifyRunOverlap } = await import("./run.ts")
    expect(verifyRunOverlap({ touchedFiles: [], changedPaths: [] }).overlap).toBe(true)
  })
})

describe("requestTransition", () => {
  test("an unknown edge denies without advancing", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("rq-unknown", { "red -> green": [{ changed: "tests" }] }, wideScope))
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy: policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] }),
      to: "refactor", sessionID: "s1", events: [], requestId: "req-rq-unknown", enforced: true, episodes, grants: [],
    })
    expect(result.outcome).toBe("denied")
    expect(result.advanced).toBe(false)
    const { readInstance } = await import("./instances.ts")
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
  })

  test("an ended instance rejects naming ended, without evaluating", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { endInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("rq-ended", { "red -> green": [{ changed: "tests" }] }, wideScope))
    await endInstance({ worktree, instanceId })
    const episodes = new EpisodeState()
    await expect(requestTransition({
      worktree, instanceId, definition: resolved.definition, policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green", sessionID: "s1", events: [], requestId: "req-rq-ended", enforced: true, episodes, grants: [],
    })).rejects.toThrow(/ended/i)
  })

  test("granted-clean advances: stage moves, episode resets, ledger records", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("rq-advance", { "red -> green": [{ changed: "tests" }] }, wideScope))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    episodes.setCollab("s1")
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rq-advance",
      enforced: true, episodes, grants: [],
    })
    expect(result.outcome).toBe("granted")
    expect(result.advanced).toBe(true)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("green")
    expect(episodes.mode("s1")).toBe("delegate")
    const ledger = (await readFile(join(worktree, ".opencode", "workflow-state", "ledger.jsonl"), "utf8")).split("\n").filter(Boolean)
    expect(ledger.some((line) => line.includes('"kind":"stage-advanced"') && line.includes(instanceId))).toBe(true)
  })

  test("denied does not advance and leaves the episode alone", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("rq-deny", { "red -> green": [{ changed: "tests" }] }, wideScope),
    )
    const episodes = new EpisodeState()
    episodes.setCollab("s1")
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green", sessionID: "s1", events: [], requestId: "req-rq-deny", enforced: true, episodes, grants: [],
    })
    expect(result.outcome).toBe("denied")
    expect(result.advanced).toBe(false)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
    expect(episodes.mode("s1")).toBe("collab")
  })

  test("approval-only denial surfaces awaitingApproval and writes the pending record", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("rq-pending", { "red -> green": [{ changed: "tests" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rq-pending",
      enforced: true, episodes, grants: [],
    })
    expect(result.advanced).toBe(false)
    expect(result.awaitingApproval).toBe(true)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
    const pending = JSON.parse(await readFile(join(worktree, ".opencode", "workflow-state", "instances", instanceId, "pending.json"), "utf8"))
    expect(pending.edge).toBe("red -> green")
    expect(typeof pending.treeFingerprint).toBe("string")
    expect(pending.treeFingerprint.length).toBeGreaterThan(0)
    // The pending record pins every input the evaluation depended
    // on: log length, definition and policy hashes, request. A
    // changed world rejects the grant as stale.
    expect(typeof pending.logSeq).toBe("number")
    expect(typeof pending.definitionSha).toBe("string")
    expect(typeof pending.policySha).toBe("string")
    expect(pending.requestId).toBe("req-rq-pending")
  })

  test("A33 — a clean below-enforce approval edge runs its review before parking, verdict on the pending record", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    // contract-lock's design -> tests shape: review + approval on one edge.
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("rq-review-approval", { "red -> green": [{ changed: "tests" }, { review: "the tests encode the agreed behavior" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const reviewCalls: string[] = []
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rq-review-approval",
      // Below enforce: deterministic checks pass, approval declared → the
      // evaluator says pending; the review must still run before parking.
      enforced: false, episodes, grants: [],
      review: async ({ rubric }) => {
        reviewCalls.push(rubric)
        return { report: "**Verdict:** SUPPORTS_TRANSITION\n\nNo findings." }
      },
    })
    expect(reviewCalls).toHaveLength(1)
    expect(result.advanced).toBe(false)
    expect(result.awaitingApproval).toBe(true)
    const pending = JSON.parse(await readFile(join(worktree, ".opencode", "workflow-state", "instances", instanceId, "pending.json"), "utf8"))
    expect(pending.edge).toBe("red -> green")
    expect(pending.reviewResults).toEqual([{ rule: "the tests encode the agreed behavior", result: "pass" }])
    expect(pending.results ?? []).toEqual([])
  })

  test("a matching grant advances through approval", async () => {    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("rq-grant", { "red -> green": [{ changed: "tests" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rq-grant",
      enforced: true, episodes, grants: [{ kind: "grant", instanceId, from: "red", to: "green" }],
    })
    expect(result.outcome).toBe("granted")
    expect(result.advanced).toBe(true)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("green")
  })

  test("a grant for another instance does not satisfy", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("rq-cross", { "red -> green": [{ changed: "tests" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rq-cross",
      enforced: true, episodes, grants: [{ kind: "grant", instanceId: "other", from: "red", to: "green" }],
    })
    expect(result.advanced).toBe(false)
    expect(result.awaitingApproval).toBe(true)
  })
})

describe("grantTransition", () => {
  async function pendingSetup(name: string): Promise<{ worktree: string; instanceId: string; resolved: any; episodes: any; policy: any }> {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor(name, { "red -> green": [{ changed: "tests" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: `req-${name}`,
      enforced: true, episodes, grants: [],
    })
    return { worktree, instanceId, resolved, episodes, policy }
  }

  test("the user grant advances: stage moves, pending clears, grant recorded, episode resets", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { readInstance } = await import("./instances.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { worktree, instanceId, resolved, episodes, policy } = await pendingSetup("gt-happy")
    episodes.setCollab("s1")
    const result = await grantTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      from: "red", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })
    expect(result.advanced).toBe(true)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("green")
    expect(episodes.mode("s1")).toBe("delegate")
    const { stat } = await import("node:fs/promises")
    await expect(stat(join(worktree, ".opencode", "workflow-state", "instances", instanceId, "pending.json"))).rejects.toThrow(/ENOENT/)
    const ledger = (await readFile(join(worktree, ".opencode", "workflow-state", "ledger.jsonl"), "utf8")).split("\n").filter(Boolean)
    expect(ledger.some((line) => line.includes('"kind":"grant"') && line.includes(instanceId))).toBe(true)
  })

  test("a non-user source is rejected with the pending intact", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { readInstance } = await import("./instances.ts")
    const { worktree, instanceId, resolved, episodes, policy } = await pendingSetup("gt-source")
    await expect(grantTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      from: "red", to: "green", sessionID: "s1", source: "builder-chat: approved!", episodes,
    })).rejects.toThrow(/user-only|user-command|source/i)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
  })

  test("no pending record rejects naming it", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("gt-nopending", { "red -> green": [{ changed: "tests" }] }, wideScope))
    const episodes = new EpisodeState()
    await expect(grantTransition({
      worktree, instanceId, definition: resolved.definition, policy: policyFor({ tests: ["test/**"] }),
      from: "red", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })).rejects.toThrow(/pending|no request/i)
  })

  test("a changed tree rejects as stale with the pending intact", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { readInstance } = await import("./instances.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { worktree, instanceId, resolved, episodes, policy } = await pendingSetup("gt-stale")
    await writeFile(join(worktree, "src", "b.ts"), "changed after evaluation\n")
    await expect(grantTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      from: "red", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })).rejects.toThrow(/stale|changed/i)
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
  })

  test("a grant for the wrong edge rejects", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(
      worktree,
      flowFor("gt-edge", { "red -> green": [{ changed: "tests" }, { approval: "user" }] }, wideScope),
    )
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const { requestTransition } = await import("./wiring.ts")
    await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-gt-edge",
      enforced: true, episodes, grants: [],
    })
    await expect(grantTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      from: "green", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })).rejects.toThrow(/red -> green|edge|pending/i)
  })

  test("writes logged after the evaluation reject the grant as stale", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { recordWrite } = await import("./writes.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { worktree, instanceId, resolved, episodes, policy } = await pendingSetup("gt-logstale")
    // A write lands after the pending record: the evaluation's
    // evidence window moved, so the grant goes stale — even though
    // the tree fingerprint is unchanged (log-only change).
    await recordWrite({ worktree, instanceId, cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "untracked.ts") })
    await expect(grantTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      from: "red", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })).rejects.toThrow(/stale|log/i)
    const { readInstance } = await import("./instances.ts")
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
  })

  test("a changed definition rejects the grant as stale", async () => {
    const { grantTransition } = await import("./wiring.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const { worktree, instanceId, resolved, episodes, policy } = await pendingSetup("gt-pinstate")
    const changed = structuredClone(resolved.definition)
    changed.description = "Edited after evaluation."
    await expect(grantTransition({
      worktree, instanceId, definition: changed, policy,
      from: "red", to: "green", sessionID: "s1", source: USER_GRANT_SOURCE, episodes,
    })).rejects.toThrow(/stale|definition/i)
  })
})

describe("legacy routing basis", () => {
  // Contract-file routing is the legacy proxy: it applies only to
  // sessions without stage declarations (A7 interim, superseded by
  // stage-driven routing where stages exist — §12).
  test("declared stages turn the legacy proxy off", async () => {
    const { usesContractRouting } = await import("./wiring.ts")
    expect(usesContractRouting({ definition: { stages: { shape: { driven: "user" } } } })).toBe(false)
    expect(usesContractRouting({ definition: { stages: { shape: {} } } })).toBe(false)
  })

  test("no stages keeps the legacy proxy on (contract-only sessions)", async () => {
    const { usesContractRouting } = await import("./wiring.ts")
    expect(usesContractRouting({ definition: null })).toBe(true)
    expect(usesContractRouting({ definition: {} })).toBe(true)
    expect(usesContractRouting({ definition: { stages: {} } })).toBe(true)
  })
})

describe("resolvePlaybookDefinition", () => {
  // A34 — the pointer field is `workflow` (schema fix 2026-12-07).
  test("a workflow pointer resolves through to the definition", async () => {
    const { resolvePlaybookDefinition } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    const found = await resolvePlaybookDefinition({ worktree, policy: { workflow: "tdd", paths: {}, commands: {} }, mode: "enforce" })
    expect(found.status).toBe("found")
    expect((found as any).name).toBe("tdd")
  })

  test("an absent pointer is contract-only (no resolution attempted)", async () => {
    const { resolvePlaybookDefinition } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    await expect(resolvePlaybookDefinition({ worktree, policy: { paths: {}, commands: {} }, mode: "enforce" })).resolves.toEqual({
      status: "contract-only",
    })
  })

  test("an unresolvable pointer below enforce is absent, not an error", async () => {
    const { resolvePlaybookDefinition } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    await expect(
      resolvePlaybookDefinition({ worktree, policy: { workflow: "no-such-workflow", paths: {}, commands: {} }, mode: "advisory" }),
    ).resolves.toEqual({ status: "absent" })
  })
})

describe("review rules in the request path", () => {
  const reviewFlow = (name: string) =>
    flowFor(name, { "red -> green": [{ changed: "tests" }, { review: "Does the change match the contract?" }] }, wideScope)

  const SUPPORTS_REPORT = "Verdict: SUPPORTS_TRANSITION\n\nFindings:\nNo findings."
  const CONCERNS_REPORT =
    "Verdict: CONCERNS\n\nFindings:\n- Severity: major\n  Requirement: Tests must fail first.\n  Evidence: no failing run captured.\n  Deviation: suite green without a RED gate."

  test("a supporting review lets a clean transition advance", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, reviewFlow("rv-pass"))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rv-pass",
      enforced: true, episodes, grants: [],
      review: async () => ({ report: SUPPORTS_REPORT }),
    })
    expect(result.advanced).toBe(true)
    expect(result.outcome).toBe("granted")
    expect((await readInstance({ worktree, instanceId })).stage).toBe("green")
  })

  test("an adverse review denies naming the rule", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { readInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, reviewFlow("rv-fail"))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rv-fail",
      enforced: true, episodes, grants: [],
      review: async () => ({ report: CONCERNS_REPORT }),
    })
    expect(result.advanced).toBe(false)
    expect(result.outcome).toBe("denied")
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
  })

  test("an unparseable review denies naming the reviewer failure", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, reviewFlow("rv-unparse"))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rv-unparse",
      enforced: true, episodes, grants: [],
      review: async () => ({ report: "hello world, no verdict here" }),
    })
    expect(result.advanced).toBe(false)
    expect(result.outcome).toBe("denied")
  })

  // 2026-12-11 (live pass): transition reviews ran with an evidence
  // path nothing ever wrote, and their report was discarded — the
  // builder saw `denied` with no finding and retried identically.
  // A36: the engine writes the evidence before the reviewer starts,
  // keeps the report beside the transition, returns it to the caller,
  // and rewrites the transition record with the final outcome.
  test("a transition review is handed real evidence; the report is kept, returned, and recorded", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { statePath } = await import("./state.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, reviewFlow("rv-evi"))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    let seen: any = null
    const result: any = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rv-evi",
      enforced: true, episodes, grants: [],
      review: async () => {
        seen = JSON.parse(await readFile(statePath(worktree, "instances", instanceId, "transitions", "req-rv-evi", "evidence.json"), "utf8"))
        return { report: SUPPORTS_REPORT }
      },
    })
    expect(seen).not.toBeNull()
    expect(seen.edge).toBe("red -> green")
    expect(seen.checks.map((check: any) => check.id)).toContain("red -> green#2")
    expect(JSON.stringify(seen.changedSinceEntry)).toContain("test/a.test.ts")
    expect(result.outcome).toBe("granted")
    expect(result.review[0].result).toBe("pass")
    expect(result.review[0].report).toBe(SUPPORTS_REPORT)
    const base = statePath(worktree, "instances", instanceId, "transitions", "req-rv-evi")
    expect(await readFile(join(base, "review-1.md"), "utf8")).toBe(SUPPORTS_REPORT)
    const record = JSON.parse(await readFile(join(base, "transition.json"), "utf8"))
    expect(record.outcome).toBe("granted")
    expect(record.checks.find((check: any) => check.id === "red -> green#2").result).toBe("pass")
  })

  test("an adverse transition review records the denial and returns the finding", async () => {
    const { requestTransition } = await import("./wiring.ts")
    const { EpisodeState } = await import("./routing.ts")
    const { statePath } = await import("./state.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, reviewFlow("rv-adverse"))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const episodes = new EpisodeState()
    const result: any = await requestTransition({
      worktree, instanceId, definition: resolved.definition, policy,
      to: "green", sessionID: "s1", events: [{ path: "test/a.test.ts", seq: 1 }], requestId: "req-rv-adverse",
      enforced: true, episodes, grants: [],
      review: async () => ({ report: CONCERNS_REPORT }),
    })
    expect(result.advanced).toBe(false)
    expect(result.outcome).toBe("denied")
    expect(result.review[0].result).toBe("fail")
    expect(result.review[0].report).toContain("Tests must fail first")
    const base = statePath(worktree, "instances", instanceId, "transitions", "req-rv-adverse")
    expect(await readFile(join(base, "review-1.md"), "utf8")).toBe(CONCERNS_REPORT)
    const record = JSON.parse(await readFile(join(base, "transition.json"), "utf8"))
    expect(record.outcome).toBe("denied")
    expect(record.checks.find((check: any) => check.id === "red -> green#2").result).toBe("fail")
  })
})

describe("shouldRunInformedScope", () => {
  // The (k) trigger boundary: informed-advisory checkpoints run the
  // scope evaluation non-enforcing; enforce and contract-only
  // sessions do not get checkpoint-time scope (enforce evaluates
  // at the gate; contract-only has no stages to check).
  test("a workflow pointer + advisory/steer runs the informed scope check", async () => {
    const { shouldRunInformedScope } = await import("./wiring.ts")
    const policy = { workflow: "tdd", paths: {}, commands: {} }
    expect(shouldRunInformedScope({ policy, mode: "advisory" })).toBe(true)
    expect(shouldRunInformedScope({ policy, mode: "steer" })).toBe(true)
  })

  test("enforce and contract-only sessions skip it", async () => {
    const { shouldRunInformedScope } = await import("./wiring.ts")
    expect(shouldRunInformedScope({ policy: { workflow: "tdd", paths: {}, commands: {} }, mode: "enforce" })).toBe(false)
    expect(shouldRunInformedScope({ policy: { paths: {}, commands: {} }, mode: "advisory" })).toBe(false)
  })
})

describe("hook decision", () => {
  test("a write to a locked path denies naming the lock", async () => {
    const { isPathWritable } = await import("./wiring.ts")
    const { takeLock } = await import("./locks.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("hk-lock", { "red -> green": [{ changed: "tests" }] }, wideScope))
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"] })
    const { lockId } = await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    expect(await isPathWritable({ worktree, instanceId, policy, definition: resolved.definition, path: "test/a.test.ts" })).toEqual({ writable: false, reason: `locked:${lockId}` })
    expect(await isPathWritable({ worktree, instanceId, policy, definition: resolved.definition, path: "src/a.ts" })).toEqual({ writable: true })
  })

  test("a write outside the stage scope denies naming the scope (enforce)", async () => {
    const { isPathWritable } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    // tdd red scope writes tests+docs only: an impl write is out of scope.
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    // A29: scope denial is an enforce-only tooth. The policy carries the mode.
    const policy = { ...policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] }), effectiveMode: "enforce" }
    const verdict = await isPathWritable({ worktree, instanceId, policy, definition: resolved.definition, path: "src/a.ts" })
    expect(verdict.writable).toBe(false)
    expect(verdict.reason).toMatch(/scope/i)
  })

  test("a scope violation below enforce is allowed by the fence (A29)", async () => {
    const { isPathWritable } = await import("./wiring.ts")
    const worktree = await gitWorktree()
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "steer" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    // Steer/advisory: the informed machinery reports scope violations
    // (incident + envelope + steering); the fence never blocks below
    // enforce — denial machinery stays enforce-only, permissive first.
    const policy = { ...policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] }), effectiveMode: "steer" }
    const verdict = await isPathWritable({ worktree, instanceId, policy, definition: resolved.definition, path: "src/a.ts" })
    expect(verdict.writable).toBe(true)
  })
})

describe("evaluateStageScope", () => {
  test("a clean stage passes with the checked set in evidence", async () => {
    const { evaluateStageScope } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("sc-clean", { "red -> green": [{ changed: "tests" }] }))
    const verdict = await evaluateStageScope({
      worktree, instanceId, stage: "red", definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] }),
    })
    expect(verdict.pass).toBe(true)
  })

  test("crossed files fail naming them", async () => {
    const { evaluateStageScope } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startFlow(worktree, flowFor("sc-cross", { "red -> green": [{ changed: "tests" }] }))
    await writeFile(join(worktree, "src", "a.ts"), "export one\ntwo\n")
    const verdict = await evaluateStageScope({
      worktree, instanceId, stage: "red", definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] }),
    })
    expect(verdict.pass).toBe(false)
    expect(verdict.violations.join(" ")).toMatch(/src\/a\.ts/)
  })
})

describe("listGrants", () => {
  test("recorded grants read back for the instance", async () => {
    const { recordGrant } = await import("./grants.ts")
    const { listGrants } = await import("./grants.ts")
    const { USER_GRANT_SOURCE } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    await recordGrant({ worktree, instanceId: "i1", from: "red", to: "green", source: USER_GRANT_SOURCE })
    await recordGrant({ worktree, instanceId: "i2", from: "red", to: "green", source: USER_GRANT_SOURCE })
    const grants = await listGrants({ worktree, instanceId: "i1" })
    expect(grants.length).toBe(1)
    expect(grants[0]).toMatchObject({ kind: "grant", instanceId: "i1", from: "red", to: "green" })
  })

  test("no grants reads empty, never an error", async () => {
    const { listGrants } = await import("./grants.ts")
    const worktree = await temporaryDirectory()
    await expect(listGrants({ worktree, instanceId: "nobody" })).resolves.toEqual([])
  })
})
