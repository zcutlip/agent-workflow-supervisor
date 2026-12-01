// Phase 4 — workflow definitions: loading, validation, pins, inheritance,
// role bindings. Contract: docs/phase-ratchet/workflow-supervisor-phase-4.md
// §§2, 15-16. Pure deterministic code; no model turns, no I/O beyond reading
// definition files.

import { createHash } from "node:crypto"
import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"

export type WorkflowMode = "off" | "advisory" | "steer" | "enforce"

export interface PlaybookDefinition {
  name: string
  stages: Array<{ name: string }>
  initial: string
  transitions: Array<{ from: string; to: string; rules: Array<Record<string, any>> }>
  pathRoles?: string[]
  commandRoles?: string[]
  overrides?: Record<string, any>
  [key: string]: any
}

export interface DefinitionResolution {
  status: "found" | "absent"
  definition?: PlaybookDefinition
  source?: "builtin" | "file"
}

const RULE_PRIMITIVES = ["run", "changed", "written_before", "diff_budget", "artifact", "committed", "review", "approval"]

const BUILTINS: Record<string, PlaybookDefinition> = {
  "scope-guard": {
    name: "scope-guard",
    stages: [{ name: "watch" }],
    initial: "watch",
    transitions: [],
    pathRoles: [],
    commandRoles: [],
  },
  tdd: {
    name: "tdd",
    stages: [{ name: "scaffold" }, { name: "red" }, { name: "green" }],
    initial: "scaffold",
    transitions: [
      { from: "scaffold", to: "red", rules: [] },
      { from: "red", to: "green", rules: [{ run: "test", expect: "pass" }] },
    ],
  },
  "bug-fix": {
    name: "bug-fix",
    stages: [{ name: "reproduce" }, { name: "fix" }, { name: "verify" }],
    initial: "reproduce",
    transitions: [
      { from: "reproduce", to: "fix", rules: [] },
      { from: "fix", to: "verify", rules: [{ run: "test", expect: "pass" }] },
    ],
  },
  "contract-lock": {
    name: "contract-lock",
    stages: [{ name: "draft" }, { name: "lock" }, { name: "verify" }],
    initial: "draft",
    transitions: [
      { from: "draft", to: "lock", rules: [] },
      { from: "lock", to: "verify", rules: [{ review: "contract" }] },
    ],
  },
}

function definitionFile(directory: string, name: string): string {
  return join(directory, ".opencode", "definitions", `${name}.jsonc`)
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export function validateDefinition(value: any): asserts value is PlaybookDefinition {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Definition must be an object")
  }
  if (!Array.isArray(value.stages) || value.stages.length === 0) {
    throw new Error("Definition must declare a non-empty stages list")
  }
  const names = new Set<string>()
  for (const stage of value.stages) {
    if (typeof stage?.name !== "string" || stage.name === "") throw new Error("Every stage needs a name")
    names.add(stage.name)
  }
  if (typeof value.initial !== "string" || !names.has(value.initial)) {
    throw new Error(`Unknown initial stage: ${String(value.initial)}`)
  }
  if (!Array.isArray(value.transitions)) throw new Error("Definition must declare a transitions list")
  for (const transition of value.transitions) {
    if (!names.has(transition?.from)) throw new Error(`Unknown transition source stage: ${String(transition?.from)}`)
    if (!names.has(transition?.to)) throw new Error(`Unknown transition target stage: ${String(transition?.to)}`)
    if (!Array.isArray(transition?.rules)) throw new Error(`Transition ${transition.from}->${transition.to} needs a rules list`)
    for (const rule of transition.rules) {
      if (typeof rule !== "object" || rule === null) throw new Error("Every rule must be an object")
      const known = Object.keys(rule).some((key) => RULE_PRIMITIVES.includes(key))
      if (!known) throw new Error(`Unknown rule primitive in: ${JSON.stringify(rule)}`)
    }
  }
}

async function loadFileDefinition(directory: string, name: string, seen: string[] = []): Promise<PlaybookDefinition> {
  if (seen.includes(name)) throw new Error(`Definition inheritance chain detected: ${[...seen, name].join(" -> ")}`)
  const raw = await readFile(definitionFile(directory, name), "utf8")
  const value = JSON.parse(raw)
  if (typeof value.extends === "string") {
    if (seen.length > 0) {
      throw new Error(`Transitive inheritance chain is not supported: ${[...seen, name].join(" -> ")}`)
    }
    const parent = await resolveParent(directory, value.extends, [...seen, name])
    const { extends: _ignored, ...rest } = value
    return { ...parent, ...rest, name: value.name ?? parent.name }
  }
  if (Array.isArray(value.extends)) {
    throw new Error("A definition takes one parent, not several — multiple inheritance is not supported")
  }
  validateDefinition(value)
  return value
}

async function resolveParent(directory: string, name: string, seen: string[]): Promise<PlaybookDefinition> {
  if (BUILTINS[name] !== undefined) return structuredClone(BUILTINS[name])
  return loadFileDefinition(directory, name, seen)
}

export async function resolveDefinition(input: {
  name: string
  directory: string
  mode: WorkflowMode
  overrides?: Record<string, any>
}): Promise<DefinitionResolution> {
  const builtin = BUILTINS[input.name]
  if (builtin !== undefined) {
    const definition = structuredClone(builtin) as PlaybookDefinition
    if (input.overrides !== undefined) definition.overrides = input.overrides
    return { status: "found", definition, source: "builtin" }
  }
  if (!(await fileExists(definitionFile(input.directory, input.name)))) {
    if (input.mode === "enforce") {
      throw new Error(`Unresolvable workflow definition in enforce mode: ${input.name}`)
    }
    return { status: "absent" }
  }
  const definition = await loadFileDefinition(input.directory, input.name)
  if (input.overrides !== undefined) definition.overrides = input.overrides
  return { status: "found", definition, source: "file" }
}

export function recordPins(input: { definition: PlaybookDefinition; policyHash: string }): Record<string, any> {
  const stable = JSON.stringify({ name: input.definition.name, stages: input.definition.stages })
  return {
    definitionHash: createHash("sha256").update(stable).digest("hex"),
    policyHash: input.policyHash,
    overrides: (input.definition as any).overrides,
  }
}

export function resolveRoles(_definition: PlaybookDefinition): Record<string, string> {
  return {
    implementer: "build",
    reviewer: "workflow-reviewer",
    testRunner: "test",
    committer: "commit",
  }
}
