// Phase 4, Increment 9 — `written_before` over the write log. RED
// suite written against contract §§7–8 (cycle-scoped with `changed`,
// runs on the durable log and only there; strictness graded per (l):
// unprovable records unknown below enforce, denies in enforce;
// actor identity never decides a rule; roles bound, never filename
// heuristics) and the companion rule shape (workflow-format.md
// §6–§6.1: {first, then} roles, first write to any first file
// precedes the first write to any then file, by the log).
//
// Deliberate decisions, stated for the gate:
// - The evaluator is a pure function over explicit inputs
//   (changed paths, window events, classifier-flagged paths that
//   exist on disk, roles, enforced flag). Cycle-scoping is the
//   caller's job (filter before calling); transitions.ts does it
//   from the log + markers. Nothing hidden, nothing inferred.
// - Then-changed with no first-writes in the window is unknown
//   (strict), not vacuous-pass: the rule's claim is existential
//   ("tests were written before impl"), and with no writes the
//   claim is unproven. The `changed` rule separately demands the
//   tests changed; this rule only orders.
// - A contradicted order (both endpoints observed, then first) is
//   fail everywhere — proven wrong, not unprovable. Enforcement
//   decides denial; the result is honest in both modes.
// - Classifier flags intersected with disk: role-matching flagged
//   paths existing on disk join their role sets (with an event they
//   participate in ordering; without one they are unobserved — the
//   slice the diff backstop misses, since ignored files ls-files
//   never lists). Flagged paths matching no role are irrelevant to
//   this rule. Existence arrives as an explicit `shellExists` input
//   so the function stays pure; the transitions integration stats
//   the files. Bounded confidence stands: an event proves a write
//   happened, not that it was the first change — stated limit,
//   not modeled.
// - `unknown` is a check result, non-denying for outcome purposes
//   (rides to granted unless another check denies or defers —
//   informed advisory advances on recorded results). In enforce
//   the rule emits fail, never unknown.
//
// 11 tests, all pinning new behavior on the missing
// ./chronology.ts module. Pure function, no I/O. No implementation
// exists.

import { describe, expect, test } from "bun:test"

const policy = {
  paths: { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"] },
}

function write(seq: number, path: string): any {
  return { seq, kind: "write", path }
}

describe("ordering on observed endpoints", () => {
  test("first writes before then writes pass with both endpoints in evidence", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const verdict = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(1, "test/a.test.ts"), write(2, "src/a.ts")],
      shellPaths: [],
      enforced: true,
    })
    expect(verdict.result).toBe("pass")
    expect(verdict.evidence.firstWrites).toEqual({ "test/a.test.ts": 1 })
    expect(verdict.evidence.thenWrites).toEqual({ "src/a.ts": 2 })
  })

  test("then before first fails even when unenforced (contradiction, not blindness)", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    for (const enforced of [true, false]) {
      const verdict = evaluateWrittenBefore({
        first: "tests",
        then: "impl",
        policy,
        changedPaths: ["test/a.test.ts", "src/a.ts"],
        events: [write(1, "src/a.ts"), write(2, "test/a.test.ts")],
        shellPaths: [],
        enforced,
      })
      expect(verdict.result).toBe("fail")
    }
  })

  test("no then-changes passes vacuously", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const verdict = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["docs/notes.md"],
      events: [write(1, "docs/notes.md")],
      shellPaths: [],
      enforced: true,
    })
    expect(verdict.result).toBe("pass")
  })

  test("non-role files never participate, in either mode", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const shared = {
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["docs/notes.md", "src/a.ts"],
      events: [write(1, "docs/notes.md"), write(2, "src/a.ts")],
      shellPaths: [],
    }
    // No first-role changes in the window: strict unknown below
    // enforce (the then-change exists, the ordering claim unproven),
    // fail in enforce (no unobserved files to name — the strict
    // no-first-writes branch fires first).
    expect(evaluateWrittenBefore({ ...shared, enforced: false }).result).toBe("unknown")
    expect(evaluateWrittenBefore({ ...shared, enforced: true }).result).toBe("fail")
  })
})

describe("unprovable endpoints", () => {
  test("a then-change with no event is unknown below enforce, denied in enforce naming the file", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const soft = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(1, "test/a.test.ts")],
      shellPaths: [],
      enforced: false,
    })
    expect(soft.result).toBe("unknown")
    expect(soft.evidence.unobserved).toEqual(["src/a.ts"])
    const hard = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(1, "test/a.test.ts")],
      shellPaths: [],
      enforced: true,
    })
    expect(hard.result).toBe("fail")
    expect(hard.detail).toMatch(/src\/a\.ts/)
  })

  test("a first-change with no event is unknown/fail symmetrically", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const soft = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(5, "src/a.ts")],
      shellPaths: [],
      enforced: false,
    })
    expect(soft.result).toBe("unknown")
    expect(soft.evidence.unobserved).toEqual(["test/a.test.ts"])
    const hard = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(5, "src/a.ts")],
      shellPaths: [],
      enforced: true,
    })
    expect(hard.result).toBe("fail")
  })

  test("then-changed with no first-writes at all is strict unknown, not vacuous-pass", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const verdict = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["src/a.ts"],
      events: [write(3, "src/a.ts")],
      shellPaths: [],
      enforced: false,
    })
    expect(verdict.result).toBe("unknown")
    expect(verdict.evidence.reason).toMatch(/no .*first/i)
  })

  test("contract-role files bind the policy's contract path", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const withContract = { ...policy, contract: "docs/contract.md" }
    const verdict = evaluateWrittenBefore({
      first: "contract",
      then: "impl",
      policy: withContract,
      changedPaths: ["docs/contract.md", "src/a.ts"],
      events: [write(1, "docs/contract.md"), write(2, "src/a.ts")],
      shellPaths: [],
      enforced: true,
    })
    expect(verdict.result).toBe("pass")
  })
})

describe("classifier-flagged paths", () => {
  test("a flagged ignored first-file with an observed then-change is unobserved", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    // test/gen.mock.ts matches tests/** but ls-files never lists it
    // (ignored): the diff backstop misses it, the classifier flag is
    // the only signal. The then-change is observed.
    const soft = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["src/a.ts"],
      events: [write(4, "src/a.ts")],
      shellPaths: ["test/gen.mock.ts"],
      shellExists: ["test/gen.mock.ts"],
      enforced: false,
    })
    expect(soft.result).toBe("unknown")
    expect(soft.evidence.unobserved).toEqual(["test/gen.mock.ts"])
    const hard = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["src/a.ts"],
      events: [write(4, "src/a.ts")],
      shellPaths: ["test/gen.mock.ts"],
      shellExists: ["test/gen.mock.ts"],
      enforced: true,
    })
    expect(hard.result).toBe("fail")
    expect(hard.detail).toMatch(/test\/gen\.mock\.ts/)
  })

  test("a flagged path with an event is observed (bounded confidence, not a violation)", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const verdict = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(1, "test/a.test.ts"), write(2, "src/a.ts")],
      shellPaths: ["src/a.ts"],
      shellExists: ["src/a.ts"],
      enforced: true,
    })
    expect(verdict.result).toBe("pass")
  })

  test("a flagged path missing from disk is ignored", async () => {
    const { evaluateWrittenBefore } = await import("./chronology.ts")
    const verdict = evaluateWrittenBefore({
      first: "tests",
      then: "impl",
      policy,
      changedPaths: ["test/a.test.ts", "src/a.ts"],
      events: [write(1, "test/a.test.ts"), write(2, "src/a.ts")],
      shellPaths: ["ghost.log"],
      shellExists: [],
      enforced: true,
    })
    expect(verdict.result).toBe("pass")
  })
})
