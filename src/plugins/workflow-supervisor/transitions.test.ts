// Phase 4, Increment 4 — Transitions and deterministic rules (except
// `run` and `written_before`). RED suite written against
// docs/phase-ratchet/workflow-supervisor-phase-4-plan.md (Increment 4)
// and workflow-supervisor-phase-4.md §§6–7 plus §15 step 4, adopting the
// companion evaluation order (workflow-format.md §5.4: implicit checks,
// then every deterministic rule, then review only if all passed) and
// the deterministic rule semantics (§6: changed, diff_budget, artifact,
// committed) nearly whole.
//
// Deliberate decisions, stated for the gate:
// - Scope IS this increment: evaluation step 1 is scope-then-locks and
//   no other increment builds scope checking (step 8 is locks-only per
//   §11; step 10 wires). Locks evaluate active manifests (Amendment
//   A16 replaced the lock-time deferral with evaluation — the exact
//   replacement the original test named); no manifests taken means
//   nothing active: pass, vacuously.
// - `run`, `review`, `approval` are recorded as deferred results
//   naming their owning increment (5, 7, 7); they are never executed
//   here. `written_before` was deferred to 9 at lock time; Amendment
//   A20 (increment 9) replaces the deferral with evaluation against
//   the durable log — the exact replacement the original test named.
//   Outcome: denied if any check fails, else deferred if any check
//   is deferred, else granted (unknown is non-denying and rides to
//   granted on recorded results).
// - The event window is an explicit input (cycle-window write events as
//   {path, seq} lists). Which events belong to the current cycle is
//   increment 9/10's wiring; this increment pins what the rules do
//   with a given window. The `unknown` result vocabulary arrives with
//   increment 9's chronology (its raison d'être per (l)/(q)); this
//   increment uses pass/fail/deferred only.
// - `changed` reads the supplied window only; unobserved-file
//   detection needs the durable log's complete window (increment 9).
// - `diff_budget` lines need entry content, but the locked manifest
//   stores hashes only. The snapshot gains an additive blobs/ store
//   (full entry bytes under snapshots/blobs/<ref>/); the manifest
//   format, the instance record, and the locked increment-3 suite are
//   untouched. Lines are counted via git diff --no-index --numstat
//   between entry bytes and current bytes.
// - `artifact` with a role requires every matching file to satisfy the
//   constraints and at least one file to match; a changed-in-stage
//   artifact still passes (content, never a diff).
// - `committed` enumerates disk files matching the role globs and
//   requires each to be tracked and clean (no status entry), with
//   min_files defaulting to 1. `since: "stage"` additionally requires
//   a commit since stageEnteredAt touching a role file (one test sleeps
//   1.1 s to cross a git --since second boundary; noted, not gamed).
// - Validation failures (unknown edge, non-current from, unknown
//   stage) return denied without writing: no rule ran, so there is no
//   per-rule evidence to persist.
// - `enterStage` is exported from the new transitions.ts (transition
//   application: validate the target stage exists, take a fresh
//   snapshot, refresh stageEnteredAt, advance the cycle on starts_cycle
//   stages only). When to call it is increment 7/10's decision, not
//   this increment's. transitions.ts reuses instances.ts for records
//   and snapshot internals; listWorktreeFiles stays in instances.ts,
//   exported for reuse, unchanged.
// - Rule IDs follow the companion (`<from> -> <to>#<n>`,
//   `<from> -> <to>#scope`, `<from> -> <to>#locks`); evidence files
//   live under instances/<id>/transitions/<requestId>/rules/<slug>.json
//   with a transition.json record alongside.
//
// 41 tests: 33 at A17 lock + 3 from the A20 amendment (the
// deferred-types test drops written_before; the written_before
// describe adds pass/unknown/deny) + 5 from the A25 amendment (the
// deferred-types test drops run; the run describe adds pass, fail,
// overlap pass, overlap fail, unbound fails closed). Pre-lock
// failures: the A20 tests throw on the missing ./writes.ts module;
// the A25 run tests fail on the deferred result (no execution
// branch yet); the scope tests throw calling the missing
// evaluateStageScope export.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

const STATE_DIR = join(".opencode", "workflow-state")

async function git(dir: string, ...args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const proc = Bun.spawnSync(["git", ...args], { cwd: dir })
  return { stdout: proc.stdout.toString().trim(), exitCode: proc.exitCode }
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

function simpleFlow(overrides: Record<string, any> = {}): Record<string, any> {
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
      "red -> green": [{ changed: "tests" }, { run: "test", expect: "fail" }],
    },
    locks: [],
    ...overrides,
  }
}

async function writeFlow(worktree: string, name: string, value: Record<string, any>): Promise<void> {
  const directory = join(worktree, ".opencode", "workflows")
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, `${name}.jsonc`), JSON.stringify(value))
}

async function startSimple(
  worktree: string,
  flow: Record<string, any> = simpleFlow(),
  policyPaths: Record<string, string[]> = { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] },
): Promise<{ instanceId: string; resolved: any }> {
  const { resolveDefinition } = await import("./definition.ts")
  const { startInstance } = await import("./instances.ts")
  await writeFlow(worktree, flow.name, flow)
  const resolved = await resolveDefinition({ name: flow.name, worktree, mode: "enforce" })
  const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
  return { instanceId, resolved }
}

function policyFor(paths: Record<string, string[]>): any {
  return { paths, commands: { test: "bun test" } }
}

describe("transition request validation", () => {
  test("an unknown transition edge is denied naming the edge, without writing", async () => {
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
      requestId: "req-unknown",
    })
    expect(result.outcome).toBe("denied")
    expect(result.reason).toMatch(/nowhere/)
    // Validation writes nothing: assert via stat, since Bun.file(dir)
    // .exists() is false for directories on this runtime (A10).
    const { stat } = await import("node:fs/promises")
    const code = await stat(join(worktree, STATE_DIR, "instances", instanceId, "transitions")).then(
      () => "exists",
      (error: any) => error?.code,
    )
    expect(code).toBe("ENOENT")
  })

  test("a non-current from stage is denied naming both stages", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const { instanceId, resolved } = await startSimple(worktree)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      from: "green",
      to: "red",
      events: [],
      requestId: "req-stale",
    })
    expect(result.outcome).toBe("denied")
    expect(result.reason).toMatch(/green/)
    expect(result.reason).toMatch(/red/)
  })

  test("a to naming an undefined stage is denied", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "bad-to", transitions: { "red -> green": [{ changed: "tests" }] } })
    // Redefine green out from under the transition by narrowing stages is
    // invalid, so instead request a stage the definition never had.
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "atlantis",
      events: [],
      requestId: "req-atlantis",
    })
    expect(result.outcome).toBe("denied")
    expect(result.reason).toMatch(/atlantis/)
  })

  test("a valid request resolves from the current stage when from is omitted", async () => {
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
      requestId: "req-from",
    })
    expect(result.from).toBe("red")
    expect(result.to).toBe("green")
  })

  test("a known to with no declared edge from the current stage is denied", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "no-edge",
      stages: {
        red: { description: "Write tests.", next: ["green"] },
        green: { description: "Make them pass.", next: ["done"] },
        done: { terminal: true },
      },
      transitions: {
        "red -> green": [{ changed: "tests" }],
        "green -> done": [{ run: "test", expect: "pass" }],
      },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    // done exists and red is current, but red -> done is not an edge.
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "done",
      events: [],
      requestId: "req-noedge",
    })
    expect(result.outcome).toBe("denied")
    expect(result.reason).toMatch(/red -> done/)
  })
})

describe("evaluation order and outcomes", () => {
  test("every deterministic rule runs: two failing rules are both recorded", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "two-fail",
      transitions: { "red -> green": [{ changed: "impl" }, { artifact: { path: "missing.txt", nonempty: true } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-twofail",
    })
    expect(result.outcome).toBe("denied")
    const failed = result.checks.filter((check: any) => check.result === "fail")
    expect(failed.map((check: any) => check.id)).toEqual(["red -> green#1", "red -> green#2"])
  })

  test("unimplemented rule types are deferred naming their owning increment", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "deferred-types",
      transitions: {
        "red -> green": [
          { review: "Looks right." },
          { approval: "user" },
        ],
      },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-deferred",
    })
    expect(result.outcome).toBe("deferred")
    const deferred = new Map(result.checks.map((check: any) => [check.primitive, check.detail]))
    expect(deferred.get("review")).toMatch(/increment 7/)
    expect(deferred.get("approval")).toMatch(/increment 7/)
    expect(result.checks.some((check: any) => check.primitive === "written_before")).toBe(false)
    expect(result.checks.some((check: any) => check.primitive === "run")).toBe(false)
  })

  describe("implicit written_before check (Amendment A20)", () => {
    // Amendment A20 (increment 9): written_before now evaluates
    // against the durable log instead of deferring — the exact
    // replacement the original test named ("naming increment 9").
    // The red scope of these fixtures allows both roles because
    // the tests pin ordering across a shared window, not TDD
    // discipline; scope itself is pinned elsewhere.
    const wbFlow = (name: string) =>
      simpleFlow({
        name,
        scope: { red: { write: ["tests", "impl", "docs"] }, green: { write: ["impl"] } },
        transitions: { "red -> green": [{ changed: "tests" }, { written_before: { first: "tests", then: "impl" } }] },
      })

    test("test writes before impl writes pass", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const { recordWrite } = await import("./writes.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, wbFlow("wb-pass"))
      const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
      await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
      await recordWrite({ worktree, instanceId, cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "test", "a.test.ts") })
      await writeFile(join(worktree, "src", "a.ts"), "export one\ntwo\n")
      await recordWrite({ worktree, instanceId, cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "src", "a.ts") })
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy,
        to: "green",
        events: [{ path: "test/a.test.ts", seq: 1 }],
        requestId: "req-wb-pass",
      })
      expect(result.outcome).toBe("granted")
      expect(result.checks.find((check: any) => check.primitive === "written_before").result).toBe("pass")
    })

    test("an impl change with no write event is unknown below enforce, naming the file", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const { recordWrite } = await import("./writes.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, wbFlow("wb-unknown"))
      const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
      await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
      await recordWrite({ worktree, instanceId, cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "test", "a.test.ts") })
      await writeFile(join(worktree, "src", "a.ts"), "export one\ntwo\n")
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy,
        to: "green",
        events: [{ path: "test/a.test.ts", seq: 1 }],
        requestId: "req-wb-unknown",
        enforced: false,
      })
      const check = result.checks.find((check: any) => check.primitive === "written_before")
      expect(check.result).toBe("unknown")
      expect(check.evidence.unobserved).toEqual(["src/a.ts"])
      expect(result.outcome).toBe("granted")
    })

    test("an impl change with no write event denies in enforce, naming the file", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const { recordWrite } = await import("./writes.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, wbFlow("wb-deny"))
      const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] })
      await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
      await recordWrite({ worktree, instanceId, cycle: 1, sessionId: "s1", agentId: null, tool: "edit", path: join(worktree, "test", "a.test.ts") })
      await writeFile(join(worktree, "src", "a.ts"), "export one\ntwo\n")
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy,
        to: "green",
        events: [{ path: "test/a.test.ts", seq: 1 }],
        requestId: "req-wb-deny",
      })
      expect(result.outcome).toBe("denied")
      const check = result.checks.find((check: any) => check.primitive === "written_before")
      expect(check.result).toBe("fail")
      expect(check.detail).toMatch(/src\/a\.ts/)
    })
  })

  describe("run rule evaluation (Amendment A25)", () => {
    // Amendment A25 (increment 10): run rules execute via the run
    // module instead of deferring — the wiring the increment-5
    // suite named ("the wiring that calls it for run rules is
    // increment 10's"). check_overlap verifies the run touched the
    // stage's changed files (the opt-in overlap check, §8); an
    // unbound command role fails the check, never throws through
    // evaluation.
    const runFlow = (name: string, rule: Record<string, unknown>) =>
      simpleFlow({
        name,
        scope: { red: { write: ["tests", "impl", "docs"] }, green: { write: ["impl"] } },
        transitions: { "red -> green": [rule] },
      })

    test("a passing run passes the check and the transition grants", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, runFlow("run-pass", { run: "test", expect: "pass" }))
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: { test: "true" } },
        to: "green",
        events: [],
        requestId: "req-run-pass",
      })
      expect(result.checks.find((check: any) => check.primitive === "run").result).toBe("pass")
      expect(result.outcome).toBe("granted")
    })

    test("a failing run fails naming the expectation", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, runFlow("run-fail", { run: "test", expect: "pass" }))
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: { test: "false" } },
        to: "green",
        events: [],
        requestId: "req-run-fail",
      })
      expect(result.outcome).toBe("denied")
      const check = result.checks.find((check: any) => check.primitive === "run")
      expect(check.result).toBe("fail")
      expect(check.detail).toMatch(/expected pass, got exit 1/)
    })

    test("check_overlap passes when the run touched a changed file", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, runFlow("run-overlap", { run: "test", expect: "pass", check_overlap: true }))
      await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: { test: "echo touched >> test/a.test.ts" } },
        to: "green",
        events: [{ path: "test/a.test.ts", seq: 1 }],
        requestId: "req-run-overlap",
      })
      const check = result.checks.find((check: any) => check.primitive === "run")
      expect(check.result).toBe("pass")
      expect(check.evidence.overlap).toBe(true)
    })

    test("check_overlap fails naming the gap when the run touched nothing changed", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, runFlow("run-nooverlap", { run: "test", expect: "pass", check_overlap: true }))
      await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: { test: "true" } },
        to: "green",
        events: [{ path: "test/a.test.ts", seq: 1 }],
        requestId: "req-run-nooverlap",
      })
      expect(result.outcome).toBe("denied")
      const check = result.checks.find((check: any) => check.primitive === "run")
      expect(check.result).toBe("fail")
      expect(check.detail).toMatch(/test\/a\.test\.ts/)
    })

    test("an unbound command role fails closed, never throws", async () => {
      const { evaluateTransition } = await import("./transitions.ts")
      const worktree = await gitWorktree()
      const { instanceId, resolved } = await startSimple(worktree, runFlow("run-unbound", { run: "test", expect: "pass" }))
      const result = await evaluateTransition({
        worktree,
        instanceId,
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: {} },
        to: "green",
        events: [],
        requestId: "req-run-unbound",
      })
      expect(result.outcome).toBe("denied")
      expect(result.checks.find((check: any) => check.primitive === "run").result).toBe("fail")
    })
  })

  test("a denied transition never executes review: the review rule stays deferred, not failed", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "deny-first",
      transitions: { "red -> green": [{ changed: "impl" }, { review: "Looks right." }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-denyfirst",
    })
    expect(result.outcome).toBe("denied")
    const review = result.checks.find((check: any) => check.primitive === "review")
    expect(review.result).toBe("deferred")
  })

  test("granted: all deterministic pass, clean scope, no locks declared", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "grantable", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-grant",
    })
    expect(result.outcome).toBe("granted")
    expect(result.checks.every((check: any) => check.result === "pass")).toBe(true)
  })
})

describe("changed", () => {
  test("passes when a role file has an event in the window, with the file in evidence", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "changed-pass", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [
        { path: "test/a.test.ts", seq: 1 },
        { path: "src/a.ts", seq: 2 },
      ],
      requestId: "req-changed",
    })
    const check = result.checks.find((c: any) => c.id === "red -> green#1")
    expect(check.result).toBe("pass")
    expect(check.evidence.matched).toEqual(["test/a.test.ts"])
  })

  test("fails with no events in the window", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "changed-empty", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "src/a.ts", seq: 1 }],
      requestId: "req-nochange",
    })
    expect(result.outcome).toBe("denied")
    expect(result.checks.find((c: any) => c.id === "red -> green#1").result).toBe("fail")
  })

  test("min_files counts role files only", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "changed-min",
      transitions: { "red -> green": [{ changed: "tests", min_files: 2 }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const one = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [
        { path: "test/a.test.ts", seq: 1 },
        { path: "src/a.ts", seq: 2 },
      ],
      requestId: "req-min1",
    })
    expect(one.checks.find((c: any) => c.id === "red -> green#1").result).toBe("fail")
    const two = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [
        { path: "test/a.test.ts", seq: 1 },
        { path: "test/b.test.ts", seq: 2 },
      ],
      requestId: "req-min2",
    })
    // b.test.ts has no event on disk — events name it, so it counts: the
    // rule reads the window, not the tree.
    expect(two.checks.find((c: any) => c.id === "red -> green#1").result).toBe("pass")
  })
})

describe("diff_budget", () => {
  test("passes within files and lines limits, with numbers in evidence", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "budget-pass",
      transitions: { "red -> green": [{ diff_budget: { roles: ["tests"], files: 5, lines: 150 } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    // The entry snapshot is red's (at start); the change since is one
    // file, one added line — evaluated on the declared red -> green edge.
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-budget",
    })
    const check = result.checks.find((c: any) => c.primitive === "diff_budget")
    expect(check.result).toBe("pass")
    expect(check.evidence.files).toBe(1)
    expect(check.evidence.lines).toBe(1)
  })

  test("fails over the files limit naming the counts", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "budget-fail",
      transitions: { "red -> green": [{ diff_budget: { files: 1 } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "test", "extra1.test.ts"), "x\n")
    await writeFile(join(worktree, "test", "extra2.test.ts"), "y\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-overbudget",
    })
    const check = result.checks.find((c: any) => c.primitive === "diff_budget")
    expect(check.result).toBe("fail")
    expect(check.detail).toMatch(/2/)
  })

  test("fails over the lines limit naming the counts", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "budget-lines",
      transitions: { "red -> green": [{ diff_budget: { files: 5, lines: 3 } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntwo\nthree\nfour\nfive\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-overlines",
    })
    const check = result.checks.find((c: any) => c.primitive === "diff_budget")
    expect(check.result).toBe("fail")
    expect(check.detail).toMatch(/4/)
  })

  test("roles filter: changes outside the roles do not count", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "budget-roles",
      transitions: { "red -> green": [{ diff_budget: { roles: ["impl"], files: 1 } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "test", "extra.test.ts"), "x\n")
    await writeFile(join(worktree, "src", "extra.ts"), "y\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-roles",
    })
    const check = result.checks.find((c: any) => c.primitive === "diff_budget")
    expect(check.result).toBe("pass")
    expect(check.evidence.files).toBe(1)
  })
})

describe("artifact", () => {
  test("passes when the file exists with nonempty content and all sections", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    await writeFile(join(worktree, "plan.md"), "# Plan\n\n## Goals\n\nText.\n")
    const flow = simpleFlow({
      name: "artifact-pass",
      transitions: { "red -> green": [{ artifact: { path: "plan.md", nonempty: true, sections: ["# Plan", "## Goals"] } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-artifact",
    })
    expect(result.checks.find((c: any) => c.primitive === "artifact").result).toBe("pass")
  })

  test("a missing file fails", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "artifact-missing",
      transitions: { "red -> green": [{ artifact: { path: "absent.md", nonempty: true } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-absent",
    })
    expect(result.checks.find((c: any) => c.primitive === "artifact").result).toBe("fail")
  })

  test("a missing required section fails naming it", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    await writeFile(join(worktree, "plan.md"), "# Plan\n\nText.\n")
    const flow = simpleFlow({
      name: "artifact-section",
      transitions: { "red -> green": [{ artifact: { path: "plan.md", sections: ["## Goals"] } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-section",
    })
    const check = result.checks.find((c: any) => c.primitive === "artifact")
    expect(check.result).toBe("fail")
    expect(check.detail).toMatch(/## Goals/)
  })

  test("a changed-in-stage artifact still passes: content, never a diff", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "artifact-diff",
      transitions: { "red -> green": [{ artifact: { path: "plan.md", nonempty: true } }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    // Created after the entry snapshot, then modified again: the rule
    // reads current content, so the in-stage churn is invisible to it.
    await writeFile(join(worktree, "plan.md"), "# Plan\n")
    await writeFile(join(worktree, "plan.md"), "# Plan\n\nMore.\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-artifactdiff",
    })
    expect(result.checks.find((c: any) => c.primitive === "artifact").result).toBe("pass")
  })
})

describe("committed", () => {
  test("clean tracked role files pass; a modified file fails; an untracked matching file fails", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "committed-clean", transitions: { "red -> green": [{ committed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"] })
    const clean = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [],
      requestId: "req-clean",
    })
    expect(clean.checks.find((c: any) => c.primitive === "committed").result).toBe("pass")
    await writeFile(join(worktree, "test", "a.test.ts"), "modified\n")
    const dirty = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [],
      requestId: "req-dirty",
    })
    expect(dirty.checks.find((c: any) => c.primitive === "committed").result).toBe("fail")
    await git(worktree, ...GIT_IDENTITY, "checkout", "--", "test/a.test.ts")
    await writeFile(join(worktree, "test", "untracked.test.ts"), "new\n")
    const untracked = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [],
      requestId: "req-untracked",
    })
    expect(untracked.checks.find((c: any) => c.primitive === "committed").result).toBe("fail")
  })

  test("min_files counts matching files", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "committed-min",
      transitions: { "red -> green": [{ committed: "tests", min_files: 2 }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [],
      requestId: "req-min",
    })
    // Only test/a.test.ts matches: 1 < 2.
    expect(result.checks.find((c: any) => c.primitive === "committed").result).toBe("fail")
  })

  test("since stage: a commit since entry touching the role passes; none fails", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({
      name: "committed-since",
      transitions: { "red -> green": [{ committed: "tests", since: "stage" }] },
    })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"] })
    const none = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [],
      requestId: "req-nosince",
    })
    expect(none.checks.find((c: any) => c.primitive === "committed").result).toBe("fail")
    // Cross a second boundary so git --since (second resolution) sees it.
    await Bun.sleep(1100)
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    await git(worktree, ...GIT_IDENTITY, "add", "-A")
    await git(worktree, ...GIT_IDENTITY, "commit", "-m", "second")
    const some = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [],
      requestId: "req-since",
    })
    expect(some.checks.find((c: any) => c.primitive === "committed").result).toBe("pass")
  })
})

describe("implicit scope check", () => {
  test("an impl file changed during red denies with the scope check failed naming the file", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "scope-violation", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "src", "a.ts"), "export two\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-scope",
    })
    expect(result.outcome).toBe("denied")
    const scope = result.checks.find((c: any) => c.id === "red -> green#scope")
    expect(scope.result).toBe("fail")
    expect(scope.detail).toMatch(/src\/a\.ts/)
  })

  test("a file matching no role denies under the default unassigned deny", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "scope-unassigned", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "notes.txt"), "stray\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-unassigned",
    })
    const scope = result.checks.find((c: any) => c.id === "red -> green#scope")
    expect(scope.result).toBe("fail")
    expect(scope.detail).toMatch(/notes\.txt/)
  })

  test("in-scope changes pass the scope check", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "scope-clean", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    await writeFile(join(worktree, "test", "a.test.ts"), "test one\ntest two\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-scopeclean",
    })
    expect(result.checks.find((c: any) => c.id === "red -> green#scope").result).toBe("pass")
  })
})

describe("implicit locks check", () => {
  // Amendment A16 (increment 8): declared locks now evaluate active
  // manifests instead of deferring — the exact replacement the
  // original test named ("naming increment 8"). With no manifests
  // taken there is nothing active to verify: pass, vacuously.
  test("declared locks with none taken pass vacuously", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-locks-vacuous",
    })
    expect(result.checks.find((c: any) => c.id === "red -> green#locks").result).toBe("pass")
  })

  test("taken locks verify clean against the manifest", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const { takeLock } = await import("./locks.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] })
    await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-locks-clean",
    })
    const locks = result.checks.find((c: any) => c.id === "red -> green#locks")
    expect(locks.result).toBe("pass")
    expect(locks.evidence.locks).toEqual([{ lockId: "red-green-tests", ok: true, violations: [] }])
  })

  test("a violated lock denies naming the file", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const { takeLock } = await import("./locks.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    const policy = policyFor({ tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] })
    await takeLock({ worktree, instanceId, roles: ["tests"], policy, at: "red -> green" })
    await writeFile(join(worktree, "test", "a.test.ts"), "tampered\n")
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy,
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-locks-violated",
    })
    expect(result.outcome).toBe("denied")
    const locks = result.checks.find((c: any) => c.id === "red -> green#locks")
    expect(locks.result).toBe("fail")
    expect(locks.detail).toMatch(/test\/a\.test\.ts/)
  })

  test("a definition declaring no locks passes the locks check", async () => {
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
      requestId: "req-nolocks",
    })
    expect(result.checks.find((c: any) => c.id === "red -> green#locks").result).toBe("pass")
  })
})

describe("per-rule evidence", () => {
  test("evidence is persisted keyed by rule ID with a transition record alongside", async () => {
    const { evaluateTransition } = await import("./transitions.ts")
    const worktree = await gitWorktree()
    const flow = simpleFlow({ name: "evidence-keys", transitions: { "red -> green": [{ changed: "tests" }] } })
    const { instanceId, resolved } = await startSimple(worktree, flow)
    const result = await evaluateTransition({
      worktree,
      instanceId,
      definition: resolved.definition,
      policy: policyFor({ tests: ["test/**"], impl: ["src/**"] }),
      to: "green",
      events: [{ path: "test/a.test.ts", seq: 1 }],
      requestId: "req-evidence",
    })
    expect(result.outcome).toBe("granted")
    const base = join(worktree, STATE_DIR, "instances", instanceId, "transitions", "req-evidence")
    const record = JSON.parse(await readFile(join(base, "transition.json"), "utf8"))
    expect(record.outcome).toBe("granted")
    expect(record.from).toBe("red")
    const ruleIds = record.checks.map((check: any) => check.id)
    expect(ruleIds).toContain("red -> green#scope")
    expect(ruleIds).toContain("red -> green#locks")
    expect(ruleIds).toContain("red -> green#1")
    for (const id of ruleIds) {
      const slug = id.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")
      const evidence = JSON.parse(await readFile(join(base, "rules", `${slug}.json`), "utf8"))
      expect(evidence.id).toBe(id)
      expect(evidence.result).toBeDefined()
    }
    const changed = JSON.parse(await readFile(join(base, "rules", "red-green-1.json"), "utf8"))
    expect(changed.evidence.matched).toEqual(["test/a.test.ts"])
  })
})

describe("enterStage", () => {
  test("advances the cycle on starts_cycle entry, stays otherwise, refreshes the snapshot", async () => {
    const { enterStage } = await import("./transitions.ts")
    const { readInstance, diffSinceEntry } = await import("./instances.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { startInstance } = await import("./instances.ts")
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    // green is not starts_cycle: cycle stays 1.
    const green = await enterStage({ worktree, instanceId, stage: "green", definition: resolved.definition })
    expect(green.stage).toBe("green")
    expect(green.cycle).toBe(1)
    // refactor -> red re-enters a starts_cycle stage: cycle 2.
    await enterStage({ worktree, instanceId, stage: "refactor", definition: resolved.definition })
    const red = await enterStage({ worktree, instanceId, stage: "red", definition: resolved.definition })
    expect(red.cycle).toBe(2)
    // A fresh snapshot means no diff right after entry.
    expect(await diffSinceEntry({ worktree, instanceId })).toEqual([])
    const record = await readInstance({ worktree, instanceId })
    expect(record.stage).toBe("red")
    expect(record.cycle).toBe(2)
  })

  test("an unknown stage is rejected and an ended instance cannot advance", async () => {
    const { enterStage } = await import("./transitions.ts")
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance, endInstance } = await import("./instances.ts")
    const worktree = await gitWorktree()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const { instanceId } = await startInstance({ worktree, resolved, policySha256: "p", contractPath: null })
    await expect(enterStage({ worktree, instanceId, stage: "atlantis", definition: resolved.definition })).rejects.toThrow(
      /atlantis/,
    )
    await endInstance({ worktree, instanceId })
    await expect(enterStage({ worktree, instanceId, stage: "green", definition: resolved.definition })).rejects.toThrow(
      /ended|active/i,
    )
  })
})
