// Phase 4 — deterministic rule evaluators. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §7. Each evaluator is a
// pure function over captured evidence; collection stays the caller's job.

export interface ChangedResult {
  pass: boolean
  files: string[]
}

export function evaluateChanged(input: { roleFiles: string[]; cycleFiles: string[] }): ChangedResult {
  const inCycle = new Set(input.cycleFiles)
  const files = input.roleFiles.filter((file) => inCycle.has(file))
  return { pass: files.length > 0, files }
}

export interface DiffBudgetResult {
  pass: boolean
  files: number
  lines: number
}

export function evaluateDiffBudget(input: {
  files: number
  lines: number
  limits: { files: number; lines: number }
}): DiffBudgetResult {
  const pass = input.files <= input.limits.files && input.lines <= input.limits.lines
  return { pass, files: input.files, lines: input.lines }
}

export function evaluateArtifact(input: { exists: boolean; sections?: string[] }): { pass: boolean } {
  return { pass: input.exists === true }
}

export function evaluateCommitted(input: {
  tracked: boolean
  identical: boolean
  untracked: string[]
  modified: string[]
}): { pass: boolean } {
  return {
    pass: input.tracked === true && input.identical === true && input.untracked.length === 0 && input.modified.length === 0,
  }
}

function isTestPath(path: string): boolean {
  return /(^|\/)test[^/]*\//i.test(path) || /\.test\.[a-z]+$/i.test(path)
}

export function gradeWrittenBefore(input: {
  order: string[] | null
  mode?: "advisory" | "steer" | "enforce"
}): { result: "pass" | "fail" | "unknown" | "deny" } {
  if (input.order === null) {
    return { result: input.mode === "enforce" ? "deny" : "unknown" }
  }
  let firstTest = -1
  let firstImpl = -1
  for (let index = 0; index < input.order.length; index += 1) {
    if (isTestPath(input.order[index])) {
      if (firstTest === -1) firstTest = index
    } else if (firstImpl === -1) {
      firstImpl = index
    }
  }
  if (firstTest === -1 || firstImpl === -1) return { result: "unknown" }
  return { result: firstTest < firstImpl ? "pass" : "fail" }
}
