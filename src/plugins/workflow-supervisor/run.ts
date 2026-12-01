// Phase 4 — command evidence and authority. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §§7–8. The plugin runs
// the pinned command; this module builds the persisted evidence record and
// judges whose run counts.

export interface RunEvidence {
  ruleID: string
  exit: number
  durationMs: number
  output: string
  truncated: boolean
}

export function buildRunEvidence(input: {
  ruleID: string
  exit: number
  durationMs: number
  output: string
  outputLimit: number
}): RunEvidence {
  const truncated = input.output.length > input.outputLimit
  return {
    ruleID: input.ruleID,
    exit: input.exit,
    durationMs: input.durationMs,
    output: truncated ? input.output.slice(0, input.outputLimit) : input.output,
    truncated,
  }
}

export function runAuthoritative(input: {
  source: "plugin" | "builder-claim"
  exit: number
  exitWitnessed?: boolean
}): { verdict: "pass" | "fail" | "insufficient" } {
  if (input.source === "plugin") {
    return { verdict: input.exit === 0 ? "pass" : "fail" }
  }
  if (input.exit !== 0) return { verdict: "fail" }
  return { verdict: input.exitWitnessed === true ? "pass" : "insufficient" }
}
