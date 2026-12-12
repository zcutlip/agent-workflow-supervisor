import { describe, expect, test } from "bun:test"

// 2026-12-11 — CLI guard suite. Pins the command shapes the fence
// catches and the ordinary commands it must leave alone.
import { invokesOpenCodeCli } from "./cli-guard.ts"

describe("invokesOpenCodeCli", () => {
  test("bare and absolute invocations are caught", () => {
    expect(invokesOpenCodeCli("opencode api get /api/info")).toBe(true)
    expect(invokesOpenCodeCli("/opt/homebrew/bin/opencode serve --stdio --port 0")).toBe(true)
    expect(invokesOpenCodeCli("./opencode --standalone api get /api/info")).toBe(true)
  })

  test("wrappers, assignments and sequencing are caught", () => {
    expect(invokesOpenCodeCli("sudo opencode api get /api/info")).toBe(true)
    expect(invokesOpenCodeCli("FOO=1 BAR=2 opencode serve --stdio")).toBe(true)
    expect(invokesOpenCodeCli("echo hi && opencode --standalone api get /api/info")).toBe(true)
    expect(invokesOpenCodeCli("cat notes.txt | opencode api get /api/info")).toBe(true)
    expect(invokesOpenCodeCli("npx opencode api get /api/info")).toBe(true)
    expect(invokesOpenCodeCli("bunx opencode api get /api/info")).toBe(true)
  })

  test("ordinary commands mentioning the word are untouched", () => {
    expect(invokesOpenCodeCli("grep -rn opencode README.md")).toBe(false)
    expect(invokesOpenCodeCli("git log --grep opencode")).toBe(false)
    expect(invokesOpenCodeCli("echo opencode")).toBe(false)
    expect(invokesOpenCodeCli("cat opencode.log")).toBe(false)
    expect(invokesOpenCodeCli("ls .opencode")).toBe(false)
  })

  test("documented residual: quoted indirection is not caught", () => {
    expect(invokesOpenCodeCli("bash -c 'opencode api get /api/info'")).toBe(false)
  })
})
