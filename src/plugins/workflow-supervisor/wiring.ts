// Phase 4, Increment 10 — core runtime wiring: the decision
// functions and request/advance/consume flows that connect every
// built increment into the running plugin. Host-coupled
// registrations (the workflow_transition tool, the user-only grant
// command, the observer's calls into these functions, hook
// subscription) are implementation verified live per the
// done-criterion — not pinned here. Locked suite: wiring.test.ts
// (A26). Internal-only.

import { readFile, readdir, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { classifyShellCommand } from "./classify.ts"
import { readInstance, readCurrent } from "./instances.ts"
import { statePath, sha256Hex, canonicalize, appendLedgerEntry, ensureStateRoot, writeJsonAtomic } from "./state.ts"
import { evaluateTransition, pathRoles } from "./transitions.ts"
import { isGrantSatisfied, recordGrant, USER_GRANT_SOURCE } from "./grants.ts"
import { activeLocks, isLocked } from "./locks.ts"
import type { EpisodeState } from "./routing.ts"

/** The worktree's current instance, or null when none is active (nothing to log, no routing). */
export async function resolveTurnInstance(input: { worktree: string }): Promise<{ instanceId: string } | null> {
  let currentId: string
  try {
    currentId = await readCurrent(input.worktree)
  } catch {
    return null
  }
  try {
    const record = await readInstance({ worktree: input.worktree, instanceId: currentId })
    if (record.status !== "active") return null
    return { instanceId: currentId }
  } catch {
    return null
  }
}

export type DrivenMode = "user" | "agent"

/** Stage-driven routing basis: user-driven suspends automatics; absent or unknown stages default to agent (current behavior preserved, fail-open to reviews). */
export function stageDriven(input: { definition: { stages?: Record<string, any> } | null; stage: string }): DrivenMode {
  const declared = input.definition?.stages?.[input.stage]?.driven
  return declared === "user" ? "user" : "agent"
}

/** Contract-file routing is the legacy proxy: on only where no stage declarations exist (superseded by stage-driven routing where stages exist — §12). */
export function usesContractRouting(input: { definition: { stages?: Record<string, any> } | null }): boolean {
  const stages = input.definition?.stages
  return stages === undefined || Object.keys(stages).length === 0
}

export function stageSuppressesAutomatics(input: {
  definition: { stages?: Record<string, any> } | null
  stage: string
  episodeMode: "delegate" | "collab"
}): { suppress: boolean; reason: string } {
  if (stageDriven({ definition: input.definition, stage: input.stage }) === "user") {
    return { suppress: true, reason: `Stage '${input.stage}' is user-driven: per-turn automatics suspended` }
  }
  if (input.episodeMode === "collab") {
    return { suppress: true, reason: "Collab episode: per-turn automatics suspended while shaping" }
  }
  return { suppress: false, reason: "Agent-driven stage in delegate episode: automatics run" }
}

/** The (k) trigger boundary: informed-advisory checkpoints (workflow definition present, advisory/steer mode) run the scope evaluation non-enforcing. Enforce evaluates at the gate; contract-only has no stages to check. */
export function shouldRunInformedScope(input: {
  policy: { workflow?: string } | null
  mode: string
}): boolean {
  if (input.policy?.workflow === undefined) return false
  return input.mode === "advisory" || input.mode === "steer"
}

export type WriteLoggingDecision =
  | { action: "record-write"; path: string }
  | { action: "classify-shell"; command: string; mayWrite: boolean; paths: string[] }
  | { action: "ignore" }

/**
 * Mechanical write-logging decision for a tool call: edit/write
 * records (path resolved worktree-relative, null when outside),
 * shell classifies through the real classifier, everything else is
 * ignored. Subagent attribution comes from the caller, which knows
 * the parent map; sessionId/agentId ride through untouched.
 */
export async function decideWriteLogging(input: {
  worktree: string
  tool: string
  path?: string
  command?: string
  sessionId?: string
  agentId?: string | null
}): Promise<WriteLoggingDecision> {
  if (input.tool === "edit" || input.tool === "write") {
    if (typeof input.path !== "string" || !input.path.startsWith("/")) return { action: "ignore" }
    const { resolveLogPath } = await import("./writes.ts")
    const resolved = await resolveLogPath(input.worktree, input.path)
    if (resolved === null) return { action: "ignore" }
    return { action: "record-write", path: resolved }
  }
  if (input.tool === "shell" && typeof input.command === "string") {
    const verdict = classifyShellCommand({ command: input.command })
    return { action: "classify-shell", command: input.command, mayWrite: verdict.mayWrite, paths: verdict.paths }
  }
  return { action: "ignore" }
}

/** Resolve a policy's workflow pointer through to the definition. Absent pointer is contract-only; unresolvable below enforce is absent (the (a) floor). */
export async function resolvePlaybookDefinition(input: {
  worktree: string
  policy: { workflow?: string; paths?: Record<string, string[]>; commands?: Record<string, string>; contract?: string }
  mode: "off" | "advisory" | "steer" | "enforce"
}): Promise<{ status: "found"; name: string; definition: unknown } | { status: "absent" } | { status: "contract-only" }> {
  if (input.policy.workflow === undefined) return { status: "contract-only" }
  const { resolveDefinition } = await import("./definition.ts")
  const found = await resolveDefinition({ name: input.policy.workflow, worktree: input.worktree, mode: input.mode })
  if (found.status !== "found") return { status: "absent" }
  return { status: "found", name: (found as any).name, definition: (found as any).definition }
}

/** The newest transition's outcome for the instance, or null. Gate display only — never authority. */
export async function latestGate(input: { worktree: string; instanceId: string }): Promise<{ outcome: string; requestId: string } | null> {
  const dir = statePath(input.worktree, "instances", input.instanceId, "transitions")
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return null
  }
  let best: { outcome: string; requestId: string; mtime: number } | null = null
  for (const entry of entries) {
    try {
      const file = join(dir, entry, "transition.json")
      const info = await stat(file)
      const record = JSON.parse(await readFile(file, "utf8")) as { outcome?: unknown; requestId?: unknown }
      if (typeof record.outcome !== "string" || typeof record.requestId !== "string") continue
      if (best === null || info.mtimeMs >= best.mtime) {
        best = { outcome: record.outcome, requestId: record.requestId, mtime: info.mtimeMs }
      }
    } catch {
      continue
    }
  }
  return best === null ? null : { outcome: best.outcome, requestId: best.requestId }
}

/** Tree fingerprint for staleness: git HEAD plus the sorted status, hashed. State-root changes never appear (gitignored). */export async function treeFingerprint(worktree: string): Promise<string> {
  const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: worktree })
  const status = Bun.spawnSync(["git", "status", "--porcelain"], { cwd: worktree })
  if (head.exitCode !== 0 || status.exitCode !== 0) {
    throw new Error(`Cannot fingerprint the worktree: git rev-parse/status failed`)
  }
  return sha256Hex(new TextEncoder().encode(`${head.stdout.toString().trim()}\n${status.stdout.toString()}`))
}

export interface RequestTransitionResult {
  advanced: boolean
  outcome: string
  awaitingApproval?: boolean
  requestId: string
  from: string
  to: string
  // A36 — the review rules' outcome, with the report inline so a
  // denied gate hands the builder the finding it must act on.
  review?: Array<{
    rule: string
    result: "pass" | "fail"
    verdict: string
    report?: string
    reportPath?: string
    reviewerFailure?: string
  }>
}

/**
 * The gate's request path: validate, evaluate, then advance or
 * park. Advance happens only on granted + (no approval declared or
 * a satisfying grant): enterStage, episode reset to delegate, and
 * a stage-advanced ledger record. Anything else returns without
 * advancing. Approval-only denial surfaces as awaitingApproval
 * with a pending record carrying the tree fingerprint, the log
 * position, and the definition/policy hashes the evaluation
 * depended on — a changed world rejects the later grant as stale.
 */
export interface ReviewRunner {
  (input: { rubric: string; requestId: string }): Promise<{ report: string } | { error: string } | { timeout: boolean }>
}

export async function requestTransition(input: {
  worktree: string
  instanceId: string
  definition: Record<string, any>
  policy: { paths?: Record<string, string[]>; commands?: Record<string, string[]>; contract?: string }
  to: string
  sessionID: string
  events: Array<{ path: string; seq: number }>
  requestId?: string
  enforced?: boolean
  episodes: EpisodeState
  grants: Array<{ kind: string; instanceId: string; from: string; to: string }>
  review?: ReviewRunner
}): Promise<RequestTransitionResult> {
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  if (record.status !== "active") {
    throw new Error(`Cannot request a transition on instance ${input.instanceId}: supervision ended with the instance`)
  }
  const requestId = input.requestId ?? `rt-${Date.now().toString(36)}`
  const from = (record.stage as string)
  const evaluation = await evaluateTransition({
    worktree: input.worktree,
    instanceId: input.instanceId,
    definition: input.definition,
    policy: input.policy,
    to: input.to,
    events: input.events,
    requestId,
    enforced: input.enforced ?? true,
  })
  const edge = `${from} -> ${input.to}`
  if (evaluation.outcome === "denied") {
    return { advanced: false, outcome: evaluation.outcome, requestId, from, to: input.to }
  }
  const rules = rulesForEdge(input.definition, edge)
  const base = join("instances", input.instanceId, "transitions", requestId)
  // A32 — deterministic fail below enforce (evaluation outcome
  // "pending"): park for the user's informed grant instead of
  // denying with no override path. The failing checks ride the
  // pending record, so the grant is made with the results in hand —
  // A32/A33 — a deterministic FAIL below enforce parks for the
  // user's informed grant instead of denying with no override path.
  // The gate is the failure itself, not the word "pending": below
  // enforce the evaluator also returns pending for a clean edge that
  // merely declares an approval rule (transitions.ts maps
  // `fails || declaresApproval` to pending), and such an edge must
  // still run its review rules first — §6's order is review before
  // approval, every result in hand. Reviewer effort never fires on
  // an already-failed gate; it does fire on a clean approval edge.
  const failing = evaluation.checks.filter((check) => check.result === "fail").map((check) => check.id)
  if (evaluation.outcome === "pending" && failing.length > 0) {
    await ensureStateRoot(input.worktree)
    const { readWriteEvents } = await import("./writes.ts")
    const logEvents = await readWriteEvents({ worktree: input.worktree, instanceId: input.instanceId })
    await writeJsonAtomic(input.worktree, join("instances", input.instanceId, "pending.json"), {
      edge,
      requestId,
      treeFingerprint: await treeFingerprint(input.worktree),
      logSeq: logEvents.length,
      definitionSha: hashJson(input.definition),
      policySha: hashJson(input.policy),
      evaluatedAt: new Date().toISOString(),
      results: failing,
    })
    return { advanced: false, outcome: "pending", awaitingApproval: true, requestId, from, to: input.to }
  }
  // Review rules: run through the injected runner once no
  // deterministic check failed (denied above means never reached —
  // reviewer effort never fires on an already-failed gate).
  const reviewRules = rules.filter(
    (rule) => typeof rule === "object" && rule !== null && "review" in (rule as Record<string, unknown>),
  ) as Array<{ review: string }>
  const reviewResults: Array<{ rule: string; result: string; verdict?: string; report?: string }> = []
  const reviewOut: NonNullable<RequestTransitionResult["review"]> = []
  const reviewCheckResults: Array<{ checkId: string; result: string; verdict: string }> = []
  // A36 — the reviewer is handed real evidence, written before it
  // starts: the rule results so far (first-hand rule evidence, e.g.
  // the run rule's captured output), the change set since stage
  // entry, the write-event window, and the rubrics. The path handed
  // to the reviewer used to point at nothing.
  if (reviewRules.length > 0 && input.review !== undefined) {
    await ensureStateRoot(input.worktree)
    const { changedSinceStageEntry } = await import("./transitions.ts")
    const changed = await changedSinceStageEntry({
      worktree: input.worktree,
      instanceId: input.instanceId,
    }).catch(() => [])
    await writeJsonAtomic(input.worktree, join(base, "evidence.json"), {
      requestId,
      edge,
      from,
      to: input.to,
      rubrics: reviewRules.map((rule) => rule.review),
      enforced: input.enforced ?? true,
      checks: evaluation.checks.map((check) => ({
        id: check.id,
        kind: check.kind,
        result: check.result,
        ...(check.detail === undefined ? {} : { detail: check.detail }),
        ...(check.evidence === undefined ? {} : { evidence: check.evidence }),
      })),
      changedSinceEntry: changed,
      writeEvents: input.events,
      ...(input.policy.contract === undefined ? {} : { contract: input.policy.contract }),
    })
    await writeJsonAtomic(input.worktree, join(base, "events.json"), { requestId, events: input.events })
  }

  // A36 — the transition record is written by the evaluator before
  // the review runs, so its outcome said `deferred` even when the
  // review then denied. Every post-review return path rewrites the
  // record with the final outcome and the review rules' real results.
  const ruleIndex = (rule: { review: string }): number => rules.indexOf(rule)
  const finalizeRecord = async (outcome: string): Promise<void> => {
    try {
      const current = JSON.parse(await readFile(statePath(input.worktree, base, "transition.json"), "utf8")) as {
        checks?: Array<{ id: string; result: string }>
      }
      const reviewByCheck = new Map<string, { result: string; verdict: string }>()
      for (const entry of reviewCheckResults) {
        reviewByCheck.set(entry.checkId, { result: entry.result, verdict: entry.verdict })
      }
      const checks = (current.checks ?? []).map((check) => {
        const reviewEntry = reviewByCheck.get(check.id)
        if (reviewEntry === undefined) return check
        return { ...check, result: reviewEntry.result, detail: `review: ${reviewEntry.verdict}` }
      })
      await writeJsonAtomic(input.worktree, join(base, "transition.json"), { ...current, outcome, checks })
    } catch {
      // The evaluator's record stands if it cannot be re-read; the
      // verdict is already in the ledger and the result object.
    }
  }
  if (reviewRules.length > 0) {
    if (input.review === undefined) {
      return { advanced: false, outcome: "deferred", requestId, from, to: input.to }
    }
    const { judgeReviewReport, recordReviewFailure } = await import("./review.ts")
    for (const [index, rule] of reviewRules.entries()) {
      let raw: { report: string } | { error: string } | { timeout: boolean }
      try {
        raw = await input.review({ rubric: rule.review, requestId })
      } catch (error: any) {
        raw = { error: String(error?.message ?? error) }
      }
      const judgment =
        "report" in raw
          ? judgeReviewReport({ report: raw.report })
          : recordReviewFailure("timeout" in raw ? { kind: "timeout" as const } : { kind: "error" as const, detail: (raw as { error: string }).error })
      const failed = "result" in judgment ? judgment.result === "fail" : true
      const evidence = "evidence" in judgment ? (judgment.evidence as Record<string, unknown>) : { reviewerFailure: (judgment as { reviewerFailure: string }).reviewerFailure }
      // A36 — keep the report (or the failure) beside the transition
      // and carry it in the result, so a denial is actionable.
      let reportPath: string | undefined
      if ("report" in raw) {
        const name = `review-${index + 1}.md`
        await writeFile(statePath(input.worktree, base, name), raw.report, "utf8")
        reportPath = join(base, name)
      } else {
        const name = `review-${index + 1}.json`
        await writeJsonAtomic(input.worktree, join(base, name), evidence as Record<string, unknown>)
        reportPath = join(base, name)
      }
      reviewOut.push({
        rule: rule.review,
        result: failed ? "fail" : "pass",
        verdict: typeof evidence.verdict === "string" ? evidence.verdict : "UNKNOWN",
        ...("report" in raw ? { report: raw.report } : {}),
        reportPath,
        ...(typeof evidence.reviewerFailure === "string" ? { reviewerFailure: evidence.reviewerFailure } : {}),
      })
      if (failed) {
        const detail =
          typeof evidence.reviewerFailure === "string"
            ? `review failed with reviewer failure (${evidence.reviewerFailure}): no parseable verdict`
            : `review failed: ${(evidence.verdict as string) ?? "adverse verdict"}`
        await appendLedgerEntry(input.worktree, { kind: "review-judged", instanceId: input.instanceId, requestId, rule: rule.review, result: "fail", detail })
        reviewResults.push({ rule: rule.review, result: "fail" })
        reviewCheckResults.push({ checkId: `${edge}#${ruleIndex(rule) + 1}`, result: "fail", verdict: String(evidence.verdict ?? "UNKNOWN") })
        await finalizeRecord("denied")
        return { advanced: false, outcome: "denied", requestId, from, to: input.to, review: reviewOut }
      }
      await appendLedgerEntry(input.worktree, { kind: "review-judged", instanceId: input.instanceId, requestId, rule: rule.review, result: "pass" })
      reviewResults.push({ rule: rule.review, result: "pass" })
      reviewCheckResults.push({ checkId: `${edge}#${ruleIndex(rule) + 1}`, result: "pass", verdict: typeof evidence.verdict === "string" ? evidence.verdict : "SUPPORTS_TRANSITION" })
    }
  }
  if (declaresApproval(input.definition, edge)) {
    const satisfaction = isGrantSatisfied({ rules, instanceId: input.instanceId, from, to: input.to, grants: input.grants })
    if (!satisfaction.satisfied) {
    const { readWriteEvents } = await import("./writes.ts")
    const logEvents = await readWriteEvents({ worktree: input.worktree, instanceId: input.instanceId })
    const pending: PendingRequest = {
      edge,
      requestId,
      treeFingerprint: await treeFingerprint(input.worktree),
      logSeq: logEvents.length,
      definitionSha: hashJson(input.definition),
      policySha: hashJson(input.policy),
      evaluatedAt: new Date().toISOString(),
      // A33 — the review verdicts ride the pending record, so an
      // informed approval is made with every result in hand (§6/§10).
      ...(reviewResults.length > 0 ? { reviewResults } : {}),
    }
    await ensureStateRoot(input.worktree)
    await writeJsonAtomic(input.worktree, join("instances", input.instanceId, "pending.json"), pending)
    await finalizeRecord("pending")
    return { advanced: false, outcome: "pending", awaitingApproval: true, requestId, from, to: input.to, review: reviewOut }
  }
  }
  await advanceStage({ worktree: input.worktree, instanceId: input.instanceId, to: input.to, definition: input.definition, sessionID: input.sessionID, episodes: input.episodes, requestId, from, policy: input.policy })
  await finalizeRecord("granted")
  return { advanced: true, outcome: "granted", requestId, from, to: input.to, review: reviewOut }
}

function declaresApproval(definition: Record<string, any>, edge: string): boolean {
  const rules = rulesForEdge(definition, edge)
  return rules.some((rule) => typeof rule === "object" && rule !== null && "approval" in (rule as Record<string, unknown>))
}

function rulesForEdge(definition: Record<string, any>, edge: string): unknown[] {
  const transitions = (definition.transitions ?? {}) as Record<string, unknown[]>
  return Array.isArray(transitions[edge]) ? (transitions[edge] as unknown[]) : []
}

async function advanceStage(input: {
  worktree: string
  instanceId: string
  to: string
  definition: Record<string, any>
  sessionID: string
  episodes: EpisodeState
  requestId: string
  from: string
  policy: { paths?: Record<string, string[]>; commands?: Record<string, string>; contract?: string }
}): Promise<void> {
  const { enterStage } = await import("./instances.ts")
  await enterStage({ worktree: input.worktree, instanceId: input.instanceId, stage: input.to, definition: input.definition })
  // The transition's declared lock lifecycle rides the advance: locks
  // whose `at` edge is this transition are taken now (manifest of
  // per-file hashes); locks whose `release` edge is this transition
  // are released. Wired live during the filament pass — the tdd tests
  // lock at red -> green had never been taken, so green ran unfenced.
  const locks = Array.isArray((input.definition as any).locks) ? (input.definition as any).locks : []
  const { takeLock, releaseLock, activeLocks } = await import("./locks.ts")
  for (const lock of locks) {
    if (lock?.at === `${input.from} -> ${input.to}` && Array.isArray(lock.roles)) {
      await takeLock({ worktree: input.worktree, instanceId: input.instanceId, roles: lock.roles, policy: input.policy, at: `${input.from} -> ${input.to}` })
    }
    if (lock?.release === `${input.from} -> ${input.to}`) {
      // Release the active lock whose manifest matches this
      // declaration's `at` edge (the lockId derives from at+roles,
      // so match by the manifest instead of re-deriving the slug).
      const active = await activeLocks({ worktree: input.worktree, instanceId: input.instanceId }).catch(() => [] as Array<{ lockId: string }>)
      for (const entry of active) {
        try {
          const manifest = JSON.parse(
            await readFile(statePath(input.worktree, "instances", input.instanceId, "locks", `${entry.lockId}.json`), "utf8"),
          ) as { at?: string }
          if (manifest.at === lock.at) {
            await releaseLock({ worktree: input.worktree, instanceId: input.instanceId, lockId: entry.lockId })
          }
        } catch {
          // Unreadable manifest: leave the lock in place (fail closed).
        }
      }
    }
  }
  input.episodes.setDelegate(input.sessionID)
  await appendLedgerEntry(input.worktree, { kind: "stage-advanced", instanceId: input.instanceId, from: input.from, to: input.to, requestId: input.requestId })
}

/**
 * The user-only grant path: re-checks everything the request
 * established (pending exists, edge matches, user source, tree/log/
 * definition/policy unchanged), records the grant, advances, clears
 * the pending record. No re-evaluation: the pending record IS the
 * evaluation, and staleness rejects rather than re-derives.
 */
export async function grantTransition(input: {
  worktree: string
  instanceId: string
  definition: Record<string, any>
  policy: { paths?: Record<string, string[]>; commands?: Record<string, string[]>; contract?: string }
  from: string
  to: string
  sessionID: string
  source: string
  episodes: EpisodeState
}): Promise<{ advanced: boolean; requestId: string }> {
  if (input.source !== USER_GRANT_SOURCE) {
    throw new Error(`Grant rejected: '${input.source}' is not the user-only grant path`)
  }
  let pending: PendingRequest
  try {
    const raw = await readFile(statePath(input.worktree, "instances", input.instanceId, "pending.json"), "utf8")
    pending = JSON.parse(raw) as PendingRequest
  } catch (error: any) {
    if (error?.code === "ENOENT") throw new Error(`Grant rejected: no pending transition for instance ${input.instanceId}`)
    throw error
  }
  if (pending.edge !== `${input.from} -> ${input.to}`) {
    throw new Error(`Grant rejected: pending transition is '${pending.edge}', grant names '${input.from} -> ${input.to}'`)
  }
  if ((await treeFingerprint(input.worktree)) !== pending.treeFingerprint) {
    throw new Error(`Grant rejected as stale: the worktree changed since the evaluation (request ${pending.requestId})`)
  }
  const { readWriteEvents } = await import("./writes.ts")
  const logEvents = await readWriteEvents({ worktree: input.worktree, instanceId: input.instanceId })
  if (logEvents.length !== pending.logSeq) {
    throw new Error(`Grant rejected as stale: the write log advanced since the evaluation (request ${pending.requestId})`)
  }
  if (hashJson(input.definition) !== pending.definitionSha) {
    throw new Error(`Grant rejected as stale: the definition changed since the evaluation (request ${pending.requestId})`)
  }
  if (hashJson(input.policy) !== pending.policySha) {
    throw new Error(`Grant rejected as stale: the policy changed since the evaluation (request ${pending.requestId})`)
  }
  const grant = await recordGrant({ worktree: input.worktree, instanceId: input.instanceId, from: input.from, to: input.to, source: input.source })
  void grant
  await advanceStage({ worktree: input.worktree, instanceId: input.instanceId, to: input.to, definition: input.definition, sessionID: input.sessionID, episodes: input.episodes, requestId: pending.requestId, from: input.from, policy: input.policy })
  const { rm } = await import("node:fs/promises")
  await rm(statePath(input.worktree, "instances", input.instanceId, "pending.json"))
  return { advanced: true, requestId: pending.requestId }
}

export interface PendingRequest {
  edge: string
  requestId: string
  treeFingerprint: string
  logSeq: number
  definitionSha: string
  policySha: string
  evaluatedAt: string
  // A32/A33 — what parked the gate: the failing rule ids (informed
  // parking after a deterministic fail) and/or the review verdicts
  // (clean approval edge — every result in hand before the grant).
  results?: string[]
  reviewResults?: Array<{ rule: string; result: string }>
}

function hashJson(value: unknown): string {
  return sha256Hex(new TextEncoder().encode(JSON.stringify(canonicalize(value))))
}

/** A path is writable when no active lock claims its role and its roles are writable in the current stage. Names the blocker (lock id or scope). The scope half is role-based, not diff-based: the hook fires before the write, when the file may not be dirty yet, so prevention consults writable roles where the gate's step-1 consults the changed set — same rule, different input moment. */
export async function isPathWritable(input: {
  worktree: string
  instanceId: string
  policy: { paths?: Record<string, string[]>; contract?: string; effectiveMode?: string }
  definition: Record<string, any>
  path: string
}): Promise<{ writable: boolean; reason?: string }> {
  const active = await activeLocks({ worktree: input.worktree, instanceId: input.instanceId })
  const locked = await lockedRoles(input.worktree, input.instanceId, active.map((entry) => entry.lockId))
  const denied = isLocked({ policy: input.policy, locks: locked, path: input.path })
  // Locks are integrity, not scope policy: a locked file edited is
  // wrong in every mode (A29 — the lock's whole purpose).
  if (denied.denied) return { writable: false, reason: `locked:${denied.lockId}` }
  // A29 — scope denial is an enforce-only tooth. Below enforce the
  // informed machinery reports scope violations (incident + envelope
  // + steering); the fence never blocks. Permissive first: even
  // enforce rolls out journal-only before its teeth turn on.
  if (input.policy.effectiveMode !== "enforce") return { writable: true }
  const record = await readInstance({ worktree: input.worktree, instanceId: input.instanceId })
  const scopeEntry = (input.definition.scope as Record<string, any> | undefined)?.[record.stage as string]
  if (scopeEntry === undefined) return { writable: true }
  const roles = pathRoles(input.policy, input.path)
  if (roles.length === 0) {
    if (scopeEntry.unassigned === "allow") return { writable: true }
    return { writable: false, reason: `scope: ${input.path}: unassigned (no path role)` }
  }
  const writable = roles.some((role) => (scopeEntry.write as string[] | undefined)?.includes(role) === true)
  if (!writable) return { writable: false, reason: `scope: ${input.path}: roles [${roles.join(", ")}] not writable in '${record.stage as string}'` }
  return { writable: true }
}

async function lockedRoles(worktree: string, instanceId: string, lockIds: string[]): Promise<Array<{ lockId: string; roles: string[] }>> {
  const locks: Array<{ lockId: string; roles: string[] }> = []
  for (const lockId of lockIds) {
    try {
      const manifest = JSON.parse(await readFile(statePath(worktree, "instances", instanceId, "locks", `${lockId}.json`), "utf8")) as { roles?: unknown }
      locks.push({ lockId, roles: Array.isArray(manifest.roles) ? (manifest.roles as string[]) : [] })
    } catch {
      continue
    }
  }
  return locks
}
