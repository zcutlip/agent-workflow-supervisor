// Phase 4, Increment 1 — workflow definitions: loading, validation,
// pins, inheritance, role bindings, config-read hardening. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §§2–4, against the
// locked suite definitions.test.ts (A6). Companion schema
// (docs/claude-port/workflow-format.md §§2, 4–5, 8, 10) adopted nearly
// whole. Deliberate divergences per the contract: definitions live
// under `.opencode/workflows/`; an unresolvable name is absent below
// `enforce` and fails closed in `enforce` (the no-config floor);
// `extends` is single-parent with no transitive chains; a definition
// may declare `parts`, bound by the host, never invented; built-in
// parameters are overridable by primitive type, recorded alongside
// the pin.

import { createHash } from "node:crypto"
import { readFile, realpath, stat } from "node:fs/promises"
import { basename, join, sep } from "node:path"
import { normalizeJsonc } from "./policy.ts"

export type WorkflowMode = "off" | "advisory" | "steer" | "enforce"

export class DefinitionError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "DefinitionError"
    this.code = code
  }
}

function fail(code: string, message: string): never {
  throw new DefinitionError(code, message)
}

// ---------------------------------------------------------------------------
// Built-in catalogue — exact companion ports (workflow-format.md §10)
// ---------------------------------------------------------------------------

const BUILTIN_DEFINITIONS: Record<string, Record<string, any>> = {
  "scope-guard": {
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
  },
  tdd: {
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
  },
  "bug-fix": {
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
  },
  "contract-lock": {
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
  },
}

// ---------------------------------------------------------------------------
// Config-read hardening (companion §2.1): containment, regular files
// only, 1 MiB cap, UTF-8, hash over the bytes exactly as read.
// ---------------------------------------------------------------------------

const CONFIG_SIZE_LIMIT = 1024 * 1024

export async function readConfigFile(path: string, worktree: string): Promise<{ sha256: string; text: string }> {
  const [realPath, realWorktree] = await Promise.all([realpath(path), realpath(worktree)])
  if (realPath !== realWorktree && !realPath.startsWith(realWorktree + sep)) {
    fail("outside_worktree", `Configuration file resolves outside the worktree: ${basename(path)}`)
  }
  const info = await stat(realPath)
  if (!info.isFile()) {
    fail("not_regular", `Configuration file is not a regular file: ${basename(path)}`)
  }
  if (info.size > CONFIG_SIZE_LIMIT) {
    fail("too_large", `Configuration file exceeds the 1 MiB limit: ${basename(path)}`)
  }
  const bytes = await readFile(realPath)
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    fail("bad_utf8", `Configuration file is not valid UTF-8: ${basename(path)}`)
  }
  return { sha256: createHash("sha256").update(bytes).digest("hex"), text }
}

// ---------------------------------------------------------------------------
// Validation (companion §§4, 5, 8)
// ---------------------------------------------------------------------------

const RULE_PRIMITIVES = ["run", "changed", "written_before", "diff_budget", "artifact", "committed", "review", "approval"] as const
const START_PRIMITIVES = ["run", "artifact", "committed", "approval"] as const
const RULE_PARAM_KEYS: Record<string, string[]> = {
  run: ["run", "expect", "output_matches", "check_overlap"],
  changed: ["changed", "min_files"],
  written_before: ["written_before"],
  diff_budget: ["diff_budget"],
  artifact: ["artifact"],
  committed: ["committed", "min_files", "since"],
  review: ["review"],
  approval: ["approval"],
}
const TOP_LEVEL_KEYS = ["format", "name", "description", "roles", "initial", "start", "stages", "scope", "transitions", "locks", "parts"]
const STAGE_KEYS = ["description", "next", "terminal", "starts_cycle", "driven"]
const DRIVEN_MODES = ["user", "agent"]
const LOCK_KEYS = ["roles", "at", "release"]
const HOST_PARTS: Record<string, string> = {
  implementer: "build",
  reviewer: "workflow-reviewer",
  test: "test",
  committer: "commit",
}

interface Roles {
  paths: string[]
  optionalPaths: string[]
  commands: string[]
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function pathExistsFrom(stages: Record<string, any>, from: string, to: string): boolean {
  if (from === to) return true
  const seen = new Set<string>([from])
  const queue = [from]
  while (queue.length > 0) {
    const current = queue.shift() as string
    for (const next of stages[current]?.next ?? []) {
      if (next === to) return true
      if (!seen.has(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  return false
}

function reachableFrom(stages: Record<string, any>, initial: string): Set<string> {
  const seen = new Set<string>([initial])
  const queue = [initial]
  while (queue.length > 0) {
    const current = queue.shift() as string
    for (const next of stages[current]?.next ?? []) {
      if (!seen.has(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  return seen
}

function validateRule(rule: any, roles: Roles, options: { startRule: boolean }): void {
  if (!isPlainObject(rule)) fail("invalid_rule", "A rule must be an object")
  const primitive = RULE_PRIMITIVES.find((key) => key in rule)
  if (primitive === undefined) {
    fail("invalid_rule", `Unknown rule primitive in ${JSON.stringify(rule)}`)
  }
  if (options.startRule && !(START_PRIMITIVES as readonly string[]).includes(primitive)) {
    fail("invalid_rule", `A start rule names '${primitive}': start rules accept only run, artifact, committed, and approval`)
  }
  for (const key of Object.keys(rule)) {
    if (!RULE_PARAM_KEYS[primitive].includes(key)) {
      fail("invalid_rule", `Unknown field '${key}' in a ${primitive} rule`)
    }
  }
  if (primitive === "run") {
    if (typeof rule.run !== "string" || !roles.commands.includes(rule.run)) {
      fail("invalid_rule", `Rule names unknown command role '${String(rule.run)}'`)
    }
    if (rule.expect !== "pass" && rule.expect !== "fail" && !Number.isInteger(rule.expect)) {
      fail("invalid_rule", "A run rule must set expect to 'pass', 'fail', or an exit code")
    }
    if (rule.output_matches !== undefined && typeof rule.output_matches !== "string") {
      fail("invalid_rule", "run output_matches must be a string")
    }
    return
  }
  if (primitive === "changed") {
    if (typeof rule.changed !== "string") fail("invalid_rule", "A changed rule must name a path role")
    if (roles.optionalPaths.includes(rule.changed)) {
      fail("invalid_rule", `A changed rule cannot name an optional role: '${rule.changed}'`)
    }
    if (!roles.paths.includes(rule.changed)) {
      fail("invalid_rule", `A changed rule names unknown path role '${rule.changed}'`)
    }
    if (rule.min_files !== undefined && !Number.isInteger(rule.min_files)) {
      fail("invalid_rule", "changed min_files must be an integer")
    }
    return
  }
  if (primitive === "written_before") {
    const spec = rule.written_before
    if (!isPlainObject(spec)) fail("invalid_rule", "written_before must name first and then roles")
    for (const key of Object.keys(spec)) {
      if (key !== "first" && key !== "then") fail("invalid_rule", `Unknown field '${key}' in a written_before rule`)
    }
    for (const role of [spec.first, spec.then]) {
      if (typeof role !== "string" || !roles.paths.includes(role)) {
        fail("invalid_rule", `written_before names unknown path role '${String(role)}'`)
      }
    }
    return
  }
  if (primitive === "diff_budget") {
    const spec = rule.diff_budget
    if (!isPlainObject(spec)) fail("invalid_rule", "diff_budget must be an object")
    for (const key of Object.keys(spec)) {
      if (key !== "roles" && key !== "files" && key !== "lines") fail("invalid_rule", `Unknown field '${key}' in a diff_budget rule`)
    }
    if (spec.roles !== undefined) {
      if (!isStringArray(spec.roles)) fail("invalid_rule", "diff_budget roles must be an array of strings")
      for (const role of spec.roles) {
        if (!roles.paths.includes(role) && !roles.optionalPaths.includes(role)) {
          fail("invalid_rule", `diff_budget names unknown path role '${role}'`)
        }
      }
    }
    if (spec.files !== undefined && !Number.isInteger(spec.files)) fail("invalid_rule", "diff_budget files must be an integer")
    if (spec.lines !== undefined && !Number.isInteger(spec.lines)) fail("invalid_rule", "diff_budget lines must be an integer")
    return
  }
  if (primitive === "artifact") {
    const spec = rule.artifact
    if (!isPlainObject(spec)) fail("invalid_rule", "artifact must be an object")
    for (const key of Object.keys(spec)) {
      if (key !== "role" && key !== "path" && key !== "nonempty" && key !== "sections") {
        fail("invalid_rule", `Unknown field '${key}' in an artifact rule`)
      }
    }
    if (spec.role !== undefined && spec.path !== undefined) fail("invalid_rule", "artifact takes a role or a path, not both")
    if (spec.role === undefined && spec.path === undefined) {
      fail("invalid_rule", "artifact must name a path role or a path")
    }
    if (spec.role !== undefined) {
      if (typeof spec.role !== "string") fail("invalid_rule", "artifact role must be a string")
      if (!roles.paths.includes(spec.role) && !roles.optionalPaths.includes(spec.role) && spec.role !== "contract") {
        fail("invalid_rule", `artifact names unknown role '${spec.role}'`)
      }
    }
    if (spec.path !== undefined && typeof spec.path !== "string") fail("invalid_rule", "artifact path must be a string")
    if (spec.nonempty !== undefined && typeof spec.nonempty !== "boolean") fail("invalid_rule", "artifact nonempty must be a boolean")
    if (spec.sections !== undefined && !isStringArray(spec.sections)) fail("invalid_rule", "artifact sections must be an array of strings")
    return
  }
  if (primitive === "committed") {
    const named = rule.committed
    const roleList = typeof named === "string" ? [named] : named
    if (!isStringArray(roleList)) fail("invalid_rule", "committed must name a path role or a list of them")
    for (const role of roleList) {
      if (roles.optionalPaths.includes(role)) {
        fail("invalid_rule", `committed cannot name an optional role: '${role}'`)
      }
      if (!roles.paths.includes(role)) {
        fail("invalid_rule", `committed names unknown path role '${role}'`)
      }
    }
    if (rule.min_files !== undefined && !Number.isInteger(rule.min_files)) fail("invalid_rule", "committed min_files must be an integer")
    if (rule.since !== undefined) {
      if (rule.since !== "stage") fail("invalid_rule", "committed since must be 'stage'")
      if (options.startRule) {
        fail("invalid_rule", "A start rule's committed cannot set since")
      }
    }
    return
  }
  if (primitive === "review") {
    if (typeof rule.review !== "string" || rule.review.trim() === "") fail("invalid_rule", "A review rule must carry a rubric")
    return
  }
  if (primitive === "approval") {
    if (rule.approval !== "user") fail("invalid_rule", "approval must be 'user'")
  }
}

function validateDefinition(definition: Record<string, any>, fileName: string): void {
  if (!isPlainObject(definition)) fail("invalid_definition", "A definition must be an object")
  for (const key of Object.keys(definition)) {
    if (!TOP_LEVEL_KEYS.includes(key)) fail("invalid_definition", `Unknown definition field '${key}'`)
  }
  if (definition.format !== 1) {
    fail("invalid_definition", `Unsupported definition format: ${String(definition.format)}`)
  }

  const roles: Roles = { paths: [], optionalPaths: [], commands: [] }
  if (definition.roles !== undefined) {
    if (!isPlainObject(definition.roles)) fail("invalid_definition", "roles must be an object")
    for (const key of Object.keys(definition.roles)) {
      if (key !== "paths" && key !== "optional_paths" && key !== "commands") {
        fail("invalid_definition", `Unknown field '${key}' in roles`)
      }
    }
    if (definition.roles.paths !== undefined) {
      if (!isStringArray(definition.roles.paths)) fail("invalid_definition", "roles.paths must be an array of strings")
      roles.paths = definition.roles.paths
    }
    if (definition.roles.optional_paths !== undefined) {
      if (!isStringArray(definition.roles.optional_paths)) fail("invalid_definition", "roles.optional_paths must be an array of strings")
      roles.optionalPaths = definition.roles.optional_paths
    }
    if (definition.roles.commands !== undefined) {
      if (!isStringArray(definition.roles.commands)) fail("invalid_definition", "roles.commands must be an array of strings")
      roles.commands = definition.roles.commands
    }
  }

  if (definition.parts !== undefined) {
    if (!isStringArray(definition.parts)) fail("invalid_definition", "parts must be an array of strings")
    for (const part of definition.parts) {
      if (!(part in HOST_PARTS)) {
        fail("invalid_definition", `Unknown part '${part}': the engine does not invent agents`)
      }
    }
  }

  if (!isPlainObject(definition.stages) || Object.keys(definition.stages).length === 0) {
    fail("invalid_definition", "A definition must declare a non-empty stages object")
  }
  const stages = definition.stages
  for (const [stageName, stage] of Object.entries(stages)) {
    if (!isPlainObject(stage)) fail("invalid_definition", `Stage '${stageName}' must be an object`)
    for (const key of Object.keys(stage)) {
      if (!STAGE_KEYS.includes(key)) fail("invalid_definition", `Unknown field '${key}' in stage '${stageName}'`)
    }
    if (stage.terminal === true && stage.next !== undefined) {
      fail("invalid_definition", `Terminal stage '${stageName}' cannot declare next stages`)
    }
    if (stage.next !== undefined && !isStringArray(stage.next)) {
      fail("invalid_definition", `Stage '${stageName}' next must be an array of strings`)
    }
    if (stage.driven !== undefined && !DRIVEN_MODES.includes(stage.driven)) {
      fail("invalid_definition", `Invalid driven mode '${String(stage.driven)}' in stage '${stageName}': expected "user" or "agent"`)
    }
  }

  if (typeof definition.initial !== "string" || !(definition.initial in stages)) {
    fail("invalid_definition", `Initial stage '${String(definition.initial)}' is not defined`)
  }
  if (stages[definition.initial].starts_cycle === false) {
    fail("invalid_definition", "The initial stage cannot set starts_cycle: false")
  }

  for (const [stageName, stage] of Object.entries(stages)) {
    for (const next of stage.next ?? []) {
      if (!(next in stages)) {
        fail("invalid_definition", `Stage '${stageName}' declares unknown next stage '${next}'`)
      }
    }
  }

  if (Object.keys(stages).length > 1) {
    for (const [stageName, stage] of Object.entries(stages)) {
      if (stage.terminal === true) continue
      if (!Array.isArray(stage.next) || stage.next.length === 0) {
        fail("invalid_definition", `Non-terminal stage '${stageName}' declares no next stages`)
      }
    }
    const reachable = reachableFrom(stages, definition.initial)
    for (const stageName of Object.keys(stages)) {
      if (!reachable.has(stageName)) {
        fail("invalid_definition", `Stage '${stageName}' is not reachable from initial '${definition.initial}'`)
      }
    }
    for (const stageName of Object.keys(stages)) {
      const canFinish = Object.keys(stages).some(
        (target) => stages[target].terminal === true && pathExistsFrom(stages, stageName, target),
      )
      if (!canFinish) {
        fail("invalid_definition", `No terminal stage is reachable from '${stageName}'`)
      }
    }
  }

  if (definition.scope !== undefined) {
    if (!isPlainObject(definition.scope)) fail("invalid_definition", "scope must be an object")
    for (const [stageName, entry] of Object.entries(definition.scope)) {
      if (!(stageName in stages)) {
        fail("invalid_definition", `Scope names unknown stage '${stageName}'`)
      }
      if (!isPlainObject(entry)) fail("invalid_definition", `Scope of stage '${stageName}' must be an object`)
      for (const key of Object.keys(entry)) {
        if (key !== "write" && key !== "unassigned") {
          fail("invalid_definition", `Unknown field '${key}' in scope of stage '${stageName}'`)
        }
      }
      if (entry.unassigned !== undefined && entry.unassigned !== "deny" && entry.unassigned !== "allow") {
        fail("invalid_definition", `Scope unassigned of stage '${stageName}' must be 'deny' or 'allow'`)
      }
      if (entry.write !== undefined) {
        if (!isStringArray(entry.write)) fail("invalid_definition", `Scope write of stage '${stageName}' must be an array`)
        for (const role of entry.write) {
          if (!roles.paths.includes(role) && !roles.optionalPaths.includes(role) && role !== "contract") {
            fail("invalid_definition", `Scope of stage '${stageName}' names unknown path role '${role}'`)
          }
        }
      }
    }
  }

  const declaredEdges = new Set<string>()
  for (const [stageName, stage] of Object.entries(stages)) {
    for (const next of stage.next ?? []) declaredEdges.add(`${stageName} -> ${next}`)
  }
  const transitionKeys = new Set<string>(Object.keys(definition.transitions ?? {}))
  for (const key of transitionKeys) {
    const parts = key.split(" -> ")
    if (parts.length !== 2 || !Object.keys(stages).includes(parts[0]) || !Object.keys(stages).includes(parts[1])) {
      fail("invalid_definition", `Transition '${key}' names an unknown stage`)
    }
    if (!(stages[parts[0]].next ?? []).includes(parts[1])) {
      fail("invalid_definition", `Transition '${key}' is not a declared edge`)
    }
    if (!Array.isArray(definition.transitions[key])) {
      fail("invalid_definition", `Transition '${key}' must carry a rules array`)
    }
    for (const rule of definition.transitions[key]) validateRule(rule, roles, { startRule: false })
  }
  for (const edge of declaredEdges) {
    if (!transitionKeys.has(edge)) {
      fail("invalid_definition", `No transition rules for declared edge '${edge}'`)
    }
  }

  if (definition.start !== undefined) {
    if (!Array.isArray(definition.start)) fail("invalid_definition", "start must be an array of rules")
    for (const rule of definition.start) validateRule(rule, roles, { startRule: true })
  }

  for (const lock of definition.locks ?? []) {
    if (!isPlainObject(lock)) fail("invalid_definition", "A lock must be an object")
    for (const key of Object.keys(lock)) {
      if (!LOCK_KEYS.includes(key)) fail("invalid_definition", `Unknown field '${key}' in a lock`)
    }
    if (!isStringArray(lock.roles)) fail("invalid_definition", "A lock must name roles as an array of strings")
    for (const role of lock.roles) {
      if (!roles.paths.includes(role) && !roles.optionalPaths.includes(role) && role !== "contract") {
        fail("invalid_definition", `A lock names unknown path role '${role}'`)
      }
    }
    if (lock.at !== "start" && !transitionKeys.has(lock.at)) {
      fail("invalid_definition", `Lock at '${String(lock.at)}' is not a transition key or 'start'`)
    }
    if (lock.release !== undefined && !transitionKeys.has(lock.release)) {
      fail("invalid_definition", `Lock release '${String(lock.release)}' is not a transition key`)
    }
    if (lock.release !== undefined) {
      const fromStage = lock.at === "start" ? definition.initial : lock.at.split(" -> ")[1]
      const releaseFrom = lock.release.split(" -> ")[0]
      if (!pathExistsFrom(stages, fromStage, releaseFrom)) {
        fail("invalid_definition", `Lock release '${String(lock.release)}' does not follow its at '${String(lock.at)}'`)
      }
    }
  }

  // Last: the companion lists name-vs-file among the §8 invariants without
  // prescribing order; structural violations are reported first.
  if (definition.name !== fileName) {
    fail("invalid_definition", `Definition name '${String(definition.name)}' does not match its file '${fileName}'`)
  }
}

// ---------------------------------------------------------------------------
// Resolution and inheritance (companion §2.2; single-parent extends)
// ---------------------------------------------------------------------------

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const QUALIFIED_PATTERN = /^(builtin|user|project):([a-z0-9][a-z0-9-]*)$/

function parseWorkflowName(raw: unknown): { tier?: "builtin" | "user" | "project"; name: string } {
  if (typeof raw !== "string" || raw === "") {
    fail("invalid_name", "A workflow name is required: lowercase letters, digits, and hyphens")
  }
  if (NAME_PATTERN.test(raw)) return { name: raw }
  const qualified = raw.match(QUALIFIED_PATTERN)
  if (qualified === null) {
    fail(
      "invalid_name",
      `Workflow name '${raw}' is not valid: lowercase letters, digits, and hyphens, optionally prefixed builtin:, user:, or project:`,
    )
  }
  return { tier: qualified[1] as "builtin" | "user" | "project", name: qualified[2] }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function loadRawDefinition(
  path: string,
  worktree: string,
  fileName: string,
  userRoot: string | undefined,
  depth: number,
): Promise<Record<string, any>> {
  const { text } = await readConfigFile(path, worktree)
  let value: any
  try {
    value = JSON.parse(normalizeJsonc(text))
  } catch {
    fail("invalid_jsonc", `Definition file is not valid JSONC: ${basename(path)}`)
  }
  if (!isPlainObject(value)) fail("invalid_definition", `A definition must be an object: ${basename(path)}`)
  if (value.extends !== undefined) {
    if (Array.isArray(value.extends)) {
      fail("invalid_extends", "A definition takes one parent: extends must be a single name")
    }
    if (typeof value.extends !== "string") fail("invalid_extends", "extends must be a definition name")
    if (depth > 0) {
      fail("invalid_extends", `Definition inheritance chain detected at '${fileName}': a parent may not itself extend`)
    }
    const parent = await loadParent(value.extends, worktree, userRoot, depth)
    const { extends: _consumed, ...rest } = value
    return { ...parent, ...rest }
  }
  return value
}

async function loadParent(
  rawName: string,
  worktree: string,
  userRoot: string | undefined,
  depth: number,
): Promise<Record<string, any>> {
  const { tier, name } = parseWorkflowName(rawName)
  if (tier === "builtin" || (tier === undefined && BUILTIN_DEFINITIONS[name] !== undefined)) {
    if (BUILTIN_DEFINITIONS[name] === undefined) {
      fail("unresolvable_parent", `extends names an unresolvable definition: ${rawName}`)
    }
    return structuredClone(BUILTIN_DEFINITIONS[name])
  }
  if (tier === undefined || tier === "project") {
    const projectPath = join(worktree, ".opencode", "workflows", `${name}.jsonc`)
    if (await fileExists(projectPath)) {
      return loadRawDefinition(projectPath, worktree, name, userRoot, depth + 1)
    }
    if (tier === "project") {
      fail("unresolvable_parent", `extends names an unresolvable definition: ${rawName}`)
    }
  }
  if ((tier === undefined || tier === "user") && userRoot !== undefined) {
    const userPath = join(userRoot, "workflows", `${name}.jsonc`)
    if (await fileExists(userPath)) {
      return loadRawDefinition(userPath, userRoot, name, userRoot, depth + 1)
    }
    if (tier === "user") {
      fail("unresolvable_parent", `extends names an unresolvable definition: ${rawName}`)
    }
  }
  if (BUILTIN_DEFINITIONS[name] !== undefined) {
    return structuredClone(BUILTIN_DEFINITIONS[name])
  }
  fail("unresolvable_parent", `extends names an unresolvable definition: ${rawName}`)
}

function applyOverrides(definition: Record<string, any>, overrides: Record<string, any> | undefined): void {
  if (overrides === undefined) return
  const ruleLists: any[][] = []
  if (Array.isArray(definition.start)) ruleLists.push(definition.start)
  for (const rules of Object.values(definition.transitions ?? {})) {
    if (Array.isArray(rules)) ruleLists.push(rules)
  }
  for (const [primitive, patch] of Object.entries(overrides)) {
    for (const rules of ruleLists) {
      for (const rule of rules) {
        if (isPlainObject(rule) && primitive in rule) {
          rule[primitive] = { ...(isPlainObject(rule[primitive]) ? rule[primitive] : {}), ...patch }
        }
      }
    }
  }
}

export interface ResolvedDefinition {
  status: "found"
  name: string
  tier: "builtin" | "user" | "project"
  path: string
  sha256: string
  definition: Record<string, any>
  overrides?: Record<string, any>
}

export async function resolveDefinition(input: {
  name: string
  worktree: string
  mode: WorkflowMode
  userRoot?: string
  overrides?: Record<string, any>
}): Promise<ResolvedDefinition | { status: "absent" }> {
  const { tier, name } = parseWorkflowName(input.name)
  const searchTiers: Array<"project" | "user" | "builtin"> =
    tier !== undefined
      ? [tier]
      : input.userRoot !== undefined
        ? ["project", "user", "builtin"]
        : ["project", "builtin"]
  const tried: string[] = []
  for (const current of searchTiers) {
    if (current === "builtin") {
      const definition = BUILTIN_DEFINITIONS[name]
      if (definition === undefined) {
        tried.push(`builtin:${name}`)
        continue
      }
      const sha256 = createHash("sha256").update(JSON.stringify(definition)).digest("hex")
      const clone = structuredClone(definition)
      applyOverrides(clone, input.overrides)
      validateDefinition(clone, name)
      return {
        status: "found",
        name,
        tier: "builtin",
        path: `builtin:${name}`,
        sha256,
        definition: clone,
        ...(input.overrides === undefined ? {} : { overrides: input.overrides }),
      }
    }
    const directory =
      current === "project"
        ? join(input.worktree, ".opencode", "workflows")
        : input.userRoot !== undefined
          ? join(input.userRoot, "workflows")
          : ""
    if (directory === "") {
      tried.push(`user:${name} (no user root configured)`)
      continue
    }
    const path = join(directory, `${name}.jsonc`)
    if (!(await fileExists(path))) {
      tried.push(path)
      continue
    }
    // §2.1: user-tier files are checked against the user root, not the
    // project worktree — user-tier locations are user-controlled and
    // exempt from worktree containment.
    const root = current === "project" ? input.worktree : (input.userRoot as string)
    const definition = await loadRawDefinition(path, root, name, input.userRoot, 0)
    applyOverrides(definition, input.overrides)
    validateDefinition(definition, name)
    const { sha256 } = await readConfigFile(path, root)
    return {
      status: "found",
      name,
      tier: current,
      path,
      sha256,
      definition,
      ...(input.overrides === undefined ? {} : { overrides: input.overrides }),
    }
  }
  if (input.mode === "enforce") {
    fail("unresolvable", `Unresolvable workflow definition '${input.name}': tried ${tried.join(", ")}`)
  }
  return { status: "absent" }
}

// ---------------------------------------------------------------------------
// Pins (companion §2.3), role bindings, policy bindings
// ---------------------------------------------------------------------------

export function recordPins(input: {
  resolved: ResolvedDefinition
  policySha256: string
}): Record<string, any> {
  return {
    workflow: {
      name: input.resolved.name,
      tier: input.resolved.tier,
      path: input.resolved.path,
      sha256: input.resolved.sha256,
    },
    policySha256: input.policySha256,
    ...(input.resolved.overrides === undefined ? {} : { overrides: input.resolved.overrides }),
  }
}

export function reResolvePins(input: {
  pins: Record<string, any>
  resolved: ResolvedDefinition
  policySha256: string
}): { match: true } | { match: false; changed: string[]; message: string } {
  const changed: string[] = []
  if (input.pins.workflow.tier !== input.resolved.tier) changed.push("tier")
  if (input.pins.workflow.path !== input.resolved.path) changed.push("path")
  if (input.pins.workflow.sha256 !== input.resolved.sha256) changed.push("sha256")
  if (input.pins.policySha256 !== input.policySha256) changed.push("policySha256")
  if (changed.length === 0) return { match: true }
  return {
    match: false,
    changed,
    message: `Definition '${input.pins.workflow.name}' changed: ${changed.join(", ")}`,
  }
}

export function reloadPins(input: {
  pins: Record<string, any>
  resolved: ResolvedDefinition
  currentStage: string
}): { old: Record<string, any>; new: Record<string, any> } {
  if (!isPlainObject(input.resolved.definition.stages) || !(input.currentStage in input.resolved.definition.stages)) {
    fail("invalid_reload", `New definition lacks the current stage '${input.currentStage}'`)
  }
  return {
    old: input.pins,
    new: recordPins({ resolved: input.resolved, policySha256: input.pins.policySha256 }),
  }
}

export function resolveRoles(input: { definition: Record<string, any> }): Record<string, string> {
  const parts = input.definition.parts
  if (parts === undefined) return { ...HOST_PARTS }
  if (!isStringArray(parts)) fail("invalid_parts", "parts must be an array of strings")
  const result: Record<string, string> = {}
  for (const part of parts) {
    if (!(part in HOST_PARTS)) {
      fail("unknown_part", `Unknown part '${part}': the engine does not invent agents`)
    }
    result[part] = HOST_PARTS[part]
  }
  return result
}

export function validateBindings(input: {
  definition: Record<string, any>
  policy: { paths?: Record<string, string[]>; commands?: Record<string, string> }
}): boolean {
  const roles = input.definition.roles ?? { paths: [], optional_paths: [], commands: [] }
  const paths = input.policy?.paths ?? {}
  for (const role of roles.paths ?? []) {
    const bound = paths[role]
    if (!Array.isArray(bound) || bound.length === 0 || bound.some((glob) => typeof glob !== "string" || glob.trim() === "")) {
      fail("unbound_role", `Policy leaves required path role '${role}' unbound`)
    }
  }
  const commands = input.policy?.commands ?? {}
  for (const role of roles.commands ?? []) {
    const bound = commands[role]
    if (typeof bound !== "string" || bound.trim() === "") {
      fail("unbound_role", `Policy leaves required command role '${role}' unbound`)
    }
  }
  return true
}
