// Phase 4, Increment 1 — Definitions core. RED suite written against
// docs/phase-ratchet/workflow-supervisor-phase-4-plan.md (Increment 1)
// and workflow-supervisor-phase-4.md §§2–4, adopting the companion schema
// (docs/claude-port/workflow-format.md §§2, 4–5, 8, 10) nearly whole.
// Deliberate divergences pinned here, per the contract: definitions live
// under `.opencode/workflows/` (our path divergence); an unresolvable name
// is absent below `enforce` and fails closed in `enforce` (the no-config
// floor, (a)); `extends` is single-parent with no transitive chains (o);
// a definition may declare `parts`, bound by the host, never invented (§3
// of the contract); built-in parameters are overridable with the override
// recorded alongside the pin (m) — the override surface here is by
// primitive type, a mechanism choice within (m).
//
// 59 tests: 56 pin new behavior (53 at A5 lock + 3 failing driven
// stages) — failing on the missing ./definition.ts module, on
// unvalidated driven stages, and on policy fields not yet
// accepted — and 3 are regression guards green on the current tree
// (the playbook pointer, the config-free policy, the absent-driven
// passthrough). The invalid-driven test pins the validator's own
// "invalid driven" message, not the generic unknown-field
// rejection. No implementation exists for the new surface.
// Amended twice: A6 (2026-11-30) audit corrections (async
// rejects-matcher, invalid reload fixture, hash isolation,
// user-tier precedence, four missing negatives); A23 driven field
// (2026-12-02) — 4 tests, stages gain optional driven user|agent.

import { afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

async function writeWorkflow(worktree: string, name: string, value: unknown): Promise<string> {
  const directory = join(worktree, ".opencode", "workflows")
  await mkdir(directory, { recursive: true })
  const path = join(directory, `${name}.jsonc`)
  await writeFile(path, typeof value === "string" ? value : JSON.stringify(value, null, 2))
  return path
}

function customFlow(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    format: 1,
    name: "custom-flow",
    description: "Test workflow.",
    roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
    initial: "red",
    start: [{ run: "test", expect: "pass" }],
    stages: {
      red: { description: "Failing tests.", next: ["green"] },
      green: { description: "Make them pass.", next: ["done"] },
      done: { terminal: true },
    },
    scope: {
      red: { write: ["tests", "docs"] },
      green: { write: ["impl"] },
    },
    transitions: {
      "red -> green": [{ changed: "tests" }, { run: "test", expect: "fail" }],
      "green -> done": [{ run: "test", expect: "pass" }],
    },
    locks: [{ roles: ["tests"], at: "red -> green" }],
    ...overrides,
  }
}

const tddExpected = {
  format: 1,
  name: "tdd",
  description: "Red-green-refactor cycles that together cover the contract.",
  roles: { paths: ["tests", "impl"], optional_paths: ["docs", "config"], commands: ["test"] },
  initial: "red",
  stages: {
    red: { description: "Write failing tests for the next behavior in the contract.", next: ["green"] },
    green: { description: "Make the new tests pass with the minimum implementation.", next: ["refactor"] },
    refactor: { description: "Improve structure without changing behavior. Tests stay locked.", next: ["red", "done"] },
    done: { terminal: true },
  },
  scope: {
    red: { write: ["tests", "docs", "config"] },
    green: { write: ["impl", "docs", "config"] },
    refactor: { write: ["impl", "docs"] },
  },
  transitions: {
    "red -> green": [
      { changed: "tests" },
      { run: "test", expect: "fail" },
      { review: "The new tests encode the next behavior from the contract, and they fail because that behavior is missing." },
    ],
    "green -> refactor": [
      { run: "test", expect: "pass" },
      { written_before: { first: "tests", then: "impl" } },
      { review: "The implementation is the minimum needed to pass the new tests." },
    ],
    "refactor -> red": [{ run: "test", expect: "pass" }],
    "refactor -> done": [
      { run: "test", expect: "pass" },
      { review: "The cycles together cover every acceptance criterion in the contract." },
    ],
  },
  locks: [{ roles: ["tests"], at: "red -> green", release: "refactor -> red" }],
}

const bugFixExpected = {
  format: 1,
  name: "bug-fix",
  description: "Reproduce the bug with a failing test, fix it minimally, verify.",
  roles: { paths: ["tests", "impl"], optional_paths: ["docs", "config"], commands: ["test", "check"] },
  initial: "reproduce",
  stages: {
    reproduce: { description: "Add a regression test that reproduces the reported bug. Do not change the implementation.", next: ["fix"] },
    fix: { description: "Fix the root cause with the smallest change that makes the regression test pass.", next: ["verify"] },
    verify: { description: "Run the full suite and static checks. No further changes.", next: ["fix", "done"] },
    done: { terminal: true },
  },
  scope: {
    reproduce: { write: ["tests", "config"] },
    fix: { write: ["impl", "docs"] },
    verify: { write: [] },
  },
  transitions: {
    "reproduce -> fix": [
      { changed: "tests" },
      { run: "test", expect: "fail" },
      { review: "The new test reproduces the bug described in the contract and fails for that reason." },
    ],
    "fix -> verify": [
      { run: "test", expect: "pass" },
      { diff_budget: { roles: ["impl"], files: 5, lines: 150 } },
      { review: "The change fixes the root cause of the bug and touches nothing unrelated to it." },
    ],
    "verify -> fix": [],
    "verify -> done": [
      { run: "test", expect: "pass" },
      { run: "check", expect: "pass" },
    ],
  },
  locks: [{ roles: ["tests"], at: "reproduce -> fix" }],
}

const scopeGuardExpected = {
  format: 1,
  name: "scope-guard",
  description: "Work stays within the contract.",
  roles: { paths: [], optional_paths: [], commands: [] },
  initial: "work",
  stages: {
    work: {
      description:
        "Changes implement what the contract asks for. No unrequested features, refactors outside the affected code, or changes to unrelated files.",
    },
  },
  scope: {},
  transitions: {},
  locks: [],
}

const contractLockExpected = {
  format: 1,
  name: "contract-lock",
  description: "Agree the contract, write failing tests, lock both, implement, verify.",
  roles: { paths: ["tests", "impl"], optional_paths: ["docs", "config"], commands: ["test", "check"] },
  initial: "design",
  stages: {
    design: { description: "Write the contract: scope, interfaces, and testable acceptance criteria.", next: ["tests"] },
    tests: { description: "Write tests that encode every acceptance criterion in the contract.", next: ["implement"] },
    implement: { description: "Implement until the locked tests pass. The contract and tests do not change.", next: ["verify"] },
    verify: { description: "Run the full suite and static checks. No further changes.", next: ["implement", "done"] },
    done: { terminal: true },
  },
  scope: {
    design: { write: ["contract", "docs"] },
    tests: { write: ["tests", "config"] },
    implement: { write: ["impl", "docs", "config"] },
    verify: { write: [] },
  },
  transitions: {
    "design -> tests": [
      { artifact: { role: "contract", nonempty: true } },
      { review: "The contract states acceptance criteria concretely enough to test." },
      { approval: "user" },
    ],
    "tests -> implement": [
      { changed: "tests" },
      { run: "test", expect: "fail" },
      { review: "The tests encode every acceptance criterion in the contract and fail because the behavior is missing." },
    ],
    "implement -> verify": [
      { run: "test", expect: "pass" },
      { written_before: { first: "tests", then: "impl" } },
    ],
    "verify -> implement": [],
    "verify -> done": [
      { run: "check", expect: "pass" },
      { review: "The implementation matches the contract with no unrequested behavior." },
    ],
  },
  locks: [{ roles: ["contract", "tests"], at: "tests -> implement" }],
}

describe("built-in catalogue — exact companion ports", () => {
  test("tdd matches the companion catalog verbatim", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.tier).toBe("builtin")
    expect(found.definition).toEqual(tddExpected)
  })

  test("bug-fix matches the companion catalog verbatim", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const found = await resolveDefinition({ name: "bug-fix", worktree, mode: "enforce" })
    expect(found.definition).toEqual(bugFixExpected)
  })

  test("scope-guard matches the companion catalog verbatim", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const found = await resolveDefinition({ name: "scope-guard", worktree, mode: "advisory" })
    expect(found.definition).toEqual(scopeGuardExpected)
  })

  test("contract-lock matches the companion catalog verbatim", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const found = await resolveDefinition({ name: "contract-lock", worktree, mode: "enforce" })
    expect(found.definition).toEqual(contractLockExpected)
  })
})

describe("schema validation", () => {
  test("a valid multi-stage definition resolves from the project tier with its path recorded", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const path = await writeWorkflow(worktree, "custom-flow", customFlow())
    const found = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.tier).toBe("project")
    expect(found.path).toBe(path)
  })

  test("JSONC comments and trailing commas are tolerated", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "commented",
      `{
        // definition format version
        "format": 1,
        "name": "commented",
        "description": "Comment tolerance.",
        "roles": { "paths": [], "optional_paths": [], "commands": [] },
        "initial": "work",
        "stages": { "work": { "description": "One stage." } },
        "scope": {},
        "transitions": {},
        "locks": [],
      }`,
    )
    const found = await resolveDefinition({ name: "commented", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
  })

  test("the implicit contract role is usable in scope and locks without declaration", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "uses-contract",
      customFlow({
        name: "uses-contract",
        scope: { ...customFlow().scope, red: { write: ["tests", "docs", "contract"] } },
        locks: [{ roles: ["contract", "tests"], at: "red -> green" }],
      }),
    )
    const found = await resolveDefinition({ name: "uses-contract", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
  })

  test("unknown fields are rejected at the top level and inside stages, named in the error", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "bad-top", customFlow({ name: "bad-top", banana: 1 }))
    await expect(resolveDefinition({ name: "bad-top", worktree, mode: "enforce" })).rejects.toThrow(/banana/)
    await writeWorkflow(
      worktree,
      "bad-stage",
      customFlow({ name: "bad-stage", stages: { ...customFlow().stages, red: { description: "x", next: ["green"], colour: "blue" } } }),
    )
    await expect(resolveDefinition({ name: "bad-stage", worktree, mode: "enforce" })).rejects.toThrow(/colour/)
  })

  test("name must match the file name and the format must be supported", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "mismatch", customFlow({ name: "different-name" }))
    await expect(resolveDefinition({ name: "mismatch", worktree, mode: "enforce" })).rejects.toThrow(/name/)
    await writeWorkflow(worktree, "future", customFlow({ name: "future", format: 2 }))
    await expect(resolveDefinition({ name: "future", worktree, mode: "enforce" })).rejects.toThrow(/format/)
  })

  test("initial or next naming an unknown stage is rejected with the stage named", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "bad-initial", customFlow({ name: "bad-initial", initial: "nowhere" }))
    await expect(resolveDefinition({ name: "bad-initial", worktree, mode: "enforce" })).rejects.toThrow(/nowhere/)
    await writeWorkflow(
      worktree,
      "bad-next",
      customFlow({ name: "bad-next", stages: { ...customFlow().stages, red: { description: "x", next: ["atlantis"] } } }),
    )
    await expect(resolveDefinition({ name: "bad-next", worktree, mode: "enforce" })).rejects.toThrow(/atlantis/)
  })

  test("scope naming an unknown stage and a lock at an undeclared edge are rejected, named", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "scope-unknown",
      customFlow({ name: "scope-unknown", scope: { ...customFlow().scope, atlantis: { write: ["tests"] } } }),
    )
    await expect(resolveDefinition({ name: "scope-unknown", worktree, mode: "enforce" })).rejects.toThrow(/atlantis/)
    await writeWorkflow(
      worktree,
      "lock-unknown",
      customFlow({ name: "lock-unknown", locks: [{ roles: ["tests"], at: "red -> done" }] }),
    )
    await expect(resolveDefinition({ name: "lock-unknown", worktree, mode: "enforce" })).rejects.toThrow(/red -> done/)
  })

  test("transition keys must equal the set of declared edges, in both directions", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const missing = customFlow()
    delete (missing.transitions as any)["green -> done"]
    await writeWorkflow(worktree, "missing-key", missing)
    await expect(resolveDefinition({ name: "missing-key", worktree, mode: "enforce" })).rejects.toThrow(/green -> done/)
    const extra = customFlow({ name: "extra-key" })
    ;(extra.transitions as any)["red -> done"] = []
    await writeWorkflow(worktree, "extra-key", extra)
    await expect(resolveDefinition({ name: "extra-key", worktree, mode: "enforce" })).rejects.toThrow(/red -> done/)
  })

  test("unknown rule primitives and unknown roles are rejected, named", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "bad-primitive",
      customFlow({ name: "bad-primitive", transitions: { ...customFlow().transitions, "green -> done": [{ levitate: true }] } }),
    )
    await expect(resolveDefinition({ name: "bad-primitive", worktree, mode: "enforce" })).rejects.toThrow(/levitate/)
    await writeWorkflow(
      worktree,
      "bad-role",
      customFlow({ name: "bad-role", scope: { ...customFlow().scope, green: { write: ["mystery"] } } }),
    )
    await expect(resolveDefinition({ name: "bad-role", worktree, mode: "enforce" })).rejects.toThrow(/mystery/)
    await writeWorkflow(
      worktree,
      "bad-command",
      customFlow({ name: "bad-command", transitions: { ...customFlow().transitions, "green -> done": [{ run: "lint", expect: "pass" }] } }),
    )
    await expect(resolveDefinition({ name: "bad-command", worktree, mode: "enforce" })).rejects.toThrow(/lint/)
  })

  test("a changed rule naming an optional role is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "changed-optional",
      customFlow({ name: "changed-optional", transitions: { ...customFlow().transitions, "red -> green": [{ changed: "docs" }] } }),
    )
    await expect(resolveDefinition({ name: "changed-optional", worktree, mode: "enforce" })).rejects.toThrow(/docs/)
  })

  test("an unreachable stage is rejected; a non-terminal stage with empty next is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const island = customFlow({ name: "island", stages: { ...customFlow().stages, island: { description: "Nowhere." } } })
    await writeWorkflow(worktree, "island", island)
    await expect(resolveDefinition({ name: "island", worktree, mode: "enforce" })).rejects.toThrow(/island/)
    const deadEnd = customFlow({
      name: "dead-end",
      stages: { red: { description: "x", next: [] }, green: { description: "y", next: ["done"] }, done: { terminal: true } },
      transitions: { "green -> done": [{ run: "test", expect: "pass" }] },
    })
    await writeWorkflow(worktree, "dead-end", deadEnd)
    await expect(resolveDefinition({ name: "dead-end", worktree, mode: "enforce" })).rejects.toThrow(/red/)
  })

  test("a single-stage workflow with no edges is valid", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "solo", {
      format: 1,
      name: "solo",
      description: "One stage.",
      roles: { paths: [], optional_paths: [], commands: [] },
      initial: "work",
      stages: { work: { description: "Do the work." } },
      scope: {},
      transitions: {},
      locks: [],
    })
    const found = await resolveDefinition({ name: "solo", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
  })

  test("every run rule must set expect; the initial stage may not set starts_cycle false", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "no-expect",
      customFlow({ name: "no-expect", transitions: { ...customFlow().transitions, "green -> done": [{ run: "test" }] } }),
    )
    await expect(resolveDefinition({ name: "no-expect", worktree, mode: "enforce" })).rejects.toThrow(/expect/)
    await writeWorkflow(
      worktree,
      "initial-false",
      customFlow({ name: "initial-false", stages: { ...customFlow().stages, red: { description: "x", next: ["green"], starts_cycle: false } } }),
    )
    await expect(resolveDefinition({ name: "initial-false", worktree, mode: "enforce" })).rejects.toThrow(/starts_cycle/)
    const cyclical = customFlow({
      name: "cyclical",
      stages: { ...customFlow().stages, green: { description: "y", next: ["done"], starts_cycle: true } },
    })
    await writeWorkflow(worktree, "cyclical", cyclical)
    const found = await resolveDefinition({ name: "cyclical", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
  })

  test("start rules accept only run, artifact, committed, and approval; committed may not set since", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "start-changed", customFlow({ name: "start-changed", start: [{ changed: "tests" }] }))
    await expect(resolveDefinition({ name: "start-changed", worktree, mode: "enforce" })).rejects.toThrow(/start/)
    await writeWorkflow(
      worktree,
      "start-since",
      customFlow({ name: "start-since", start: [{ committed: "tests", since: "stage" }] }),
    )
    await expect(resolveDefinition({ name: "start-since", worktree, mode: "enforce" })).rejects.toThrow(/since/)
  })

  test("lock release must be a declared transition key that follows its at; at may be start", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "release-unknown",
      customFlow({ name: "release-unknown", locks: [{ roles: ["tests"], at: "red -> green", release: "red -> done" }] }),
    )
    await expect(resolveDefinition({ name: "release-unknown", worktree, mode: "enforce" })).rejects.toThrow(/red -> done/)
    await writeWorkflow(
      worktree,
      "release-before",
      customFlow({ name: "release-before", locks: [{ roles: ["tests"], at: "green -> done", release: "red -> green" }] }),
    )
    await expect(resolveDefinition({ name: "release-before", worktree, mode: "enforce" })).rejects.toThrow(/release/)
    await writeWorkflow(worktree, "lock-at-start", customFlow({ name: "lock-at-start", locks: [{ roles: ["tests"], at: "start" }] }))
    const found = await resolveDefinition({ name: "lock-at-start", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
  })

  test("a malformed definition file is an error in every mode, not an absence", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "broken", customFlow({ name: "broken", banana: 1 }))
    await expect(resolveDefinition({ name: "broken", worktree, mode: "advisory" })).rejects.toThrow(/banana/)
  })
})

describe("names, tiers, and resolution", () => {
  test("the name grammar rejects invalid forms in every mode", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    for (const name of ["Bad_Name", "../escape", "", "weird:tdd", ":tdd", "tdd:"]) {
      await expect(resolveDefinition({ name, worktree, mode: "enforce" })).rejects.toThrow()
    }
  })

  test("a qualified name selects its tier and skips the search", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "tdd", customFlow({ name: "tdd" }))
    const found = await resolveDefinition({ name: "builtin:tdd", worktree, mode: "enforce" })
    expect(found.tier).toBe("builtin")
    expect(found.definition).toEqual(tddExpected)
    const projectFound = await resolveDefinition({ name: "project:tdd", worktree, mode: "enforce" })
    expect(projectFound.tier).toBe("project")
  })

  test("a qualified name whose file is missing follows the floor: absent below enforce, error in enforce", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const absent = await resolveDefinition({ name: "project:ghost", worktree, mode: "advisory" })
    expect(absent.status).toBe("absent")
    await expect(resolveDefinition({ name: "project:ghost", worktree, mode: "enforce" })).rejects.toThrow(/ghost/)
  })

  test("unqualified search order: project shadows builtin, first match wins, tier recorded", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "tdd", customFlow({ name: "tdd", description: "Project variant." }))
    const found = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(found.tier).toBe("project")
    expect(found.definition.description).toBe("Project variant.")
  })

  test("the user tier is searched after project and before builtin", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const userRoot = await temporaryDirectory()
    await mkdir(join(userRoot, "workflows"), { recursive: true })
    await writeFile(
      join(userRoot, "workflows", "scope-guard.jsonc"),
      JSON.stringify({ ...scopeGuardExpected, description: "User variant." }, null, 2),
    )
    await writeWorkflow(worktree, "scope-guard", { ...scopeGuardExpected, description: "Project variant." })
    const projectWins = await resolveDefinition({ name: "scope-guard", worktree, userRoot, mode: "enforce" })
    expect(projectWins.tier).toBe("project")
    expect(projectWins.definition.description).toBe("Project variant.")
    await rm(join(worktree, ".opencode", "workflows", "scope-guard.jsonc"))
    const userWins = await resolveDefinition({ name: "scope-guard", worktree, userRoot, mode: "enforce" })
    expect(userWins.tier).toBe("user")
    expect(userWins.definition.description).toBe("User variant.")
  })

  test("an unresolvable name is absent below enforce", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    for (const mode of ["advisory", "steer"] as const) {
      const found = await resolveDefinition({ name: "no-such-flow", worktree, mode })
      expect(found.status).toBe("absent")
    }
  })

  test("an unresolvable name in enforce fails closed listing the paths tried", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await expect(resolveDefinition({ name: "no-such-flow", worktree, mode: "enforce" })).rejects.toThrow(
      /\.opencode\/workflows\/no-such-flow\.jsonc/,
    )
  })
})

describe("pins", () => {
  test("recordPins records tier, path, and the full file hash, plus the policy hash", async () => {
    const { resolveDefinition, recordPins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const path = await writeWorkflow(worktree, "custom-flow", customFlow())
    const resolved = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    const pins = recordPins({ resolved, policySha256: "policyabc" })
    expect(pins.workflow.name).toBe("custom-flow")
    expect(pins.workflow.tier).toBe("project")
    expect(pins.workflow.path).toBe(path)
    expect(pins.workflow.sha256).toBe(createHash("sha256").update(await readFile(path)).digest("hex"))
    expect(pins.policySha256).toBe("policyabc")
  })

  test("the definition hash covers the whole resolved definition, not just name and stages", async () => {
    const { resolveDefinition, recordPins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "custom-flow", customFlow())
    const first = recordPins({ resolved: await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" }), policySha256: "x" })
    await writeWorkflow(
      worktree,
      "custom-flow",
      customFlow({
        transitions: {
          ...customFlow().transitions,
          "green -> done": [{ run: "test", expect: "pass" }, { review: "An extra rubric." }],
        },
      }),
    )
    const second = recordPins({ resolved: await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" }), policySha256: "x" })
    // Same name, same stages, same description: only a transition rule
    // changed, so a hash over name and stages alone would be equal.
    expect(first.workflow.name).toBe(second.workflow.name)
    expect(first.workflow.sha256).not.toBe(second.workflow.sha256)
  })

  test("re-resolution of an unchanged definition matches the pins", async () => {
    const { resolveDefinition, recordPins, reResolvePins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "custom-flow", customFlow())
    const resolved = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    const pins = recordPins({ resolved, policySha256: "x" })
    const again = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    expect(reResolvePins({ pins, resolved: again, policySha256: "x" }).match).toBe(true)
  })

  test("a changed definition file is a mismatch naming what changed", async () => {
    const { resolveDefinition, recordPins, reResolvePins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "custom-flow", customFlow())
    const pins = recordPins({ resolved: await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" }), policySha256: "x" })
    await writeWorkflow(worktree, "custom-flow", customFlow({ description: "Edited." }))
    const again = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    const result = reResolvePins({ pins, resolved: again, policySha256: "x" })
    expect(result.match).toBe(false)
    expect(result.changed).toContain("sha256")
    expect(result.message).toMatch(/custom-flow/)
  })

  test("a project file added later that shadows the pinned builtin is a mismatch", async () => {
    const { resolveDefinition, recordPins, reResolvePins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const pins = recordPins({ resolved: await resolveDefinition({ name: "tdd", worktree, mode: "enforce" }), policySha256: "x" })
    await writeWorkflow(worktree, "tdd", customFlow({ name: "tdd" }))
    const again = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    const result = reResolvePins({ pins, resolved: again, policySha256: "x" })
    expect(result.match).toBe(false)
    expect(result.changed).toContain("tier")
  })

  test("a changed policy hash is a mismatch naming the policy", async () => {
    const { resolveDefinition, recordPins, reResolvePins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "custom-flow", customFlow())
    const resolved = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    const pins = recordPins({ resolved, policySha256: "old-policy" })
    const unchanged = reResolvePins({ pins, resolved, policySha256: "old-policy" })
    expect(unchanged.match).toBe(true)
    const result = reResolvePins({ pins, resolved, policySha256: "new-policy" })
    expect(result.match).toBe(false)
    expect(result.changed).toContain("policySha256")
  })

  test("reload records old and new pins and rejects a new definition lacking the current stage", async () => {
    const { resolveDefinition, recordPins, reloadPins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "custom-flow", customFlow())
    const pins = recordPins({ resolved: await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" }), policySha256: "x" })
    await writeWorkflow(worktree, "custom-flow", customFlow({ description: "Edited." }))
    const again = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    const reload = reloadPins({ pins, resolved: again, currentStage: "red" })
    expect(reload.old.workflow.sha256).toBe(pins.workflow.sha256)
    expect(reload.new.workflow.sha256).toBe(again.sha256)
    const narrowed = {
      format: 1,
      name: "custom-flow",
      description: "Narrowed.",
      roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
      initial: "green",
      stages: {
        green: { description: "Make them pass.", next: ["done"] },
        done: { terminal: true },
      },
      scope: { green: { write: ["impl"] } },
      transitions: { "green -> done": [{ run: "test", expect: "pass" }] },
      locks: [],
    }
    await writeWorkflow(worktree, "custom-flow", narrowed)
    const narrowResolved = await resolveDefinition({ name: "custom-flow", worktree, mode: "enforce" })
    expect(() => reloadPins({ pins, resolved: narrowResolved, currentStage: "red" })).toThrow(/red/)
  })
})

describe("extends — single parent, no chains", () => {
  test("a child inherits the parent's shape and overrides its own named fields", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "base", customFlow({ name: "base" }))
    await writeWorkflow(worktree, "child", { extends: "base", name: "child", description: "Child variant." })
    const found = await resolveDefinition({ name: "child", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.description).toBe("Child variant.")
    expect(found.definition.stages).toEqual(customFlow({ name: "base" }).stages)
    expect(found.definition.name).toBe("child")
  })

  test("extends with more than one parent is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "base", customFlow({ name: "base" }))
    await writeWorkflow(worktree, "greedy", { extends: ["base", "tdd"], name: "greedy" })
    await expect(resolveDefinition({ name: "greedy", worktree, mode: "enforce" })).rejects.toThrow(/parent/)
  })

  test("a transitive chain is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "grandparent", customFlow({ name: "grandparent" }))
    await writeWorkflow(worktree, "parent", { extends: "grandparent", name: "parent" })
    await writeWorkflow(worktree, "child-of-parent", { extends: "parent", name: "child-of-parent" })
    await expect(resolveDefinition({ name: "child-of-parent", worktree, mode: "enforce" })).rejects.toThrow(/chain/)
  })

  test("a child whose override makes the merged definition invalid is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "base", customFlow({ name: "base" }))
    await writeWorkflow(worktree, "broken-child", { extends: "base", name: "broken-child", initial: "nowhere" })
    await expect(resolveDefinition({ name: "broken-child", worktree, mode: "enforce" })).rejects.toThrow(/nowhere/)
  })
})

describe("overrides — overridable built-in parameters", () => {
  test("an override changes the effective definition and is recorded alongside the pin", async () => {
    const { resolveDefinition, recordPins } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const overridden = await resolveDefinition({
      name: "bug-fix",
      worktree,
      mode: "enforce",
      overrides: { diff_budget: { files: 3 } },
    })
    const rule = (overridden.definition.transitions as any)["fix -> verify"].find((r: any) => r.diff_budget)
    expect(rule.diff_budget.files).toBe(3)
    expect(rule.diff_budget.lines).toBe(150)
    const pins = recordPins({ resolved: overridden, policySha256: "x" })
    expect(pins.overrides).toEqual({ diff_budget: { files: 3 } })
    const fresh = await resolveDefinition({ name: "bug-fix", worktree, mode: "enforce" })
    const freshRule = (fresh.definition.transitions as any)["fix -> verify"].find((r: any) => r.diff_budget)
    expect(freshRule.diff_budget.files).toBe(5)
  })
})

describe("parts — host role bindings", () => {
  test("with no parts declared, the four host defaults bind", async () => {
    const { resolveRoles } = await import("./definition.ts")
    const roles = resolveRoles({ definition: customFlow() })
    expect(roles).toEqual({
      implementer: "build",
      reviewer: "workflow-reviewer",
      test: "test",
      committer: "commit",
    })
  })

  test("declared parts are bound to their host agents", async () => {
    const { resolveRoles } = await import("./definition.ts")
    const roles = resolveRoles({ definition: customFlow({ parts: ["implementer", "reviewer"] }) })
    expect(roles).toEqual({ implementer: "build", reviewer: "workflow-reviewer" })
  })

  test("a definition naming an unknown part is rejected — the engine does not invent agents", async () => {
    const { resolveRoles } = await import("./definition.ts")
    expect(() => resolveRoles({ definition: customFlow({ parts: ["banana"] }) })).toThrow(/banana/)
  })
})

describe("policy bindings", () => {
  // A34 (2026-12-07) — schema fix: `workflow` is the definition
  // pointer (matching the Companion); the old free-form `workflow`
  // label is gone (nothing read it) and `playbook` is removed with no
  // alias (it fails as an unknown field). Original fixtures below
  // used the label+playbook pair.
  test("parseWorkflowPolicy accepts the workflow pointer and path/command bindings", async () => {
    const { parseWorkflowPolicy } = await import("./policy.ts")
    const parsed: any = parseWorkflowPolicy(`{
      "enabled": true,
      "mode": "enforce",
      "workflow": "tdd",
      "version": 1,
      "contract": "docs/contract.md",
      "paths": { "tests": ["test/**"], "impl": ["src/**"] },
      "commands": { "test": "bun test" },
    }`)
    expect(parsed.workflow).toBe("tdd")
    expect(parsed.paths).toEqual({ tests: ["test/**"], impl: ["src/**"] })
    expect(parsed.commands).toEqual({ test: "bun test" })
  })

  test("a path role with an empty glob list and an empty command string are rejected", async () => {
    const { parseWorkflowPolicy } = await import("./policy.ts")
    // parseWorkflowPolicy is synchronous: an async rejects-matcher around
    // it can never go green. Both cases use the sync form; the command
    // case runs first so RED fails on a missing-validation reason rather
    // than on a vacuous unknown-field match.
    expect(() =>
      parseWorkflowPolicy(`{
        "enabled": true, "mode": "enforce", "workflow": "tdd", "version": 1,
        "contract": "docs/c.md",
        "paths": { "tests": ["test/**"] }, "commands": { "test": "" },
      }`),
    ).toThrow(/command/)
    expect(() =>
      parseWorkflowPolicy(`{
        "enabled": true, "mode": "enforce", "workflow": "tdd", "version": 1,
        "contract": "docs/c.md",
        "paths": { "tests": [] }, "commands": { "test": "bun test" },
      }`),
    ).toThrow(/paths/)
  })

  test("the removed playbook field fails as an unknown policy field", async () => {
    const { parseWorkflowPolicy } = await import("./policy.ts")
    expect(() =>
      parseWorkflowPolicy(`{
        "enabled": true, "mode": "steer", "version": 1,
        "contract": "docs/contract.md",
        "playbook": "tdd",
      }`),
    ).toThrow(/Unknown policy field: playbook/)
  })

  test("regression guard: a config-free policy parses unchanged", async () => {
    const { parseWorkflowPolicy } = await import("./policy.ts")
    const parsed: any = parseWorkflowPolicy(`{
      "enabled": true,
      "mode": "advisory",
      "version": 1,
      "contract": "docs/contract.md",
    }`)
    expect(parsed.workflow).toBeUndefined()
    expect(parsed.mode).toBe("advisory")
  })

  test("validateBindings rejects a required role the policy leaves unbound, naming it", async () => {
    const { resolveDefinition, validateBindings } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(() =>
      validateBindings({
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"] }, commands: { test: "bun test" } },
      }),
    ).toThrow(/impl/)
  })

  test("validateBindings rejects an unbound command role, naming it", async () => {
    const { resolveDefinition, validateBindings } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const resolved = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(() =>
      validateBindings({
        definition: resolved.definition,
        policy: { paths: { tests: ["test/**"], impl: ["src/**"] }, commands: {} },
      }),
    ).toThrow(/test/)
  })

  test("validateBindings passes a fully bound tdd and a binding-free scope-guard", async () => {
    const { resolveDefinition, validateBindings } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const tdd = await resolveDefinition({ name: "tdd", worktree, mode: "enforce" })
    expect(
      validateBindings({
        definition: tdd.definition,
        policy: {
          paths: { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.toml"] },
          commands: { test: "bun test" },
        },
      }),
    ).toBe(true)
    const guard = await resolveDefinition({ name: "scope-guard", worktree, mode: "advisory" })
    expect(validateBindings({ definition: guard.definition, policy: {} })).toBe(true)
  })
})

describe("config-read hardening (§2.1)", () => {
  test("a symlink resolving outside the worktree is rejected, naming the file", async () => {
    const { readConfigFile } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const outside = await temporaryDirectory()
    const target = join(outside, "real.jsonc")
    await writeFile(target, "{}")
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    await symlink(target, join(worktree, ".opencode", "workflows", "linked.jsonc"))
    await expect(readConfigFile(join(worktree, ".opencode", "workflows", "linked.jsonc"), worktree)).rejects.toThrow(
      /linked\.jsonc/,
    )
  })

  test("a directory at the path is rejected as a non-regular file", async () => {
    const { readConfigFile } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await mkdir(join(worktree, "adir"), { recursive: true })
    await expect(readConfigFile(join(worktree, "adir"), worktree)).rejects.toThrow(/regular|directory/i)
  })

  test("a file over 1 MiB is rejected", async () => {
    const { readConfigFile } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const big = join(worktree, "big.jsonc")
    await writeFile(big, "x".repeat(1024 * 1024 + 1))
    await expect(readConfigFile(big, worktree)).rejects.toThrow(/1 MiB|size/i)
  })

  test("invalid UTF-8 is rejected", async () => {
    const { readConfigFile } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const bad = join(worktree, "bad.jsonc")
    await writeFile(bad, Buffer.from([0xff, 0xfe, 0xfd]))
    await expect(readConfigFile(bad, worktree)).rejects.toThrow(/UTF-8/)
  })

  test("the hash is computed over the bytes exactly as read", async () => {
    const { readConfigFile } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const path = join(worktree, "hashed.jsonc")
    const raw = Buffer.from("héllo // comment\n", "utf8")
    await writeFile(path, raw)
    const read = await readConfigFile(path, worktree)
    expect(read.sha256).toBe(createHash("sha256").update(raw).digest("hex"))
    expect(read.text).toBe("héllo // comment\n")
  })

  test("resolving a definition that is a symlink outside the worktree fails closed in every mode", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    const outside = await temporaryDirectory()
    const target = join(outside, "evil.jsonc")
    await writeFile(target, JSON.stringify(customFlow({ name: "evil" }), null, 2))
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    await symlink(target, join(worktree, ".opencode", "workflows", "evil.jsonc"))
    await expect(resolveDefinition({ name: "evil", worktree, mode: "advisory" })).rejects.toThrow(/evil/)
    await expect(resolveDefinition({ name: "evil", worktree, mode: "enforce" })).rejects.toThrow(/evil/)
  })
})

describe("driven stages (Amendment A23)", () => {
  // Amendment A23 (increment 10): stages gain optional
  // driven: "user" | "agent" (contract §12). Absent means agent —
  // current behavior preserved, no default filled in (built-in
  // deep-equals stay byte-identical). Invalid values fail closed
  // at validation, naming the stage.
  test("a user-driven stage validates and resolves through", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "driven-user",
      customFlow({
        name: "driven-user",
        stages: {
          red: { description: "Shape.", next: ["green"], driven: "user" },
          green: { description: "Build.", next: ["done"] },
          done: { terminal: true },
        },
      }),
    )
    const found = await resolveDefinition({ name: "driven-user", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.stages.red.driven).toBe("user")
  })

  test("an agent-driven stage validates", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "driven-agent",
      customFlow({
        name: "driven-agent",
        stages: {
          red: { description: "Shape.", next: ["green"], driven: "agent" },
          green: { description: "Build.", next: ["done"] },
          done: { terminal: true },
        },
      }),
    )
    const found = await resolveDefinition({ name: "driven-agent", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.stages.red.driven).toBe("agent")
  })

  test("an invalid driven value fails closed naming the stage", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(
      worktree,
      "driven-bad",
      customFlow({
        name: "driven-bad",
        stages: {
          red: { description: "Shape.", next: ["green"], driven: "sometimes" },
          green: { description: "Build.", next: ["done"] },
          done: { terminal: true },
        },
      }),
    )
    await expect(resolveDefinition({ name: "driven-bad", worktree, mode: "enforce" })).rejects.toThrow(/invalid driven.*red|red.*invalid driven/i)
  })

  test("absent driven resolves without the field (agent is the runtime default)", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const worktree = await temporaryDirectory()
    await writeWorkflow(worktree, "driven-absent", customFlow({ name: "driven-absent" }))
    const found = await resolveDefinition({ name: "driven-absent", worktree, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.stages.red.driven).toBeUndefined()
  })
})
