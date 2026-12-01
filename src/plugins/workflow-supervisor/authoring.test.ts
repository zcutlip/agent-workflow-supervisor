// Phase 4, Increment 2 — Definition authoring and catalogue. RED suite
// written against docs/phase-ratchet/workflow-supervisor-phase-4-plan.md
// (Increment 2) and workflow-supervisor-phase-4.md §2 (authoring, (g)):
// the skill drafts from the nearest built-in, the user approves before
// pins, and hand-written and third-party definitions remain fully valid.
//
// The increment's deliverables are shipped files, so the suite pins
// them where it chooses them to ship (the plan text names no paths;
// this suite's chosen acceptance surface): the four built-ins as
// schema-valid .jsonc fixtures in the package workflows/ directory,
// mirroring the companion's `<plugin root>/workflows/` layout
// (workflow-format.md §2.2), and the definition-authoring skill as
// markdown inside the plugin package. The skill is a prose artifact;
// its enumerated obligations are pinned by substring on this
// repository's own tracked file, locked with the suite — the three
// documented obligations (what the agent may draft, what the user must
// approve, what the validator enforces) and the first bullet's clauses
// (approver identity and timing, hand and third-party validity).
//
// 6 tests, all pinning new behavior on missing shipped files. No
// implementation exists for any of them.

import { afterEach, describe, expect, test } from "bun:test"
import { cp, mkdir, readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { cleanupTemporaryDirectories, temporaryDirectory } from "./contract-support.ts"

const BUILTIN_NAMES = ["scope-guard", "tdd", "bug-fix", "contract-lock"] as const

afterEach(async () => {
  await cleanupTemporaryDirectories()
})

describe("increment 2 — authoring catalogue", () => {
  test("the package workflows directory carries exactly the four built-ins", async () => {
    const entries = await readdir(join(import.meta.dir, "workflows"))
    expect(new Set(entries)).toEqual(new Set(BUILTIN_NAMES.map((name) => `${name}.jsonc`)))
  })

  for (const name of BUILTIN_NAMES) {
    test(`the ${name} catalogue file ships schema-valid and identical to the built-in`, async () => {
      const { resolveDefinition } = await import("./definition.ts")
      const worktree = await temporaryDirectory()
      const source = join(import.meta.dir, "workflows", `${name}.jsonc`)
      const directory = join(worktree, ".opencode", "workflows")
      await mkdir(directory, { recursive: true })
      await cp(source, join(directory, `${name}.jsonc`))
      // Loaded as a project-tier file: a user copying the catalogue entry
      // as a starting point gets a definition that validates on its own.
      const loaded = await resolveDefinition({ name, worktree, mode: "enforce" })
      expect(loaded.status).toBe("found")
      expect(loaded.tier).toBe("project")
      // And identical in shape to the built-in it mirrors.
      const builtin = await resolveDefinition({ name: `builtin:${name}`, worktree, mode: "enforce" })
      expect(builtin.status).toBe("found")
      expect(loaded.definition).toEqual(builtin.definition)
    })
  }

  test("the definition-authoring skill ships in-package with its contract obligations", async () => {
    const path = join(import.meta.dir, "skills", "definition-authoring", "SKILL.md")
    const text = await readFile(path, "utf8")
    expect(text.length).toBeGreaterThan(0)
    // The three documented obligations (plan bullet 3).
    expect(text).toContain("What the agent may draft")
    expect(text).toContain("What the user must approve")
    expect(text).toContain("What the validator enforces")
    // Bullet 1's clauses: drafting source, approver identity and timing,
    // hand and third-party validity.
    expect(text).toContain("nearest built-in")
    expect(text).toContain("The user approves the definition before it is pinned")
    expect(text).toContain("Hand-written and third-party definitions remain fully valid")
  })
})
