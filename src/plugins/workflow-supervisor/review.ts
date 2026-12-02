// Phase 4, Increment 7 — review judgment: the gate's consumption half
// of the reviewer contract. Maps supplied report text to a transition
// rule result using the settled tolerant parsers (normalization is the
// documented fix for drift — locked in steering.ts, reused here, not
// re-litigated). Running the reviewer against a live session is
// increment 10's wiring; judging what it wrote is this increment.
// Locked suite: review.test.ts (A15).

import { hasBlockingOrMajor, hasFindings, verdictOf } from "./steering.ts"

export interface ReviewJudgment {
  result: "pass" | "fail"
  verdict: string
  evidence: {
    verdict: string
    hasFindings: boolean
    hasBlockingOrMajor: boolean
    reviewerFailure?: "error" | "timeout" | "unparseable"
    detail?: string
  }
}

/**
 * Judge a reviewer report against the §6 review rule: the rule passes
 * on SUPPORTS_TRANSITION with no blocking or major finding. Anything
 * else fails. A declined answer (NOT_REQUESTED) fails without
 * reviewer-failure; an unparseable report fails as reviewer-failure.
 */
export function judgeReviewReport(input: { report: string }): ReviewJudgment {
  const verdict = verdictOf(input.report)
  const findings = hasFindings(input.report)
  const blockingOrMajor = hasBlockingOrMajor(input.report)
  if (verdict === "UNKNOWN") {
    return {
      result: "fail",
      verdict,
      evidence: { verdict, hasFindings: findings, hasBlockingOrMajor: blockingOrMajor, reviewerFailure: "unparseable" },
    }
  }
  if (verdict === "SUPPORTS_TRANSITION" && !blockingOrMajor) {
    return { result: "pass", verdict, evidence: { verdict, hasFindings: findings, hasBlockingOrMajor: blockingOrMajor } }
  }
  return { result: "fail", verdict, evidence: { verdict, hasFindings: findings, hasBlockingOrMajor: blockingOrMajor } }
}

/**
 * Failure-record constructors for the paths that produce no report:
 * the wiring attaches these to the failed review check so the narrow
 * waiver can tell reviewer-failure from an adverse verdict.
 */
export function recordReviewFailure(input: { kind: "error" | "timeout"; detail?: string }): {
  reviewerFailure: "error" | "timeout"
  detail?: string
} {
  return input.detail === undefined ? { reviewerFailure: input.kind } : { reviewerFailure: input.kind, detail: input.detail }
}
