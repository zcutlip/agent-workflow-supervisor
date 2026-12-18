// Packaging increment 1 — workflow-doctor checks and report.
//
// Contract: docs/phase-ratchet/workflow-supervisor-packaging.md.
// Read-only: this module inspects the host's agent/plugin registries and
// the project state directory; it never writes, creates, or deletes
// anything.

import { constants } from "node:fs"
import { access, stat } from "node:fs/promises"
import { join } from "node:path"
import { STATE_DIR } from "./state.ts"

export interface DoctorResult {
  ok: boolean
  text: string
  failed: string[]
  event?: { code: "doctor_failed"; message: string; fingerprint: string }
}

export interface DoctorDeps {
  directory: string
  listAgents: () => Promise<unknown> | unknown
  listPlugins: () => Promise<unknown> | unknown
}

function dataOf(result: any): any[] {
  if (Array.isArray(result)) return result
  if (Array.isArray(result?.data)) return result.data
  return []
}

function errorText(error: unknown): string {
  if (error && typeof error === "object") {
    const anyError = error as any
    const code = typeof anyError.code === "string" ? anyError.code : ""
    const message = typeof anyError.message === "string" ? anyError.message : String(error)
    return code ? `${code}: ${message}` : message
  }
  return String(error)
}

function pluginSource(entry: any): string {
  const source = entry?.source
  if (source && typeof source.path === "string" && source.path !== "") return source.path
  if (source && typeof source.target === "string" && source.target !== "") return source.target
  return typeof entry?.id === "string" ? entry.id : "unknown"
}

async function checkReviewerAgent(deps: DoctorDeps): Promise<{ ok: boolean; detail: string }> {
  try {
    const agents = dataOf(await deps.listAgents())
    if (agents.some((agent) => agent?.id === "workflow-reviewer")) {
      return { ok: true, detail: "workflow-reviewer is available" }
    }
    return {
      ok: false,
      detail: "workflow-reviewer is not registered — install src/agents/workflow-reviewer.md in the host agents directory",
    }
  } catch (error) {
    return { ok: false, detail: errorText(error) }
  }
}

async function checkPluginRegistration(deps: DoctorDeps): Promise<{ ok: boolean; detail: string }> {
  try {
    const plugins = dataOf(await deps.listPlugins())
    const matches = plugins.filter((entry) => entry?.id === "local.workflow-supervisor")
    if (matches.length === 1) {
      return { ok: true, detail: "1 active registration (local.workflow-supervisor)" }
    }
    if (matches.length === 0) {
      return { ok: false, detail: "no local.workflow-supervisor registration is loaded" }
    }
    return {
      ok: false,
      detail: `expected 1 registration, found ${matches.length} (${matches.map(pluginSource).join(", ")})`,
    }
  } catch (error) {
    return { ok: false, detail: errorText(error) }
  }
}

async function checkStateDir(directory: string): Promise<{ ok: boolean; detail: string }> {
  const display = STATE_DIR.replaceAll("\\", "/")
  const path = join(directory, STATE_DIR)
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(path)
  } catch (error: any) {
    if (error?.code === "ENOENT") {
      return { ok: true, detail: `not created yet (${display})` }
    }
    return { ok: false, detail: `${errorText(error)} (${display})` }
  }
  if (!info.isDirectory()) {
    return { ok: false, detail: `exists but is not a directory (${display})` }
  }
  try {
    await access(path, constants.R_OK | constants.X_OK)
  } catch (error) {
    return { ok: false, detail: `${errorText(error)} (${display})` }
  }
  return { ok: true, detail: `readable (${display})` }
}

export async function runDoctor(deps: DoctorDeps): Promise<DoctorResult> {
  const checks = [
    { id: "reviewer-agent", ...(await checkReviewerAgent(deps)) },
    { id: "plugin-registration", ...(await checkPluginRegistration(deps)) },
    { id: "state-dir", ...(await checkStateDir(deps.directory)) },
  ]
  const failed = checks.filter((check) => !check.ok).map((check) => check.id)
  const passed = checks.length - failed.length
  const lines = [`Workflow supervisor doctor: ${failed.length === 0 ? "PASS" : "FAIL"}`, ""]
  for (const check of checks) {
    lines.push(`[${check.ok ? "pass" : "fail"}] ${check.id}: ${check.detail}`)
  }
  lines.push(
    "",
    failed.length === 0
      ? `All ${checks.length} checks passed.`
      : `${passed}/${checks.length} checks passed; failed: ${failed.join(", ")}.`,
  )
  const result: DoctorResult = { ok: failed.length === 0, text: lines.join("\n"), failed }
  if (failed.length > 0) {
    result.event = {
      code: "doctor_failed",
      message: `Workflow supervisor doctor found failed checks: ${failed.join(", ")}`,
      fingerprint: `doctor:${failed.join(",")}`,
    }
  }
  return result
}
