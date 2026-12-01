// Phase 4 RED suite, part 1 — definitions, instances, snapshots.
// Written RED against docs/phase-ratchet/workflow-supervisor-phase-4.md
// (§§2-5, 15-16): 14 tests pinning new behavior on missing surfaces
// (definition.ts, instance.ts) plus one new-behavior assertion on the
// existing policy loader. No implementation modules touched.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

function definitionPath(directory: string, name: string): string {
  return join(directory, ".opencode", "definitions", `${name}.jsonc`)
}

async function writeDefinition(directory: string, name: string, value: unknown): Promise<void> {
  const path = definitionPath(directory, name)
  await mkdir(join(directory, ".opencode", "definitions"), { recursive: true })
  await writeFile(path, JSON.stringify(value, null, 2))
}

function tddDefinition(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    name: "team-tdd",
    stages: [{ name: "scaffold" }, { name: "red" }, { name: "green" }],
    initial: "scaffold",
    transitions: [
      { from: "scaffold", to: "red", rules: [] },
      { from: "red", to: "green", rules: [{ run: "test", expect: "fail" }] },
    ],
    ...overrides,
  }
}

describe("definition resolution", () => {
  test("a named built-in resolves with no definition file on disk", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd", directory, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.stages.length).toBeGreaterThan(0)
    expect(found.source).toBe("builtin")
  })

  test("an unresolvable name below enforce is an absence, never an error", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd-lite", directory, mode: "advisory" })
    expect(found.status).toBe("absent")
  })

  test("an unresolvable name in enforce fails closed", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await expect(resolveDefinition({ name: "tdd-lite", directory, mode: "enforce" })).rejects.toThrow()
  })

  test("a file-based definition loads and validates", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await writeDefinition(directory, "team-tdd", tddDefinition())
    const found = await resolveDefinition({ name: "team-tdd", directory, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.initial).toBe("scaffold")
  })

  test("a transition to an unknown stage is a validation error naming the stage", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await writeDefinition(
      directory,
      "broken",
      tddDefinition({ transitions: [{ from: "scaffold", to: "nowhere", rules: [] }] }),
    )
    await expect(resolveDefinition({ name: "broken", directory, mode: "enforce" })).rejects.toThrow(/nowhere/)
  })

  test("an unknown rule primitive is a validation error", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await writeDefinition(
      directory,
      "broken",
      tddDefinition({ transitions: [{ from: "scaffold", to: "red", rules: [{ levitate: true }] }] }),
    )
    await expect(resolveDefinition({ name: "broken", directory, mode: "enforce" })).rejects.toThrow()
  })

  test("overrides are recorded alongside the pin", async () => {
    const { resolveDefinition, recordPins } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({
      name: "tdd",
      directory,
      mode: "enforce",
      overrides: { commands: { test: "bun run check" } },
    })
    expect(found.status).toBe("found")
    const pins = recordPins({ definition: found.definition, policyHash: "abc123" })
    expect(pins.overrides).toEqual({ commands: { test: "bun run check" } })
  })

  test("extends accepts one parent and rejects a second", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await writeDefinition(directory, "base", tddDefinition())
    await writeDefinition(directory, "child", { extends: "base" })
    const found = await resolveDefinition({ name: "child", directory, mode: "enforce" })
    expect(found.status).toBe("found")
    expect(found.definition.stages.length).toBeGreaterThan(0)
    await writeDefinition(directory, "greedy", { extends: ["base", "tdd"] })
    await expect(resolveDefinition({ name: "greedy", directory, mode: "enforce" })).rejects.toThrow(/parent/)
  })

  test("a transitive extends chain is rejected", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    await writeDefinition(directory, "grandparent", tddDefinition())
    await writeDefinition(directory, "parent", { extends: "grandparent" })
    await writeDefinition(directory, "child", { extends: "parent" })
    await expect(resolveDefinition({ name: "child", directory, mode: "enforce" })).rejects.toThrow(/chain/)
  })

  test("role bindings resolve playbook roles to host agents", async () => {
    const { resolveRoles, resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd", directory, mode: "enforce" })
    const roles = resolveRoles(found.definition)
    expect(roles.implementer).toBe("build")
    expect(roles.reviewer).toBe("workflow-reviewer")
    expect(roles.testRunner).toBe("test")
    expect(roles.committer).toBe("commit")
  })

  test("the scope-guard built-in has one stage and no path or command roles", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "scope-guard", directory, mode: "advisory" })
    expect(found.status).toBe("found")
    expect(found.definition.stages).toHaveLength(1)
    expect(found.definition.pathRoles ?? []).toEqual([])
    expect(found.definition.commandRoles ?? []).toEqual([])
  })

  test("the policy loader accepts a playbook pointer with no definition file", async () => {
    const { parseWorkflowPolicy } = await import("./policy.ts")
    const parsed = parseWorkflowPolicy(`{
      "enabled": true,
      "mode": "steer",
      "workflow": "contract-tests-lock-verify",
      "version": 1,
      "contract": "docs/contract.md",
      "playbook": "tdd",
    }`)
    expect((parsed as any).playbook).toBe("tdd")
  })
})

describe("instance lifecycle and snapshots", () => {
  test("start records baseline, pins, and begins cycle 1 in initial", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance } = await import("./instance.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd", directory, mode: "enforce" })
    const instance = await startInstance({ directory, definition: found.definition, policyHash: "abc123" })
    expect(instance.stage).toBe(found.definition.initial)
    expect(instance.cycle).toBe(1)
    expect(instance.pins.policyHash).toBe("abc123")
    expect(typeof instance.startedAt).toBe("string")
  })

  test("terminal entry ends supervision but keeps explicit review available", async () => {
    const { resolveDefinition } = await import("./definition.ts")
    const { startInstance, enterTerminal, supervised } = await import("./instance.ts")
    const directory = await temporaryDirectory()
    const found = await resolveDefinition({ name: "tdd", directory, mode: "enforce" })
    const instance = await startInstance({ directory, definition: found.definition, policyHash: "abc123" })
    const ended = await enterTerminal(instance, "done")
    expect(ended.status).toBe("ended")
    expect(supervised(ended, "turn")).toBe(false)
    expect(supervised(ended, "explicit")).toBe(true)
  })
})
