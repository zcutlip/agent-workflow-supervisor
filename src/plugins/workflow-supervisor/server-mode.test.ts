import { describe, expect, test } from "bun:test"

// 2026-12-11 — authority server guard suite.
//
// Authority (workflowStart, workflowTransition) is refused unless the
// server was spawned by a TUI as a private stdio server. See
// server-mode.ts for the measured host behaviour this pins.
import { isPrivateAuthorityServer } from "./server-mode.ts"

describe("isPrivateAuthorityServer", () => {
  test("a TUI-spawned private server (serve --stdio) is allowed", () => {
    expect(isPrivateAuthorityServer(["opencode", "serve", "--stdio", "--port", "0"])).toBe(true)
  })

  test("the shared background service is refused", () => {
    expect(isPrivateAuthorityServer(["opencode", "serve", "--service"])).toBe(false)
  })

  test("a default-mode server (neither flag) is refused", () => {
    expect(isPrivateAuthorityServer(["opencode", "serve", "--port", "4096"])).toBe(false)
  })

  test("--service wins over --stdio: a server that could be shared is refused", () => {
    expect(isPrivateAuthorityServer(["opencode", "serve", "--stdio", "--service"])).toBe(false)
  })

  test("an argv without the serve command is refused", () => {
    expect(isPrivateAuthorityServer(["opencode", "--standalone", "-c"])).toBe(false)
    expect(isPrivateAuthorityServer([])).toBe(false)
  })
})
