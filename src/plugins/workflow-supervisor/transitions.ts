// Phase 4, Increment 4 — transition requests and deterministic rules
// (except `run`). Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §§6–7 plus §15 step
// 4, adopting the companion evaluation order (§5.4) and rule semantics
// (§6). Locked suite: transitions.test.ts (A11). Internal-only:
// `run`/`review`/`approval` evaluate as deferred
// (owning increments 5/7/7); the lock half of step 1 defers to 8.
// `written_before` evaluates against the durable log (increment 9:
// unknown below enforce is non-denying and rides to granted on
// recorded results). Integration lands in increment 10.

import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import {
  diffSinceSnapshot,
  listWorktreeFiles,
  readInstance,
} from "./instances.ts"
import { evaluateLocks } from "./locks.ts"
import { evaluateWrittenBefore } from "./chronology.ts"
import { cycleStartSnapshot, readWriteEvents } from "./writes.ts"
import { evaluateRun, executeCommand, resolveCommand, verifyRunOverlap } from "./run.ts"
import { utcNow, writeJsonAtomic } from "./state.ts"

export interface PolicyBindings {
  paths?: Record<string, string[]>
  commands?: Record<string, string[]>
  contract?: string
}

export interface WindowEvent {
  path: string
  seq: number
}

export type CheckResult = "pass" | "fail" | "deferred" | "unknown"

export interface TransitionCheck {
  id: string
  kind: "scope" | "locks" | "rule"
  primitive?: string
  result: CheckResult
  detail?: string
  evidence?: Record<string, unknown>
  enforced: boolean
}

export interface TransitionEvaluation {
  outcome: "granted" | "denied" | "deferred" | "pending"
  from: string
  to: string
  reason?: string
  checks: TransitionCheck[]
}

const DEFERRED_OWNERS: Record<string, string> = {
  review: "increment 7 (review primitive)",
  approval: "increment 7 (approval primitive)",
}

function runGit(worktree: string, ...args: string[]): { stdout: string; exitCode: number } {
  const proc = Bun.spawnSync(["git", ...args], { cwd: worktree })
  return { stdout: proc.stdout.toString(), exitCode: proc.exitCode }
}

function roleGlobs(policy: PolicyBindings, role: string): string[] {
  if (role === "contract") {
    return policy.contract !== undefined ? [policy.contract] : []
  }
  return policy.paths?.[role] ?? []
}

function matchesAny(globs: string[], path: string): boolean {
  return globs.some((glob) => new Bun.Glob(glob).match(path))
}

export function pathRoles(policy: PolicyBindings, path: string): string[] {  const roles: string[] = []
  for (const role of Object.keys(policy.paths ?? {})) {
    if (matchesAny(policy.paths?.[role] ?? [], path)) roles.push(role)
  }
  if (policy.contract !== undefined && path === policy.contract) roles.push("contract")
  return roles
}

async function diskFiles(worktree: string, globs: string[]): Promise<string[]> {
  const found = new Set<string>()
  for (const glob of globs) {
    for await (const entry of new Bun.Glob(glob).scan({ cwd: worktree, onlyFiles: true })) {
      if (entry === ".git" || entry.startsWith(".git/")) continue
      if (entry === join(".opencode", "workflow-state") || entry.startsWith(join(".opencode", "workflow-state") + "/")) {
        continue
      }
      found.add(entry)
    }
  }
  return [...found].sort()
}

async function readEntryManifest(
  worktree: string,
  instanceId: string,
  ref: string,
): Promise<Record<string, string>> {
  const raw = await readFile(
    join(worktree, ".opencode", "workflow-state", "instances", instanceId, "snapshots", ref),
    "utf8",
  )
  const manifest: unknown = JSON.parse(raw)
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    typeof (manifest as any).files !== "object" ||
    (manifest as any).files === null
  ) {
    throw new Error(`Stage-entry snapshot ${ref} has the wrong shape`)
  }
  return (manifest as any).files as Record<string, string>
}

interface ChangedFile {
  path: string
  status: "modified" | "added" | "deleted"
}

async function changedSinceEntry(
  worktree: string,
  instanceId: string,
  entryFiles: Record<string, string>,
): Promise<ChangedFile[]> {
  const current = new Map<string, string>()
  for (const path of listWorktreeFiles(worktree)) {
    const bytes = await readFile(join(worktree, path))
    current.set(path, `sha256:${Bun.SHA256.hash(bytes, "hex")}`)
  }
  const diff: ChangedFile[] = []
  for (const path of new Set([...Object.keys(entryFiles), ...current.keys()].sort())) {
    const before = entryFiles[path]
    const after = current.get(path)
    if (typeof before === "string" && after === undefined) diff.push({ path, status: "deleted" })
    else if (before === undefined && after !== undefined) diff.push({ path, status: "added" })
    else if (before !== after) diff.push({ path, status: "modified" })
  }
  return diff
}

async function countLines(worktree: string, instanceId: string, ref: string, path: string, status: ChangedFile["status"]): Promise<number> {
  const blob = join(worktree, ".opencode", "workflow-state", "instances", instanceId, "snapshots", "blobs", ref, path)
  const current = join(worktree, path)
  const before = status === "added" ? "/dev/null" : blob
  const after = status === "deleted" ? "/dev/null" : current
  const result = runGit(worktree, "diff", "--no-index", "--numstat", "--", before, after)
  const line = result.stdout.split("\n").find((entry) => entry !== "")
  if (line === undefined) return 0
  const [added, removed] = line.split("\t")
  if (added === "-" || removed === "-") return 0
  return Number(added) + Number(removed)
}

function slug(id: string): string {
  return id.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")
}

/** Keyed persistence for one rule's record. Pure write path shared by
 *  the evaluator and later wiring (increment 10 calls this for run
 *  rules once they execute for real). */
export async function persistRuleEvidence(input: {
  worktree: string
  instanceId: string
  requestId: string
  id: string
  record: {
    kind: "scope" | "locks" | "rule"
    primitive?: string
    result: "pass" | "fail" | "deferred"
    detail?: string
    evidence?: Record<string, unknown>
    enforced: boolean
  }
}): Promise<void> {
  const base = join("instances", input.instanceId, "transitions", input.requestId)
  await writeJsonAtomic(input.worktree, join(base, "rules", `${slug(input.id)}.json`), {
    id: input.id,
    kind: input.record.kind,
    ...(input.record.primitive !== undefined ? { primitive: input.record.primitive } : {}),
    result: input.record.result,
    ...(input.record.detail !== undefined ? { detail: input.record.detail } : {}),
    ...(input.record.evidence !== undefined ? { evidence: input.record.evidence } : {}),
    enforced: input.record.enforced,
  })
}

export interface StageScopeVerdict {
  pass: boolean
  violations: string[]
  changed: number
}

/**
 * Scope evaluation against the stage-entry snapshot: every changed
 * file must be writable in the stage (by path role), unassigned
 * files denied unless the scope allows them. Extracted from the
 * transition step-1 block so informed checkpoints (k) and the
 * hook decision can call the same code the gate runs — one
 * implementation, no drift. Behavior-identical by construction;
 * the locked A11 suite proves it.
 */
/**
 * A36 — the transition review's change set: what the worktree changed
 * since the instance's stage entry. Same helpers the scope check runs,
 * exported so the wiring can hand a reviewer real evidence.
 */
export async function changedSinceStageEntry(input: {
  worktree: string
  instanceId: string
}): Promise<Array<{ path: string; status: string }>> {
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  const entryFiles = await readEntryManifest(input.worktree, input.instanceId, record.stageEntrySnapshot as string)
  return changedSinceEntry(input.worktree, input.instanceId, entryFiles)
}

export async function evaluateStageScope(input: {
  worktree: string
  instanceId: string
  stage: string
  policy: PolicyBindings
  definition: Record<string, any>
}): Promise<StageScopeVerdict> {
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  const scopeEntry = (input.definition.scope as Record<string, any> | undefined)?.[input.stage]
  if (scopeEntry === undefined) return { pass: true, violations: [], changed: 0 }
  const entryFiles = await readEntryManifest(input.worktree, input.instanceId, record.stageEntrySnapshot as string)
  const changed = await changedSinceEntry(input.worktree, input.instanceId, entryFiles)
  const violations: string[] = []
  for (const file of changed) {
    const roles = pathRoles(input.policy, file.path)
    if (roles.length === 0) {
      if (scopeEntry.unassigned !== "allow") violations.push(`${file.path}: unassigned (no path role)`)
      continue
    }
    const writable = roles.some((role) => (scopeEntry.write as string[] | undefined)?.includes(role) === true)
    if (!writable) violations.push(`${file.path}: roles [${roles.join(", ")}] not writable in '${input.stage}'`)
  }
  return { pass: violations.length === 0, violations, changed: changed.length }
}

export async function evaluateTransition(input: {
  worktree: string
  instanceId: string
  definition: Record<string, any>
  policy: PolicyBindings
  to: string
  from?: string
  events?: WindowEvent[]
  requestId?: string
  /**
   * Increment 6 — informed advisory runs the same code with
   * enforced:false. Every check is annotated; validation failures
   * still deny (malformed requests are not enforcement); the outcome
   * follows §10 (denied > pending-on-fail-or-approval > deferred >
   * granted). Default true preserves the locked enforce behavior.
   */
  enforced?: boolean
}): Promise<TransitionEvaluation> {
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  const from = input.from ?? (record.stage as string)
  const transitions = (input.definition.transitions ?? {}) as Record<string, any[]>
  const edge = `${from} -> ${input.to}`

  const deny = (reason: string): TransitionEvaluation => ({ outcome: "denied", from, to: input.to, reason, checks: [] })
  if (typeof input.definition.stages?.[input.to] !== "object") {
    return deny(`Unknown stage '${input.to}': no transition '${edge}' can be requested`)
  }
  if (from !== record.stage) {
    return deny(`Non-current from stage '${from}': instance ${input.instanceId} is in '${record.stage}'`)
  }
  if (!Array.isArray(transitions[edge])) {
    return deny(`Unknown transition '${edge}': not a declared edge from '${from}'`)
  }

  const checks: TransitionCheck[] = []
  const scope = await evaluateStageScope({
    worktree: input.worktree,
    instanceId: input.instanceId,
    stage: from,
    policy: input.policy,
    definition: input.definition,
  })
  const scopeEntry = (input.definition.scope as Record<string, any> | undefined)?.[from]
  if (scopeEntry === undefined) {
    checks.push({ id: `${edge}#scope`, kind: "scope", result: "pass", detail: `Stage '${from}' declares no scope: anything may change` })
  } else {
    checks.push(
      scope.pass
        ? { id: `${edge}#scope`, kind: "scope", result: "pass", evidence: { changed: scope.changed } }
        : { id: `${edge}#scope`, kind: "scope", result: "fail", detail: `Scope violations in '${from}': ${scope.violations.join("; ")}`, evidence: { violations: scope.violations } },
    )
  }

  const lockEval = await evaluateLocks({ worktree: input.worktree, instanceId: input.instanceId, policy: input.policy })
  checks.push(
    lockEval.pass
      ? { id: `${edge}#locks`, kind: "locks", result: "pass", evidence: { locks: lockEval.results } }
      : {
        id: `${edge}#locks`,
        kind: "locks",
        result: "fail",
        detail: `Lock violations: ${lockEval.results.flatMap((result) => result.violations).join("; ")}`,
        evidence: { locks: lockEval.results },
      },
  )

  const window = input.events ?? []
  const enforcedFlag = input.enforced ?? true
  for (let index = 0; index < transitions[edge].length; index++) {
    const rule = transitions[edge][index]
    const id = `${edge}#${index + 1}`
    const primitive = ["run", "changed", "written_before", "diff_budget", "artifact", "committed", "review", "approval"].find(
      (key) => key in rule,
    )
    if (primitive === undefined || primitive in DEFERRED_OWNERS) {
      const owner = primitive === undefined ? "unknown rule type" : DEFERRED_OWNERS[primitive]
      checks.push({ id, kind: "rule", primitive, result: "deferred", detail: `Deferred to ${owner}` })
      continue
    }
    if (primitive === "run") {
      const spec = rule.run as string
      let runCheck: { result: "pass" | "fail"; detail?: string; evidence: Record<string, unknown> }
      try {
        const command = resolveCommand({ definition: input.definition, policy: input.policy, role: spec })
        const record = await executeCommand({ worktree: input.worktree, command })
        const runVerdict = evaluateRun({ rule: rule as { run: string; expect: "pass" | "fail" | number; output_matches?: string }, record })
        if (runVerdict.result === "fail") {
          runCheck = { result: "fail", detail: runVerdict.detail, evidence: runVerdict.evidence as unknown as Record<string, unknown> }
        } else if ((rule as Record<string, unknown>).check_overlap === true) {
          const current = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
          const entryFiles = await readEntryManifest(input.worktree, input.instanceId, current.stageEntrySnapshot as string)
          const changedPaths = (await changedSinceEntry(input.worktree, input.instanceId, entryFiles)).map((file) => file.path)
          const overlap = verifyRunOverlap({ touchedFiles: record.touched, changedPaths })
          runCheck = overlap.overlap
            ? { result: "pass", evidence: { ...(runVerdict.evidence as unknown as Record<string, unknown>), overlap: true } }
            : {
              result: "fail",
              detail: `run passed but touched none of the stage's changed files: ${overlap.reason ?? "no overlap"}`,
              evidence: { ...(runVerdict.evidence as unknown as Record<string, unknown>), overlap: false },
            }
        } else {
          runCheck = { result: "pass", evidence: runVerdict.evidence as unknown as Record<string, unknown> }
        }
      } catch (error: any) {
        runCheck = { result: "fail", detail: `run: ${error?.message ?? error}`, evidence: {} }
      }
      checks.push({ id, kind: "rule", primitive, ...runCheck })
      await persistRuleEvidence({
        worktree: input.worktree,
        instanceId: input.instanceId,
        requestId: input.requestId ?? `rt-${Date.now().toString(36)}`,
        id,
        record: { kind: "rule", primitive, ...runCheck },
      })
      continue
    }
    if (primitive === "changed") {      const globs = roleGlobs(input.policy, rule.changed)
      const matched = window.filter((event) => matchesAny(globs, event.path)).map((event) => event.path)
      const unique = [...new Set(matched)].sort()
      const minFiles = rule.min_files ?? 1
      checks.push(
        unique.length >= minFiles
          ? { id, kind: "rule", primitive, result: "pass", evidence: { matched: unique, minFiles, count: unique.length } }
          : { id, kind: "rule", primitive, result: "fail", detail: `changed '${rule.changed}': ${unique.length} file(s), need ${minFiles}`, evidence: { matched: unique, minFiles, count: unique.length } },
      )
      continue
    }
    if (primitive === "written_before") {
      const spec = rule.written_before as { first: string; then: string }
      const cycle = record.cycle as number
      const logEvents = await readWriteEvents({ worktree: input.worktree, instanceId: input.instanceId, cycle })
      const windowWrites = logEvents
        .filter((event) => event.kind === "write")
        .map((event) => ({ seq: event.seq as number, path: event.path as string }))
      const flagged = [...new Set(
        logEvents
          .filter((event) => event.kind === "shell" && event.mayWrite === true)
          .flatMap((event) => (event.paths as string[]) ?? []),
      )].sort()
      const shellExists: string[] = []
      for (const flaggedPath of flagged) {
        try {
          await stat(join(input.worktree, flaggedPath))
          shellExists.push(flaggedPath)
        } catch {
          // Missing from disk: nothing to order, ignore.
        }
      }
      // Changed since the cycle started: the cycle-start marker's
      // snapshot is the baseline retries stay inside of.
      const marker = await cycleStartSnapshot({ worktree: input.worktree, instanceId: input.instanceId, cycle })
      if (marker === null) {
        const detail = `written_before: no cycle-start marker for cycle ${cycle}`
        checks.push(
          enforcedFlag
            ? { id, kind: "rule", primitive, result: "fail", detail, evidence: { reason: detail } }
            : { id, kind: "rule", primitive, result: "unknown", detail, evidence: { reason: detail } },
        )
        continue
      }
      const changedPaths = (await diffSinceSnapshot({ worktree: input.worktree, instanceId: input.instanceId, snapshot: marker })).map(
        (file) => file.path,
      )
      const verdict = evaluateWrittenBefore({
        first: spec.first,
        then: spec.then,
        policy: input.policy,
        changedPaths,
        events: windowWrites,
        shellPaths: flagged,
        shellExists,
        enforced: enforcedFlag,
      })
      checks.push({
        id,
        kind: "rule",
        primitive,
        result: verdict.result,
        detail: verdict.detail,
        evidence: verdict.evidence as unknown as Record<string, unknown>,
      })
      continue
    }
    if (primitive === "diff_budget") {
      const spec = rule.diff_budget as { roles?: string[]; files?: number; lines?: number }
      const entryFiles = await readEntryManifest(input.worktree, input.instanceId, record.stageEntrySnapshot as string)
      const changed = await changedSinceEntry(input.worktree, input.instanceId, entryFiles)
      const inScope =
        spec.roles === undefined
          ? changed
          : changed.filter((file) => pathRoles(input.policy, file.path).some((role) => spec.roles?.includes(role) === true))
      let lines = 0
      for (const file of inScope) {
        lines += await countLines(input.worktree, input.instanceId, record.stageEntrySnapshot as string, file.path, file.status)
      }
      const over =
        (spec.files !== undefined && inScope.length > spec.files) || (spec.lines !== undefined && lines > spec.lines)
      checks.push({
        id,
        kind: "rule",
        primitive,
        result: over ? "fail" : "pass",
        detail: over ? `diff_budget over limit: ${inScope.length} file(s), ${lines} line(s)` : undefined,
        evidence: { files: inScope.length, lines, limits: { ...(spec.files !== undefined ? { files: spec.files } : {}), ...(spec.lines !== undefined ? { lines: spec.lines } : {}) }, ...(spec.roles !== undefined ? { roles: spec.roles } : {}) },
      })
      continue
    }
    if (primitive === "artifact") {
      const spec = rule.artifact as { role?: string; path?: string; nonempty?: boolean; sections?: string[] }
      const targets =
        spec.path !== undefined ? [spec.path] : await diskFiles(input.worktree, roleGlobs(input.policy, spec.role as string))
      if (targets.length === 0) {
        checks.push({ id, kind: "rule", primitive, result: "fail", detail: `artifact: no file matches role '${spec.role}'` })
        continue
      }
      const failures: string[] = []
      const files: Array<Record<string, unknown>> = []
      for (const target of targets) {
        let text: string | null = null
        try {
          text = await readFile(join(input.worktree, target), "utf8")
        } catch {
          failures.push(`${target}: missing`)
          files.push({ path: target, exists: false })
          continue
        }
        const entry: Record<string, unknown> = { path: target, exists: true }
        if (spec.nonempty === true) {
          entry.nonempty = text.trim().length > 0
          if (!entry.nonempty) failures.push(`${target}: empty`)
        }
        if (spec.sections !== undefined) {
          const missing = spec.sections.filter((section) => !text.includes(section))
          entry.sectionsMissing = missing
          for (const section of missing) failures.push(`${target}: missing section '${section}'`)
        }
        files.push(entry)
      }
      checks.push(
        failures.length === 0
          ? { id, kind: "rule", primitive, result: "pass", evidence: { files } }
          : { id, kind: "rule", primitive, result: "fail", detail: `artifact: ${failures.join("; ")}`, evidence: { files } },
      )
      continue
    }
    if (primitive === "committed") {
      const named = typeof rule.committed === "string" ? [rule.committed] : (rule.committed as string[])
      const roleFiles = new Set<string>()
      for (const role of named) {
        for (const file of await diskFiles(input.worktree, roleGlobs(input.policy, role))) roleFiles.add(file)
      }
      const files = [...roleFiles].sort()
      const minFiles = rule.min_files ?? 1
      const status = runGit(input.worktree, "status", "--porcelain", "-z", "-uall", "--", ...files)
      const tracked = new Set(runGit(input.worktree, "ls-files", "-z", "--", ...files).stdout.split("\0").filter((entry) => entry !== ""))
      const problems: string[] = []
      for (const file of files) {
        if (!tracked.has(file)) problems.push(`${file}: untracked`)
      }
      if (status.stdout !== "") problems.push("working tree not clean for role files")
      if (files.length < minFiles) problems.push(`${files.length} file(s), need ${minFiles}`)
      let sinceEvidence: Record<string, unknown> = {}
      if (rule.since === "stage" && problems.length === 0) {
        // git --since is inclusive at second resolution, so a fixture
        // commit landing in the same second as stage entry would count.
        // Filter by strict commit timestamp: only commits strictly after
        // entry count as "since stage entry".
        const entryEpoch = Math.floor(Date.parse(record.stageEnteredAt as string) / 1000)
        const log = runGit(
          input.worktree,
          "log",
          `--since=${record.stageEnteredAt as string}`,
          "--pretty=%H %ct",
          "--",
          ...files,
        )
        const recent: string[] = []
        for (const line of log.stdout.split("\n")) {
          const [hash, ct] = line.trim().split(" ")
          if (hash !== undefined && hash !== "" && Number(ct) > entryEpoch) recent.push(hash)
        }
        let inRole: string[] = []
        if (recent.length > 0) {
          // Revisions come before any `--`: the hashes are revs, not paths.
          const show = runGit(input.worktree, "show", "--name-only", "--pretty=format:", "-z", ...recent)
          const touched = show.stdout.split("\0").map((entry) => entry.trim()).filter((entry) => entry !== "")
          inRole = touched.filter((entry) => files.includes(entry))
        }
        sinceEvidence = { sinceStage: inRole.length > 0, committedSinceEntry: [...new Set(inRole)].sort() }
        if (inRole.length === 0) problems.push("no commit since stage entry touches role files")
      }
      checks.push(
        problems.length === 0
          ? { id, kind: "rule", primitive, result: "pass", evidence: { files, clean: true, minFiles, ...sinceEvidence } }
          : { id, kind: "rule", primitive, result: "fail", detail: `committed: ${problems.join("; ")}`, evidence: { files, clean: status.stdout === "", minFiles, ...sinceEvidence } },
      )
      continue
    }
  }

  const enforced = input.enforced ?? true
  // Every check carries the mode it ran under; the annotation happens
  // once, after evaluation, so the rule code paths stay identical.
  for (const check of checks) check.enforced = enforced

  const declaresApproval = transitions[edge].some(
    (rule) => typeof rule === "object" && rule !== null && "approval" in rule,
  )
  const outcome = enforced
    ? checks.some((check) => check.result === "fail")
      ? "denied"
      : checks.some((check) => check.result === "deferred")
        ? "deferred"
        : "granted"
    : checks.some((check) => check.result === "fail") || declaresApproval
      ? "pending"
      : checks.some((check) => check.result === "deferred")
        ? "deferred"
        : "granted"

  const requestId = input.requestId ?? `rt-${Date.now().toString(36)}`
  const base = join("instances", input.instanceId, "transitions", requestId)
  const transitionRecord = {
    requestId,
    instanceId: input.instanceId,
    from,
    to: input.to,
    outcome,
    ...(outcome === "denied" && checks.length === 0 ? {} : {}),
    checks: checks.map((check) => ({ id: check.id, result: check.result, enforced: check.enforced })),
  }
  for (const check of checks) {
    await persistRuleEvidence({
      worktree: input.worktree,
      instanceId: input.instanceId,
      requestId,
      id: check.id,
      record: {
        kind: check.kind,
        ...(check.primitive !== undefined ? { primitive: check.primitive } : {}),
        result: check.result,
        ...(check.detail !== undefined ? { detail: check.detail } : {}),
        ...(check.evidence !== undefined ? { evidence: check.evidence } : {}),
        enforced: check.enforced,
      },
    })
  }
  await writeJsonAtomic(input.worktree, join(base, "transition.json"), transitionRecord)

  return { outcome, from, to: input.to, checks }
}

// enterStage lives in instances.ts (instance-state primitive alongside
// takeStageEntrySnapshot and readInstance). Re-exported here so the
// increment-4 call sites keep working; new code imports it from
// instances.ts directly.
export { enterStage } from "./instances.ts"
