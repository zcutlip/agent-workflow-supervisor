// Phase 4 — transition requests and evaluation order. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §6. The gate runs every
// deterministic rule and records every failure; review fires only if scope,
// locks, and every rule passed.

export interface RuleResult {
  pass: boolean
  [key: string]: any
}

export interface UserGrant {
  source: string
  transition: string
}

const DETERMINISTIC_RULES = ["changed", "diffBudget", "artifact", "committed", "writtenBefore"] as const

export function approvalSatisfied(
  rule: { approval?: string } | undefined,
  grants: UserGrant[],
): boolean {
  if (rule === undefined) return true
  if (rule.approval === undefined) return true
  // Only a user-held channel counts. Builder text — prompts, dispatches,
  // subagent reports — never satisfies approval, by construction.
  return grants.some((grant) => grant.source === "tui")
}

export async function evaluateTransition(input: {
  instance: { stage: string; cycle: number }
  target: string
  evidence: Record<string, RuleResult>
  scope?: RuleResult
  reviewer?: () => Promise<{ verdict: string }>
}): Promise<{ verdict: string; reviewed: boolean; ruleResults: Record<string, RuleResult> }> {
  if (input.scope !== undefined && input.scope.pass !== true) {
    return { verdict: "CONCERNS", reviewed: false, ruleResults: input.evidence }
  }
  const failed = DETERMINISTIC_RULES.filter((name) => input.evidence[name]?.pass !== true)
  if (failed.length > 0) {
    return { verdict: "CONCERNS", reviewed: false, ruleResults: input.evidence }
  }
  if (input.reviewer === undefined) {
    return { verdict: "INSUFFICIENT_EVIDENCE", reviewed: false, ruleResults: input.evidence }
  }
  const review = await input.reviewer()
  return { verdict: review.verdict, reviewed: true, ruleResults: input.evidence }
}
