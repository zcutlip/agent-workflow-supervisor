// Phase 4, Increment 9 — the shell-write classifier. RED suite
// written against the plan (Increment 9: "shell-write classifier as
// the first capture net (turnstile exclusion list included)") and
// contract §8 (the classifier narrows the blind slice without ever
// closing it; the exclusion list is output capture, 2>&1, heredocs,
// /dev/null).
//
// Deliberate decisions, stated for the gate:
// - Positive evidence only: mayWrite is true on a literal redirect
//   to a real target or a known writer verb, false otherwise. The
//   classifier is a net with holes by design — the diff-derived
//   unobserved set is the backstop that never misses disk state,
//   and the rule's `unknown` (not the classifier) is where blindness
//   is recorded. An unknown-that-means-clean would close the net
//   dishonestly.
// - Quoted spans are stripped before scanning, so `echo "a > b"`
//   is clean; heredoc bodies are stripped, so a `>` inside input
//   text never flags. $(...) content is scanned one level deep, so
//   `x=$(cmd > out)` still flags while `x=$(cat file)` stays clean.
// - `tee` without file args writes stdout only (clean); `tee`
//   with path args writes files. `2>&1` / `N>&M` duplicate file
//   descriptors, never files. `&>file` / `>&file` write the file.
//   /dev/null targets are excluded everywhere.
// - The writer-verb set is small and documented (tee with args,
//   sed -i, git apply, patch, npm/bun install|add|remove|ci, pip
//   install, cp, mv) — a net, not a shell parser. Test runners
//   are deliberately NOT verbs: flagging every test run would make
//   every chronology unknown and kill the feature; a run that
//   writes tracked role files is caught honestly by the diff
//   backstop. Named residual blind spot: a run writing an IGNORED
//   role file is invisible to the event (no tool call), the
//   classifier (no verb), and the diff (ls-files never lists it) —
//   contract-sanctioned shell bypass, recorded here, not closed.
//
// 12 tests, all pinning new behavior on the missing ./classify.ts
// module. Pure function, no I/O. No implementation exists.

import { describe, expect, test } from "bun:test"

describe("redirects", () => {
  test("a literal > target flags with the path", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "bun run build > dist/out.js" })).toMatchObject({ mayWrite: true, paths: ["dist/out.js"] })
  })

  test(">> append flags with the path", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "echo log >> logs/run.log" })).toMatchObject({ mayWrite: true, paths: ["logs/run.log"] })
  })

  test("/dev/null targets are excluded", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "bun test > /dev/null 2>&1" })).toMatchObject({ mayWrite: false, paths: [] })
  })

  test("fd duplication is not a file write", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "bun run check 2>&1 | head -20" })).toMatchObject({ mayWrite: false, paths: [] })
  })

  test("a quoted > is not a redirect", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: 'echo "a > b"' })).toMatchObject({ mayWrite: false, paths: [] })
  })

  test("a heredoc body never flags", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "cat <<'EOF'\na > b\nEOF" })).toMatchObject({ mayWrite: false, paths: [] })
  })

  test("a nested redirect inside $() still flags", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "result=$(generate > out.txt)" })).toMatchObject({ mayWrite: true, paths: ["out.txt"] })
  })

  test("a clean capture stays clean", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "result=$(cat data.json)" })).toMatchObject({ mayWrite: false, paths: [] })
  })
})

describe("verbs and clean commands", () => {
  test("writer verbs flag", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "git apply fix.patch" }).mayWrite).toBe(true)
    expect(classifyShellCommand({ command: "sed -i '' 's/a/b/' src/a.ts" }).mayWrite).toBe(true)
    expect(classifyShellCommand({ command: "bun install" }).mayWrite).toBe(true)
  })

  test("bare tee to stdout is clean, tee with a path writes", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "bun test | tee" })).toMatchObject({ mayWrite: false, paths: [] })
    expect(classifyShellCommand({ command: "bun test | tee out.log" })).toMatchObject({ mayWrite: true, paths: ["out.log"] })
  })

  test("read-only commands stay clean", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "git status --short" }).mayWrite).toBe(false)
    expect(classifyShellCommand({ command: "git log --oneline | head -5" }).mayWrite).toBe(false)
    expect(classifyShellCommand({ command: "bun run check" }).mayWrite).toBe(false)
  })

  test("empty and unparseable commands are clean with no paths", async () => {
    const { classifyShellCommand } = await import("./classify.ts")
    expect(classifyShellCommand({ command: "" })).toMatchObject({ mayWrite: false, paths: [] })
    expect(classifyShellCommand({ command: "   " })).toMatchObject({ mayWrite: false, paths: [] })
  })
})
