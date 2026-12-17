// Authority repair increment — RED suite.
//
// Contract: docs/phase-ratchet/workflow-supervisor-authority-repair-capture.md
// (the assessment and repair decision). Acceptance:
// - Part II authority model: requesting is not granting; a grant is the
//   user's interactive command or gate code's automatic grant when the
//   declared rules are clean; a reviewer verdict is not a grant.
// - Part IV "Code and live-host verification work": composition tests in
//   which production index.ts owns the server check, the CLI denial,
//   incident dispatch and the protected operation; the direct CLI shapes,
//   non-invocation text, the instance-absent branch, the resolution-failure
//   branch, and the stated interpreter residual; the authority persistence
//   probe (a failed required record blocks the grant).
// - Part IV "Non-negotiable behavior to verify": an explicit degraded
//   state for activation failure, workflow-resolution failure, and host
//   event-stream failure (no silently inactive enforce-mode workflow
//   presented as supervised); rejected operations leave protected state
//   unchanged; a failed incident append never flips a denial into
//   permission.
//
// Decisions taken here, stated for the gate:
// - Composition runs the real production entry: index.ts is imported with
//   @opencode/plugin and @opencode/plugin/rpc mocked to identity, and
//   setup(ctx) receives a fake host that captures the registered RPC
//   handlers, the permission hook, the tools and the emitted RPC events.
//   Every assertion is on what the production handler or hook did, not on
//   a re-implementation of it.
// - Degraded state is represented on the badge as
//   `degraded: { code, message } | null`, and is emitted once per
//   fingerprint as the existing `configurationError` RPC event (the event
//   the TUI toasts). Hard failures take this state:
//     * an active policy in enforce mode whose workflow name cannot
//       resolve (the documented fail-closed in enforce);
//     * a workflow definition that fails to load or validate (any mode);
//     * a malformed policy (activation failure);
//     * the host event stream failing.
//   Below enforce, a policy with an absent or unresolvable workflow name
//   is the contract-only floor — not degraded — and the fallback is
//   visible per the recorded stance: one user-facing warning
//   (configurationError event naming the effective mode and the
//   contract-only default) plus one state-ledger record (`ledger.jsonl`,
//   kind "workflow-fallback", naming the effective mode, the workflow
//   name or null, and `default: "contract-only"`), deduplicated across
//   repeated reads. The badge and stateUpdated RPC output schemas are
//   pinned to declare `degraded` (host validation uses
//   additionalProperties: false). The TUI footer rendering of the
//   degraded state is unbuilt and unverified by this suite; it is named
//   among the repair's live-host acceptance steps in the gate evidence.
//   Plugin-loading failure (setup throwing) happens before any supervisor
//   surface exists — a host-level limit, named in the live-host step.
// - The CLI fence remains lexical: the documented quoting residual stays
//   and is pinned as allowed; the claim is reduced in the docs rather than
//   adding an interpreter parser (the capture's explicit decision point).
// - Incident appends stay best-effort: a failed append must not change an
//   authorization decision (pinned by obstructing the incident path).
// - The candidate unit pins (server-mode.test.ts, cli-guard.test.ts) stay
//   in the full suite; this suite exercises the same decisions through
//   the production wiring.
//
// Counts and RED decomposition are recorded in the gate evidence file.

import { afterEach, describe, expect, mock, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

mock.module("@opencode/plugin", () => ({ Plugin: { define: (definition: any) => definition } }))
mock.module("@opencode/plugin/rpc", () => ({ Rpc: { define: (definition: any) => definition } }))

const directories: string[] = []
const hosts: Array<{ dispose: () => unknown }> = []
const originalArgv = [...process.argv]

afterEach(async () => {
  process.argv = [...originalArgv]
  for (const host of hosts.splice(0)) {
    try {
      await host.dispose()
    } catch {}
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function git(dir: string, ...args: string[]): Promise<void> {
  const proc = Bun.spawnSync(["git", ...args], { cwd: dir })
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`)
}

const GIT_IDENTITY = ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]

function policyJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    enabled: true,
    mode: "steer",
    workflow: "tdd",
    version: 1,
    contract: "AGENTS.md",
    paths: { tests: ["test/**"], impl: ["src/**"], docs: ["docs/**"], config: ["*.json"] },
    commands: { test: "bun test" },
    ...overrides,
  })
}

function miniFlow(name: string): Record<string, any> {
  return {
    format: 1,
    name,
    description: "Authority repair fixture.",
    roles: { paths: ["tests", "impl"], optional_paths: ["docs"], commands: ["test"] },
    initial: "red",
    stages: {
      red: { description: "Write.", next: ["green"] },
      green: { description: "Done.", terminal: true },
    },
    scope: { red: { write: ["tests", "docs"] }, green: { write: ["impl"] } },
    transitions: { "red -> green": [{ approval: "user" }] },
    locks: [],
  }
}

interface ProjectSpec {
  policy?: string | null
  workflows?: Record<string, string>
}

async function makeProject(spec: ProjectSpec = {}): Promise<string> {
  const worktree = await mkdtemp(join(tmpdir(), "ws-authority-"))
  directories.push(worktree)
  await mkdir(join(worktree, "test"), { recursive: true })
  await mkdir(join(worktree, "src"), { recursive: true })
  await writeFile(join(worktree, "AGENTS.md"), "# contract\n")
  await writeFile(join(worktree, "test", "a.test.ts"), "placeholder\n")
  await writeFile(join(worktree, "src", "a.ts"), "placeholder\n")
  if (spec.workflows !== undefined) {
    await mkdir(join(worktree, ".opencode", "workflows"), { recursive: true })
    for (const [name, contents] of Object.entries(spec.workflows)) {
      await writeFile(join(worktree, ".opencode", "workflows", `${name}.jsonc`), contents)
    }
  }
  if (spec.policy !== null) {
    await mkdir(join(worktree, ".opencode"), { recursive: true })
    await writeFile(join(worktree, ".opencode", "workflow.jsonc"), spec.policy ?? policyJson())
  }
  await git(worktree, "init")
  await git(worktree, ...GIT_IDENTITY, "add", "-A")
  await git(worktree, ...GIT_IDENTITY, "commit", "-m", "init")
  return worktree
}

interface FakeHost {
  handlers: Record<string, (input: any) => Promise<any>>
  tools: Record<string, any>
  hooks: { permission?: (event: any) => Promise<any> }
  events: Array<{ type: string; payload: any }>
  dispose: () => unknown
}

async function startHost(
  worktree: string,
  options: { subscribeError?: Error; sessionGetError?: Error } = {},
): Promise<FakeHost> {
  const handlers: Record<string, any> = {}
  const tools: Record<string, any> = {}
  const hooks: { permission?: any } = {}
  const events: Array<{ type: string; payload: any }> = []
  const ctx: any = {
    location: { directory: worktree },
    rpc: {
      register: async (_schema: any, registered: any) => {
        Object.assign(handlers, registered)
        return {
          events: {
            emit: async (type: string, payload: any) => {
              events.push({ type, payload })
            },
          },
        }
      },
    },
    tool: {
      transform: async (callback: any) =>
        callback({
          namespace: () => {},
          add: (tool: any) => {
            tools[tool.name] = tool
          },
        }),
    },
    permission: {
      hook: async (_name: string, callback: any) => {
        hooks.permission = callback
        return { dispose: async () => {} }
      },
    },
    session: {
      get: async ({ sessionID }: any) => {
        if (options.sessionGetError !== undefined) throw options.sessionGetError
        return {
          id: sessionID,
          parentID: undefined,
          agent: "build",
          title: "Authority fixture",
          metadata: {},
          location: { directory: worktree },
        }
      },
      hook: async () => ({ dispose: async () => {} }),
      context: async () => [],
      synthetic: async () => {},
      update: async () => {},
    },
    vcs: { status: async () => [], diff: async () => [] },
    event: {
      subscribe: ({ signal }: any) => {
        if (options.subscribeError !== undefined) throw options.subscribeError
        return (async function* () {
          if (signal.aborted) return
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
        })()
      },
    },
  }
  const module = await import("./index.ts")
  const dispose = await module.default.setup(ctx)
  const host: FakeHost = { handlers, tools, hooks, events, dispose }
  hosts.push(host)
  return host
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function readIncidents(worktree: string): Promise<any[]> {
  try {
    const raw = await readFile(join(worktree, ".opencode", "workflow-state", "incidents.jsonl"), "utf8")
    return raw
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

async function readLedger(worktree: string): Promise<any[]> {
  try {
    const raw = await readFile(join(worktree, ".opencode", "workflow-state", "ledger.jsonl"), "utf8")
    return raw
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 1_000): Promise<boolean> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return false
}

function configEvents(host: FakeHost): Array<{ type: string; payload: any }> {
  return host.events.filter((entry) => entry.type === "configurationError")
}

function stateRoot(worktree: string): string {
  return join(worktree, ".opencode", "workflow-state")
}

const PRIVATE_ARGV = ["opencode", "serve", "--stdio", "--port", "0"]

describe("authority RPCs through production wiring", () => {
  test("shared-service argv: workflowStart refuses and writes no state", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = ["opencode", "serve", "--service"]
    const result = await host.handlers.workflowStart({ sessionID: "ses_a" })
    expect(result.started).toBe(false)
    expect(String(result.reason)).toMatch(/private server/i)
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("shared-service argv: workflowTransition refuses and writes no state", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = ["opencode", "serve", "--service"]
    const result = await host.handlers.workflowTransition({ sessionID: "ses_a", to: "green" })
    expect(result.advanced).toBe(false)
    expect(result.requestId).toBeNull()
    expect(String(result.reason)).toMatch(/private server/i)
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("default-mode argv (neither flag): both authority RPCs refuse", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = ["opencode", "serve", "--port", "4096"]
    const start = await host.handlers.workflowStart({ sessionID: "ses_a" })
    const transition = await host.handlers.workflowTransition({ sessionID: "ses_a", to: "green" })
    expect(start.started).toBe(false)
    expect(String(start.reason)).toMatch(/private server/i)
    expect(transition.advanced).toBe(false)
    expect(String(transition.reason)).toMatch(/private server/i)
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("explicit --service wins over --stdio: both authority RPCs refuse", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = ["opencode", "serve", "--stdio", "--service"]
    const start = await host.handlers.workflowStart({ sessionID: "ses_a" })
    const transition = await host.handlers.workflowTransition({ sessionID: "ses_a", to: "green" })
    expect(start.started).toBe(false)
    expect(transition.advanced).toBe(false)
  })

  test("private --stdio argv: workflowStart reaches the protected operation and starts the instance", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const result = await host.handlers.workflowStart({ sessionID: "ses_a" })
    expect(result.started).toBe(true)
    expect(typeof result.instanceId).toBe("string")
    const { readInstance } = await import("./instances.ts")
    const record = await readInstance({ worktree, instanceId: result.instanceId })
    expect(record.stage).toBe("red")
    expect(record.status).toBe("active")
  })
})

describe("permission hook through production wiring", () => {
  test("a CLI shell command is denied before an instance exists, with the boundary message and an incident", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    const event: any = {
      action: "shell",
      resources: ["opencode --standalone api get /api/info"],
      sessionID: "ses_cli",
    }
    await host.hooks.permission?.(event)
    expect(event.effect).toBe("deny")
    expect(event.message).toBe(
      "workflow supervisor: the opencode CLI is reserved to the user; an agent may not start or call a server",
    )
    const recorded = await waitFor(async () =>
      (await readIncidents(worktree)).some(
        (entry) =>
          entry.kind === "cli_fence_denied" &&
          entry.sessionID === "ses_cli" &&
          String(entry.detail).includes("opencode --standalone api get /api/info"),
      ),
    )
    expect(recorded).toBe(true)
  })

  test("a CLI shell command is denied while an instance is active, with an incident", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const started = await host.handlers.workflowStart({ sessionID: "ses_cli_active" })
    expect(started.started).toBe(true)
    const event: any = {
      action: "shell",
      resources: ["opencode --standalone api get /api/info"],
      sessionID: "ses_cli_active",
    }
    await host.hooks.permission?.(event)
    expect(event.effect).toBe("deny")
    expect(event.message).toBe(
      "workflow supervisor: the opencode CLI is reserved to the user; an agent may not start or call a server",
    )
    const recorded = await waitFor(async () =>
      (await readIncidents(worktree)).some(
        (entry) => entry.kind === "cli_fence_denied" && entry.sessionID === "ses_cli_active",
      ),
    )
    expect(recorded).toBe(true)
  })

  test("ordinary shell commands that merely mention opencode are untouched", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    for (const command of ["git status", "git log --grep opencode", "cat opencode.log", "ls .opencode"]) {
      const event: any = { action: "shell", resources: [command], sessionID: "ses_ordinary" }
      await host.hooks.permission?.(event)
      expect(event.effect).toBeUndefined()
      expect(event.message).toBeUndefined()
    }
    expect(await exists(join(stateRoot(worktree), "incidents.jsonl"))).toBe(false)
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("a project without a policy is left alone by the hook", async () => {
    const worktree = await makeProject({ policy: null })
    const host = await startHost(worktree)
    const event: any = { action: "shell", resources: ["opencode --standalone api get /api/info"], sessionID: "ses_off" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("a malformed policy leaves the hook fail-open and silent (the fail-open usability branch)", async () => {
    const worktree = await makeProject({ policy: "{ not valid json" })
    const host = await startHost(worktree)
    const event: any = { action: "shell", resources: ["opencode --standalone api get /api/info"], sessionID: "ses_bad" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(event.message).toBeUndefined()
  })

  test("a workflow definition that fails to resolve leaves the hook silent (resolution-failure branch)", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "steer", workflow: "project:broken" }),
      workflows: { broken: "{ not valid json" },
    })
    const host = await startHost(worktree)
    const event: any = {
      action: "shell",
      resources: ["opencode --standalone api get /api/info"],
      sessionID: "ses_resolve_fail",
    }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(event.message).toBeUndefined()
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("with no active instance the write fence leaves an edit untouched (instance-absent branch)", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    const event: any = { action: "edit", resources: ["src/a.ts"], sessionID: "ses_no_instance" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(event.message).toBeUndefined()
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("a session lookup failure leaves the hook silent", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree, { sessionGetError: new Error("session gone") })
    const event: any = { action: "shell", resources: ["opencode --standalone api get /api/info"], sessionID: "ses_gone" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(event.message).toBeUndefined()
  })

  test("a hook error is swallowed and leaves the event untouched (catch-all branch)", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    const event: any = { sessionID: "ses_throw", resources: ["x"] }
    Object.defineProperty(event, "action", {
      get() {
        throw new Error("boom")
      },
    })
    await expect(host.hooks.permission?.(event)).resolves.toBeUndefined()
    expect(event.effect).toBeUndefined()
    expect(event.message).toBeUndefined()
  })

  test("documented residual: quoted CLI invocation is not denied (lexical fence) and leaves no workflow state", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    const event: any = {
      action: "shell",
      resources: ["bash -c 'opencode --standalone api get /api/info'"],
      sessionID: "ses_quote",
    }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
    expect(await exists(stateRoot(worktree))).toBe(false)
  })

  test("an incident-write failure leaves the denial intact (best-effort incident)", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    // Obstruct the incident log: a directory where the file should be.
    await mkdir(join(stateRoot(worktree), "incidents.jsonl"), { recursive: true })
    const event: any = {
      action: "shell",
      resources: ["opencode --standalone api get /api/info"],
      sessionID: "ses_incident_fail",
    }
    await host.hooks.permission?.(event)
    expect(event.effect).toBe("deny")
    expect(event.message).toBe(
      "workflow supervisor: the opencode CLI is reserved to the user; an agent may not start or call a server",
    )
  })

  test("an edit to a locked test is denied through the hook with the lock named and an incident", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const started = await host.handlers.workflowStart({ sessionID: "ses_lock" })
    expect(started.started).toBe(true)
    const { takeLock } = await import("./locks.ts")
    const { resolveWorkflowPolicy } = await import("./policy.ts")
    const policy = await resolveWorkflowPolicy(worktree)
    await takeLock({
      worktree,
      instanceId: started.instanceId,
      roles: ["tests"],
      policy: policy?.policy as any,
      at: "red -> green",
    })
    const event: any = { action: "edit", resources: ["test/a.test.ts"], sessionID: "ses_lock" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBe("deny")
    expect(event.message).toBe("workflow supervisor: locked:red-green-tests")
    const recorded = await waitFor(async () =>
      (await readIncidents(worktree)).some(
        (entry) =>
          entry.kind === "write_fence_denied" &&
          String(entry.detail).includes("test/a.test.ts") &&
          String(entry.detail).includes("locked:"),
      ),
    )
    expect(recorded).toBe(true)
  })

  test("enforce-mode scope denies a write outside the stage's writable roles through the hook", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "enforce", workflow: "project:mini" }),
      workflows: { mini: JSON.stringify(miniFlow("mini")) },
    })
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const started = await host.handlers.workflowStart({ sessionID: "ses_scope" })
    expect(started.started).toBe(true)
    const event: any = { action: "edit", resources: ["src/a.ts"], sessionID: "ses_scope" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBe("deny")
    expect(String(event.message)).toContain("not writable in 'red'")
  })

  test("below enforce the same out-of-stage write is allowed by the hook (A29 mode gate)", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "steer", workflow: "project:mini" }),
      workflows: { mini: JSON.stringify(miniFlow("mini")) },
    })
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const started = await host.handlers.workflowStart({ sessionID: "ses_scope_steer" })
    expect(started.started).toBe(true)
    const event: any = { action: "edit", resources: ["src/a.ts"], sessionID: "ses_scope_steer" }
    await host.hooks.permission?.(event)
    expect(event.effect).toBeUndefined()
  })
})

describe("degraded state surfaces", () => {
  test("enforce policy with an unresolvable workflow surfaces degraded on the badge and emits configurationError", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "enforce", workflow: "does-not-exist" }),
    })
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_degraded" })
    expect(badge.active).toBe(true)
    expect(badge.degraded).toBeTruthy()
    expect(typeof badge.degraded.code).toBe("string")
    expect(badge.degraded.code.length).toBeGreaterThan(0)
    expect(String(badge.degraded.message)).toContain("does-not-exist")
    const emitted = configEvents(host)
    expect(emitted).toHaveLength(1)
    expect(String(emitted[0].payload.message)).toContain("does-not-exist")
  })

  test("degraded emission is deduplicated across repeated badge reads", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "enforce", workflow: "does-not-exist" }),
    })
    const host = await startHost(worktree)
    await host.handlers.supervisionBadge({ sessionID: "ses_degraded" })
    await host.handlers.supervisionBadge({ sessionID: "ses_degraded" })
    expect(configEvents(host)).toHaveLength(1)
  })

  test("a malformed policy (activation failure) surfaces degraded instead of a silent inactive badge", async () => {
    const worktree = await makeProject({ policy: "{ not valid json" })
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_bad_policy" })
    expect(badge.degraded).toBeTruthy()
    expect(String(badge.degraded.message)).toMatch(/Malformed workflow policy/i)
    const emitted = configEvents(host)
    expect(emitted).toHaveLength(1)
    expect(String(emitted[0].payload.message)).toMatch(/Malformed workflow policy/i)
  })

  test("a workflow definition that fails to load surfaces degraded below enforce too", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "steer", workflow: "project:broken" }),
      workflows: { broken: "{ not valid json" },
    })
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_broken" })
    expect(badge.degraded).toBeTruthy()
    expect(typeof badge.degraded.code).toBe("string")
    expect(String(badge.degraded.message).length).toBeGreaterThan(0)
    expect(configEvents(host)).toHaveLength(1)
  })

  test("unresolvable workflow name below enforce: contract-only with a visible fallback, not degraded", async () => {
    const worktree = await makeProject({ policy: policyJson({ mode: "steer", workflow: "does-not-exist" }) })
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_floor" })
    expect(badge.active).toBe(true)
    expect(badge.mode).toBe("steer")
    const emitted = configEvents(host)
    expect(emitted).toHaveLength(1)
    expect(badge.degraded).toBeNull()
    expect(String(emitted[0].payload.message)).toContain("does-not-exist")
    expect(String(emitted[0].payload.message)).toContain("steer")
    expect(String(emitted[0].payload.message)).toMatch(/contract-only/i)
    const entries = await readLedger(worktree)
    const record = entries.find((entry) => entry.kind === "workflow-fallback")
    expect(record).toBeTruthy()
    expect(record.mode).toBe("steer")
    expect(record.workflow).toBe("does-not-exist")
    expect(record.default).toBe("contract-only")
    // Repeated reads do not repeat the visible fallback.
    await host.handlers.supervisionBadge({ sessionID: "ses_floor" })
    expect(configEvents(host)).toHaveLength(1)
    expect((await readLedger(worktree)).filter((entry) => entry.kind === "workflow-fallback")).toHaveLength(1)
  })

  test("absent workflow pointer below enforce: contract-only with the same visible fallback", async () => {
    const policy = JSON.parse(policyJson({ mode: "advisory" }))
    delete policy.workflow
    const worktree = await makeProject({ policy: JSON.stringify(policy) })
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_floor_absent" })
    expect(badge.active).toBe(true)
    expect(badge.mode).toBe("advisory")
    const emitted = configEvents(host)
    expect(emitted).toHaveLength(1)
    expect(badge.degraded).toBeNull()
    expect(String(emitted[0].payload.message)).toContain("advisory")
    expect(String(emitted[0].payload.message)).toMatch(/contract-only/i)
    const record = (await readLedger(worktree)).find((entry) => entry.kind === "workflow-fallback")
    expect(record).toBeTruthy()
    expect(record.mode).toBe("advisory")
    expect(record.workflow).toBeNull()
    expect(record.default).toBe("contract-only")
  })

  test("the RPC schemas declare degraded on the badge output and the stateUpdated event", async () => {
    const { WorkflowSupervisorRpc } = await import("./rpc.ts")
    const output = (WorkflowSupervisorRpc as any).methods.supervisionBadge.output
    expect(output.properties.degraded).toBeTruthy()
    expect(output.required).toContain("degraded")
    const eventSchema = (WorkflowSupervisorRpc as any).events.stateUpdated.schema
    expect(eventSchema.properties.degraded).toBeTruthy()
    expect(eventSchema.required).toContain("degraded")
  })

  test("a healthy policy reports no degraded state", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree)
    const badge = await host.handlers.supervisionBadge({ sessionID: "ses_healthy" })
    expect(badge.active).toBe(true)
    expect(badge.degraded).toBeNull()
    expect(configEvents(host)).toHaveLength(0)
  })

  test("host event-stream failure surfaces degraded with the failure message and an event", async () => {
    const worktree = await makeProject()
    const host = await startHost(worktree, { subscribeError: new Error("stream dead") })
    let degraded: any = null
    await waitFor(async () => {
      const badge = await host.handlers.supervisionBadge({ sessionID: "ses_host_fail" })
      degraded = badge.degraded
      return degraded != null
    })
    expect(degraded).toBeTruthy()
    expect(String(degraded.message)).toContain("stream dead")
    expect(configEvents(host)).toHaveLength(1)
  })
})

describe("authority boundary persistence", () => {
  test("a failed required record write at the grant boundary rejects the grant and leaves the stage unchanged", async () => {
    const worktree = await makeProject({
      policy: policyJson({ mode: "steer", workflow: "project:mini" }),
      workflows: { mini: JSON.stringify(miniFlow("mini")) },
    })
    const host = await startHost(worktree)
    process.argv = PRIVATE_ARGV
    const started = await host.handlers.workflowStart({ sessionID: "ses_grant" })
    expect(started.started).toBe(true)
    const instanceId = started.instanceId
    // Park a pending transition through the production transition tool
    // (the mini workflow's only rule is an approval rule).
    const requested = await host.tools.transition.execute({ to: "green" }, { sessionID: "ses_grant" })
    const parsed = JSON.parse(String(requested.content))
    expect(parsed.outcome).toBe("pending")
    // Corrupt the ledger so the required grant record cannot persist.
    const ledgerPath = join(stateRoot(worktree), "ledger.jsonl")
    const ledgerBefore = await readFile(ledgerPath, "utf8")
    await writeFile(ledgerPath, `${ledgerBefore}this line breaks the ledger chain\n`)
    const corruptBytes = await readFile(ledgerPath, "utf8")
    const granted = await host.handlers.workflowTransition({ sessionID: "ses_grant", to: "green" })
    expect(granted.advanced).toBe(false)
    expect(String(granted.reason)).toMatch(/ledger corrupt/i)
    const { readInstance } = await import("./instances.ts")
    expect((await readInstance({ worktree, instanceId })).stage).toBe("red")
    expect(
      await exists(join(stateRoot(worktree), "instances", instanceId, "pending.json")),
    ).toBe(true)
    expect(await readFile(ledgerPath, "utf8")).toBe(corruptBytes)
  })
})
