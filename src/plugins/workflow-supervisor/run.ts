// Phase 4, Increment 5 — run execution: the plugin runs the pinned
// command itself and persists exit code, duration, and output as rule
// evidence. Contract: workflow-supervisor-phase-4.md §7 (`run`),
// adopting the companion run semantics (workflow-format.md §6).
// Locked suite: run.test.ts (A13). Internal-only: nothing here changes
// the running plugin's behavior; wiring that calls this for run rules
// is increment 10's. Amendment A12 authorizes the 64 KiB cap.

export const DEFAULT_RUN_TIMEOUT_MS = 600_000
export const RUN_OUTPUT_LIMIT_BYTES = 64 * 1024

export interface RunRecord {
  command: string
  exitCode: number | null
  timedOut: boolean
  durationMs: number
  timeoutMs: number
  /** Possibly cut to RUN_OUTPUT_LIMIT_BYTES; see `truncated`. */
  output: string
  /** Full combined output, uncapped: the regex match runs on this. */
  fullOutput: string
  outputBytes: number
  truncated: boolean
}

export interface RunVerdict {
  result: "pass" | "fail"
  detail?: string
  evidence: {
    command: string
    exitCode: number | null
    durationMs: number
    output: string
    outputBytes: number
    truncated: boolean
    timeoutMs: number
  }
}

export function resolveCommand(input: {
  definition: Record<string, any>
  policy: { commands?: Record<string, string> }
  role: string
}): string {
  const commands = (input.definition.roles?.commands ?? []) as unknown[]
  if (!commands.includes(input.role)) {
    throw new Error(`Unknown command role '${input.role}'`)
  }
  const bound = input.policy.commands?.[input.role]
  if (typeof bound !== "string" || bound === "") {
    throw new Error(`Command role '${input.role}' is unbound in the policy`)
  }
  return bound
}

async function readStream(stream: ReadableStream<Uint8Array> | null): Promise<string> {
  if (stream === null) return ""
  return await new Response(stream).text()
}

export async function executeCommand(input: {
  worktree: string
  command: string
  timeoutMs?: number
}): Promise<RunRecord> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_RUN_TIMEOUT_MS
  const startedAt = Date.now()
  const proc = Bun.spawn(["sh", "-c", input.command], {
    cwd: input.worktree,
    stdout: "pipe",
    stderr: "pipe",
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    try {
      proc.kill()
    } catch {
      // Already exited; the wait below resolves normally.
    }
  }, timeoutMs)
  const [stdout, stderr, exitCode] = await Promise.all([
    readStream(proc.stdout as ReadableStream<Uint8Array> | null),
    readStream(proc.stderr as ReadableStream<Uint8Array> | null),
    proc.exited,
  ])
  clearTimeout(timer)
  const fullOutput = stdout + stderr
  const fullBytes = new TextEncoder().encode(fullOutput)
  const truncated = fullBytes.length > RUN_OUTPUT_LIMIT_BYTES
  return {
    command: input.command,
    exitCode: timedOut ? null : exitCode,
    timedOut,
    durationMs: Date.now() - startedAt,
    timeoutMs,
    output: truncated ? new TextDecoder().decode(fullBytes.subarray(0, RUN_OUTPUT_LIMIT_BYTES)) : fullOutput,
    fullOutput,
    outputBytes: fullBytes.length,
    truncated,
  }
}

export function evaluateRun(input: {
  rule: { run: string; expect: "pass" | "fail" | number; output_matches?: string }
  record: RunRecord
}): RunVerdict {
  const evidence: RunVerdict["evidence"] = {
    command: input.record.command,
    exitCode: input.record.exitCode,
    durationMs: input.record.durationMs,
    output: input.record.output,
    outputBytes: input.record.outputBytes,
    truncated: input.record.truncated,
    timeoutMs: input.record.timeoutMs,
  }
  if (input.record.timedOut) {
    return { result: "fail", detail: `run exceeded its ${input.record.timeoutMs}ms timeout`, evidence }
  }
  const expected = input.rule.expect
  const passed =
    expected === "pass"
      ? input.record.exitCode === 0
      : expected === "fail"
        ? input.record.exitCode !== null && input.record.exitCode !== 0
        : typeof expected === "number"
          ? input.record.exitCode === expected
          : false
  if (!passed) {
    return { result: "fail", detail: `run expected ${String(expected)}, got exit ${String(input.record.exitCode)}`, evidence }
  }
  if (input.rule.output_matches !== undefined) {
    let pattern: RegExp
    try {
      pattern = new RegExp(input.rule.output_matches)
    } catch {
      return { result: "fail", detail: `invalid output_matches regex: ${input.rule.output_matches}`, evidence }
    }
    if (!pattern.test(input.record.fullOutput)) {
      return { result: "fail", detail: `output does not match ${input.rule.output_matches}`, evidence }
    }
  }
  return { result: "pass", evidence }
}
