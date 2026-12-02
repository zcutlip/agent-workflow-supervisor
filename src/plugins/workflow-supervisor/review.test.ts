// Phase 4, Increment 7 — Review and approval primitives, review half.
// RED suite written against docs/phase-ratchet/workflow-supervisor-
// phase-4-plan.md (Increment 7) and workflow-supervisor-phase-4.md
// §9 (review inside the gate), adopting the reviewer contract as
// built (read-only, evidence-bound; verdict SUPPORTS_TRANSITION with
// no blocking or major finding passes the rule).
//
// Deliberate decisions, stated for the gate:
// - Judgment is a pure function over supplied reports, not a live
//   reviewer run: `judgeReviewReport` maps report text to a rule
//   result using the settled tolerant parsers (normalization is the
//   documented fix for drift — locked, reused, not re-litigated).
//   Running the reviewer against a live session is increment 10's
//   wiring; the verdict-consumption half is this increment.
// - Pass requires BOTH the SUPPORTS verdict AND no blocking or major
//   finding. A SUPPORTS report carrying a blocking finding fails as
//   adverse (reviewer judged against) — never as reviewer-failure.
// - NOT_REQUESTED fails: a declined answer is not gate approval.
//   Unparseable fails as reviewer-failure ("unparseable"), alongside
//   the wiring-built "error" and "timeout" shapes produced by
//   `recordReviewFailure`.
// - The tolerant forms carry over: bold and heading verdicts judge
//   the same as plain ones (pins that judgment inherits the settled
//   drift handling rather than re-stricting it).
//
// 8 tests, all pinning new behavior on the missing ./review.ts
// module. No implementation exists for any of them.

import { describe, expect, test } from "bun:test"

describe("judgeReviewReport", () => {
  test("a clean SUPPORTS report passes", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const report = [
      "Mode: checkpoint",
      "",
      "Verdict: SUPPORTS_TRANSITION",
      "",
      "Summary: The RED gate holds.",
      "",
      "Findings:",
      "- No findings.",
    ].join("\n")
    const verdict = judgeReviewReport({ report })
    expect(verdict.result).toBe("pass")
    expect(verdict.verdict).toBe("SUPPORTS_TRANSITION")
    expect(verdict.evidence.hasFindings).toBe(false)
  })

  test("SUPPORTS with a blocking finding fails as adverse, never as reviewer-failure", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const report = [
      "Verdict: SUPPORTS_TRANSITION",
      "",
      "Findings:",
      "- Severity: blocking",
      "  Requirement: Tests lock before GREEN.",
      "  Evidence: test file changed after lock.",
    ].join("\n")
    const verdict = judgeReviewReport({ report })
    expect(verdict.result).toBe("fail")
    expect(verdict.evidence.reviewerFailure).toBeUndefined()
  })

  test("CONCERNS fails", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const report = ["Verdict: CONCERNS", "", "Findings:", "- Scope crossed into impl during RED."].join("\n")
    const verdict = judgeReviewReport({ report })
    expect(verdict.result).toBe("fail")
    expect(verdict.verdict).toBe("CONCERNS")
    expect(verdict.evidence.reviewerFailure).toBeUndefined()
  })

  test("INSUFFICIENT_EVIDENCE fails without reviewer-failure", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const report = ["Verdict: INSUFFICIENT_EVIDENCE", "", "Findings:", "- No test output captured."].join("\n")
    const verdict = judgeReviewReport({ report })
    expect(verdict.result).toBe("fail")
    expect(verdict.evidence.reviewerFailure).toBeUndefined()
  })

  test("NOT_REQUESTED fails: a declined answer is not gate approval", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const report = ["Mode: checkpoint (no-op turn)", "", "Verdict: NOT_REQUESTED", "", "Findings:", "- No findings."].join("\n")
    const verdict = judgeReviewReport({ report })
    expect(verdict.result).toBe("fail")
    expect(verdict.verdict).toBe("NOT_REQUESTED")
    expect(verdict.evidence.reviewerFailure).toBeUndefined()
  })

  test("bold and heading verdict forms judge the same as plain ones", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const bold = ["**Verdict:** **SUPPORTS_TRANSITION**", "", "**Findings:**", "No findings."].join("\n")
    expect(judgeReviewReport({ report: bold }).result).toBe("pass")
    const heading = ["## Verdict", "", "Verdict: CONCERNS", "", "## Findings", "", "Scope crossed."].join("\n")
    expect(judgeReviewReport({ report: heading }).result).toBe("fail")
  })

  test("unparseable fails as reviewer-failure", async () => {
    const { judgeReviewReport } = await import("./review.ts")
    const verdict = judgeReviewReport({ report: "Some meandering text with no verdict at all." })
    expect(verdict.result).toBe("fail")
    expect(verdict.verdict).toBe("UNKNOWN")
    expect(verdict.evidence.reviewerFailure).toBe("unparseable")
  })

  test("recordReviewFailure builds the wiring shapes for error and timeout", async () => {
    const { recordReviewFailure } = await import("./review.ts")
    expect(recordReviewFailure({ kind: "error", detail: "client exploded" })).toEqual({
      reviewerFailure: "error",
      detail: "client exploded",
    })
    expect(recordReviewFailure({ kind: "timeout" })).toEqual({ reviewerFailure: "timeout" })
  })
})
