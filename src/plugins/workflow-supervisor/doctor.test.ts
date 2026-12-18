// Packaging increment 1 — workflow-doctor RED suite.
//
// Contract: docs/phase-ratchet/workflow-supervisor-packaging.md
// (Packaging increment 1: Doctor).
//
// Decisions taken here, stated for the gate:
// - Tests drive the production plugin entry (index.ts with @opencode/plugin
//   and @opencode/plugin/rpc mocked to identity) and invoke the command
//   object captured from ctx.command.transform, the same fake-client
//   pattern used by the authority suite.
// - Fake host shapes mirror the verified OpenCode v2.6.4 API:
//   ctx.agent.list()/ctx.plugin.list() -> { location, data },
//   ctx.command.transform(editor) with editor.add({ name, description,
//   execute }), and command execute receiving { sessionID }.
// - The report text, event payload, checks, and read-only guarantee are
//   pinned as written in the contract; filesystem cases use real temp
//   directories on disk (missing, directory, file, chmod unreadable).
// - The existing locked authority suite's fake host has no ctx.command;
//   registration is expected to feature-detect it so setup stays green
//   there while registering on the real host.
//
// Counts and RED decomposition are recorded in the gate evidence file.

import { afterEach, describe, expect, mock, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

mock.module("@opencode/plugin", () => ({ Plugin: { define: (definition: any) => definition } }))
mock.module("@opencode/plugin/rpc", () => ({ Rpc: { define: (definition: any) => definition } }))

const directories: string[] = []
const hosts: Array<{ dispose: () => unknown }> = []

afterEach(async () => {
  for (const host of hosts.splice(0)) {
    try {
      await host.dispose()
    } catch {}
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

const SUPERVISOR_PLUGIN = {
  id: "local.workflow-supervisor",
  source: {
    type: "local",
    path: "/Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor",
  },
  features: { server: true, tui: true, rpc: true },
  state: { status: "active" },
}

const UNRELATED_PLUGINS = [
  {
    id: "opencode.agent",
    source: { type: "builtin" },
    features: { server: true },
    state: { status: "active" },
  },
  {
    id: "codebase-index",
    source: { type: "package", target: "open-codebase-index", version: "0.41.0" },
    features: { server: true },
    state: { status: "active" },
  },
]

const DEFAULT_AGENTS = [{ id: "build" }, { id: "workflow-reviewer" }]

interface FakeHost {
  commands: Record<string, any>
  synthetics: Array<{ sessionID: string; text: string; metadata?: any }>
  events: Array<{ type: string; payload: any }>
  dispose: () => unknown
}

interface HostOptions {
  agents?: Array<{ id: string }>
  agentListError?: Error
  plugins?: Array<any>
  pluginListError?: Error
  sessionDir?: string
  sessionGetError?: Error
  locationDir?: string
  noCommandApi?: boolean
}

async function startHost(projectDir: string, options: HostOptions = {}): Promise<FakeHost> {
  const locationDir = options.locationDir ?? projectDir
  const commands: Record<string, any> = {}
  const synthetics: FakeHost["synthetics"] = []
  const events: FakeHost["events"] = []
  const ctx: any = {
    location: { directory: locationDir },
    rpc: {
      register: async (_schema: any, registered: any) => ({
        dispose: async () => {},
        events: {
          emit: async (type: string, payload: any) => {
            events.push({ type, payload })
          },
        },
      }),
    },
    tool: {
      transform: async (callback: any) =>
        callback({
          namespace: () => {},
          add: () => {},
        }),
    },
    permission: {
      hook: async () => ({ dispose: async () => {} }),
    },
    session: {
      get: async ({ sessionID }: any) => {
        if (options.sessionGetError !== undefined) throw options.sessionGetError
        return {
          id: sessionID,
          parentID: undefined,
          agent: "build",
          title: "Doctor fixture",
          metadata: {},
          location: { directory: options.sessionDir ?? projectDir },
        }
      },
      hook: async () => ({ dispose: async () => {} }),
      context: async () => [],
      synthetic: async (message: { sessionID: string; text: string; metadata?: any }) => {
        synthetics.push(message)
      },
      update: async () => ({}),
    },
    vcs: { status: async () => [], diff: async () => [] },
    event: {
      subscribe: ({ signal }: any) => {
        return (async function* () {
          if (signal.aborted) return
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
        })()
      },
    },
    agent: {
      list: async () => {
        if (options.agentListError !== undefined) throw options.agentListError
        return { location: { directory: locationDir }, data: options.agents ?? DEFAULT_AGENTS }
      },
    },
    plugin: {
      list: async () => {
        if (options.pluginListError !== undefined) throw options.pluginListError
        return {
          location: { directory: locationDir },
          data: options.plugins ?? [UNRELATED_PLUGINS[0], SUPERVISOR_PLUGIN, UNRELATED_PLUGINS[1]],
        }
      },
    },
  }
  if (options.noCommandApi !== true) {
    ctx.command = {
      transform: async (callback: any) => {
        await callback({
          add: (command: any) => {
            commands[command.name] = command
          },
        })
        return { dispose: async () => {} }
      },
    }
  }
  const module = await import("./index.ts")
  const dispose = await module.default.setup(ctx)
  const host: FakeHost = { commands, synthetics, events, dispose }
  hosts.push(host)
  return host
}

interface ProjectOptions {
  state?: "absent" | "dir" | "file" | "unreadable"
  policy?: boolean
}

async function makeProject(options: ProjectOptions = {}): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "ws-doctor-"))
  directories.push(directory)
  await mkdir(join(directory, ".opencode"), { recursive: true })
  if (options.policy === true) {
    await writeFile(join(directory, ".opencode", "workflow.jsonc"), '{"enabled":false}\n')
  }
  const state = options.state ?? "dir"
  if (state === "dir" || state === "unreadable") {
    await mkdir(join(directory, ".opencode", "workflow-state"), { recursive: true })
    await writeFile(join(directory, ".opencode", "workflow-state", "seed.txt"), "seed\n")
    if (state === "unreadable") await chmod(join(directory, ".opencode", "workflow-state"), 0o000)
  } else if (state === "file") {
    await writeFile(join(directory, ".opencode", "workflow-state"), "not a directory\n")
  }
  return directory
}

function doctorCommand(host: FakeHost): any {
  const command = host.commands["workflow-doctor"]
  expect(command).toBeTruthy()
  return command
}

async function runDoctor(host: FakeHost, sessionID = "ses_doctor"): Promise<void> {
  await doctorCommand(host).execute({ sessionID })
}

function configEvents(host: FakeHost): Array<{ type: string; payload: any }> {
  return host.events.filter((entry) => entry.type === "configurationError")
}

async function snapshot(directory: string): Promise<string> {
  const lines: string[] = []
  const walk = async (current: string, relative: string): Promise<void> => {
    const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const path = join(current, entry.name)
      const name = relative === "" ? entry.name : `${relative}/${entry.name}`
      if (entry.isDirectory()) {
        lines.push(`d ${name}`)
        await walk(path, name)
      } else {
        lines.push(`f ${name} ${await readFile(path, "utf8")}`)
      }
    }
  }
  await walk(directory, "")
  return lines.join("\n")
}

describe("workflow-doctor command registration", () => {
  test("setup registers workflow-doctor through ctx.command.transform with a description and execute", async () => {
    const project = await makeProject()
    const host = await startHost(project)
    expect(Object.keys(host.commands)).toContain("workflow-doctor")
    const command = doctorCommand(host)
    expect(typeof command.description).toBe("string")
    expect(command.description.length).toBeGreaterThan(0)
    expect(typeof command.execute).toBe("function")
  })

  test("setup stays compatible with a context that has no command API", async () => {
    const project = await makeProject()
    const host = await startHost(project, { noCommandApi: true })
    expect(Object.keys(host.commands)).toHaveLength(0)
  })
})

describe("workflow-doctor checks and report", () => {
  test("all checks pass: exact report, one synthetic message, no event, no mutation", async () => {
    const project = await makeProject({ state: "dir" })
    const before = await snapshot(project)
    const host = await startHost(project)
    await runDoctor(host)
    const report = [
      "Workflow supervisor doctor: PASS",
      "",
      "[pass] reviewer-agent: workflow-reviewer is available",
      "[pass] plugin-registration: 1 active registration (local.workflow-supervisor)",
      "[pass] state-dir: readable (.opencode/workflow-state)",
      "",
      "All 3 checks passed.",
    ].join("\n")
    expect(host.synthetics).toHaveLength(1)
    expect(host.synthetics[0].sessionID).toBe("ses_doctor")
    expect(host.synthetics[0].text).toBe(report)
    expect(host.synthetics[0].metadata?.workflowDoctor).toBe(true)
    expect(configEvents(host)).toHaveLength(0)
    expect(await snapshot(project)).toBe(before)
  })

  test("absent state directory passes as not created yet and creates nothing", async () => {
    const project = await makeProject({ state: "absent" })
    const before = await snapshot(project)
    const host = await startHost(project)
    await runDoctor(host)
    expect(host.synthetics[0].text).toBe(
      [
        "Workflow supervisor doctor: PASS",
        "",
        "[pass] reviewer-agent: workflow-reviewer is available",
        "[pass] plugin-registration: 1 active registration (local.workflow-supervisor)",
        "[pass] state-dir: not created yet (.opencode/workflow-state)",
        "",
        "All 3 checks passed.",
      ].join("\n"),
    )
    expect(configEvents(host)).toHaveLength(0)
    expect(await snapshot(project)).toBe(before)
    await expect(stat(join(project, ".opencode", "workflow-state"))).rejects.toThrow()
  })

  test("missing reviewer agent fails with the install hint and one configurationError event", async () => {
    const project = await makeProject()
    const host = await startHost(project, { agents: [{ id: "build" }] })
    await runDoctor(host, "ses_no_agent")
    expect(host.synthetics[0].text).toBe(
      [
        "Workflow supervisor doctor: FAIL",
        "",
        "[fail] reviewer-agent: workflow-reviewer is not registered — install src/agents/workflow-reviewer.md in the host agents directory",
        "[pass] plugin-registration: 1 active registration (local.workflow-supervisor)",
        "[pass] state-dir: readable (.opencode/workflow-state)",
        "",
        "2/3 checks passed; failed: reviewer-agent.",
      ].join("\n"),
    )
    const events = configEvents(host)
    expect(events).toHaveLength(1)
    expect(events[0].payload).toEqual({
      code: "doctor_failed",
      message: "Workflow supervisor doctor found failed checks: reviewer-agent",
      fingerprint: "doctor:reviewer-agent",
    })
  })

  test("unrelated plugin entries are ignored and exactly one supervisor registration passes", async () => {
    const project = await makeProject()
    const host = await startHost(project, {
      plugins: [UNRELATED_PLUGINS[0], SUPERVISOR_PLUGIN, UNRELATED_PLUGINS[1]],
    })
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain(
      "[pass] plugin-registration: 1 active registration (local.workflow-supervisor)",
    )
    expect(host.synthetics[0].text).toContain("Workflow supervisor doctor: PASS")
  })

  test("zero supervisor registrations fails the plugin check", async () => {
    const project = await makeProject()
    const host = await startHost(project, { plugins: UNRELATED_PLUGINS })
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain(
      "[fail] plugin-registration: no local.workflow-supervisor registration is loaded",
    )
    expect(host.synthetics[0].text).toContain("2/3 checks passed; failed: plugin-registration.")
    expect(configEvents(host)).toHaveLength(1)
    expect(configEvents(host)[0].payload.message).toBe(
      "Workflow supervisor doctor found failed checks: plugin-registration",
    )
    expect(configEvents(host)[0].payload.fingerprint).toBe("doctor:plugin-registration")
  })

  test("two supervisor registrations fail naming the count and both sources", async () => {
    const project = await makeProject()
    const second = {
      id: "local.workflow-supervisor",
      source: { type: "local", path: "/old/opencode-config/src/plugins/workflow-supervisor" },
      features: { server: true },
      state: { status: "active" },
    }
    const host = await startHost(project, { plugins: [SUPERVISOR_PLUGIN, second] })
    await runDoctor(host)
    const text = host.synthetics[0].text
    expect(text).toContain("[fail] plugin-registration: expected 1 registration, found 2")
    expect(text).toContain(SUPERVISOR_PLUGIN.source.path)
    expect(text).toContain(second.source.path)
    expect(configEvents(host)).toHaveLength(1)
  })

  test("regular file at the state path fails as not a directory", async () => {
    const project = await makeProject({ state: "file" })
    const host = await startHost(project)
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain(
      "[fail] state-dir: exists but is not a directory (.opencode/workflow-state)",
    )
    expect(host.synthetics[0].text).toContain("2/3 checks passed; failed: state-dir.")
    expect(configEvents(host)).toHaveLength(1)
    expect(configEvents(host)[0].payload.fingerprint).toBe("doctor:state-dir")
  })

  test("unreadable state directory fails with the access error", async () => {
    const project = await makeProject({ state: "unreadable" })
    const stateDir = join(project, ".opencode", "workflow-state")
    try {
      const host = await startHost(project)
      await runDoctor(host)
      const text = host.synthetics[0].text
      expect(text).toMatch(/\[fail\] state-dir: .*(EACCES|permission denied).*\(\.opencode\/workflow-state\)/)
      expect(text).toContain("2/3 checks passed; failed: state-dir.")
      expect(configEvents(host)).toHaveLength(1)
    } finally {
      await chmod(stateDir, 0o755)
    }
  })

  test("all three failures aggregate into one report and one event naming every failed id", async () => {
    const project = await makeProject({ state: "file", policy: true })
    const duplicate = {
      id: "local.workflow-supervisor",
      source: { type: "local", path: "/old/opencode-config/src/plugins/workflow-supervisor" },
      features: { server: true },
      state: { status: "active" },
    }
    const host = await startHost(project, {
      agents: [{ id: "build" }],
      plugins: [SUPERVISOR_PLUGIN, duplicate],
    })
    await runDoctor(host, "ses_all_fail")
    const text = host.synthetics[0].text
    expect(text.startsWith("Workflow supervisor doctor: FAIL")).toBe(true)
    expect(text).toContain("[fail] reviewer-agent: workflow-reviewer is not registered")
    expect(text).toContain("[fail] plugin-registration: expected 1 registration, found 2")
    expect(text).toContain("[fail] state-dir: exists but is not a directory (.opencode/workflow-state)")
    expect(text.endsWith("0/3 checks passed; failed: reviewer-agent, plugin-registration, state-dir.")).toBe(true)
    expect(host.synthetics).toHaveLength(1)
    const events = configEvents(host)
    expect(events).toHaveLength(1)
    expect(events[0].payload).toEqual({
      code: "doctor_failed",
      message: "Workflow supervisor doctor found failed checks: reviewer-agent, plugin-registration, state-dir",
      fingerprint: "doctor:reviewer-agent,plugin-registration,state-dir",
    })
  })

  test("uses the invoking session's directory when it differs from the context directory", async () => {
    const contextProject = await makeProject({ state: "dir" })
    const sessionProject = await makeProject({ state: "file" })
    const host = await startHost(contextProject, { sessionDir: sessionProject })
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain(
      "[fail] state-dir: exists but is not a directory (.opencode/workflow-state)",
    )
    expect(host.synthetics[0].text).toContain("Workflow supervisor doctor: FAIL")
  })

  test("falls back to the context directory when session lookup fails", async () => {
    const project = await makeProject({ state: "file" })
    const host = await startHost(project, { sessionGetError: new Error("session gone") })
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain(
      "[fail] state-dir: exists but is not a directory (.opencode/workflow-state)",
    )
    expect(host.synthetics[0].text).toContain("2/3 checks passed; failed: state-dir.")
  })

  test("rejected registry calls become failed checks rather than throwing", async () => {
    const project = await makeProject()
    const host = await startHost(project, {
      agentListError: new Error("agent registry unavailable"),
      pluginListError: new Error("plugin registry unavailable"),
    })
    await runDoctor(host)
    const text = host.synthetics[0].text
    expect(text).toMatch(/\[fail\] reviewer-agent: .*agent registry unavailable/)
    expect(text).toMatch(/\[fail\] plugin-registration: .*plugin registry unavailable/)
    expect(text).toContain("[pass] state-dir: readable (.opencode/workflow-state)")
    expect(text).toContain("1/3 checks passed; failed: reviewer-agent, plugin-registration.")
    expect(configEvents(host)).toHaveLength(1)
  })

  test("works without workflow.jsonc and leaves an unmodified failing project untouched", async () => {
    const project = await makeProject({ state: "file" })
    const before = await snapshot(project)
    const host = await startHost(project, { agents: [] })
    await runDoctor(host)
    expect(host.synthetics[0].text).toContain("Workflow supervisor doctor: FAIL")
    expect(await snapshot(project)).toBe(before)
  })
})
