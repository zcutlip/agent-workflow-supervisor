// Phase 4, Increment 7 — approval primitives: the user-only grant
// surface's record half and the narrow waiver. Contract §10 and the
// authority split: routine clean transitions advance on recorded
// results; the user grants only informed or explicit approvals, and
// the grant lands as a ledger record with its source. The command
// channel no builder input can reach is increment 10/11 wiring; the
// source check and ledger record are this increment. Locked suite:
// grants.test.ts (A15). Internal-only.

import { readFile } from "node:fs/promises"
import { appendLedgerEntry, ensureStateRoot, statePath } from "./state.ts"

/**
 * The only accepted grant source: the user-only command path. Every
 * other origin — builder chat (even worded as approval), subagent
 * reports, scheduled prompts, other sessions — is rejected naming
 * the source. The command that produces this source arrives with
 * increment 10/11 wiring.
 */
export const USER_GRANT_SOURCE = "user-command"

export interface GrantRecord {
  kind: "grant"
  instanceId: string
  from: string
  to: string
  source: string
}

export interface Waiver {
  source: string
}

/**
 * Record a user grant. Deliberately dumb: source check, then record.
 * The edge is not validated — a grant for a nonexistent edge simply
 * never matches at satisfaction time. Smart matching lives in
 * isGrantSatisfied.
 */
export async function recordGrant(input: {
  worktree: string
  instanceId: string
  from: string
  to: string
  source: string
}): Promise<GrantRecord> {
  if (input.source !== USER_GRANT_SOURCE) {
    throw new Error(`Grant source '${input.source}' is not the user-only grant path`)
  }
  await ensureStateRoot(input.worktree)
  // The ledger owns `at` as an engine field: the grant carries no
  // timestamp of its own, so there is exactly one clock on the record.
  const grant: GrantRecord = {
    kind: "grant",
    instanceId: input.instanceId,
    from: input.from,
    to: input.to,
    source: input.source,
  }
  await appendLedgerEntry(input.worktree, { ...grant })
  return grant
}

export interface GrantSatisfaction {
  satisfied: boolean
  reason?: string
}

export interface StoredGrant {
  kind: string
  instanceId?: string
  from?: string
  to?: string
  [key: string]: unknown
}

/** Read back grant records for one instance (ledger kind "grant"). Missing ledger reads empty. */
export async function listGrants(input: { worktree: string; instanceId: string }): Promise<StoredGrant[]> {
  let raw: string
  try {
    raw = await readFile(statePath(input.worktree, "ledger.jsonl"), "utf8")
  } catch (error: any) {
    if (error?.code === "ENOENT") return []
    throw error
  }
  const grants: StoredGrant[] = []
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof entry !== "object" || entry === null) continue
    const record = entry as StoredGrant
    if (record.kind === "grant" && record.instanceId === input.instanceId) grants.push(record)
  }
  return grants
}

/**
 * Clean auto-advance as a satisfaction outcome: with no approval rule
 * declared, satisfaction holds without any grant record. Otherwise
 * the exact (instanceId, from, to) triple must match a recorded
 * grant. Existence-checked, not consumed — consumption lifecycle is
 * increment 10's wiring decision.
 */
export function isGrantSatisfied(input: {
  rules: unknown[]
  instanceId: string
  from: string
  to: string
  grants: Array<{ kind: string; instanceId: string; from: string; to: string }>
}): GrantSatisfaction {
  const declaresApproval = input.rules.some(
    (rule) => typeof rule === "object" && rule !== null && "approval" in (rule as Record<string, unknown>),
  )
  if (!declaresApproval) {
    return { satisfied: true, reason: "no approval rule declared: clean advance needs no grant" }
  }
  const match = input.grants.find(
    (grant) => grant.instanceId === input.instanceId && grant.from === input.from && grant.to === input.to,
  )
  if (match !== undefined) return { satisfied: true }
  return { satisfied: false, reason: `approval rule declared but no grant recorded for ${input.instanceId} ${input.from} -> ${input.to}` }
}

export interface OverrideVerdict {
  permitted: boolean
  reason?: string
  override?: {
    ruleIds: string[]
    source: string
  }
}

const REVIEWER_FAILURES = ["error", "timeout", "unparseable"] as const

/**
 * The narrow waiver (n): permits only reviewer-failure denials — every
 * failing check must carry evidence.reviewerFailure of error, timeout,
 * or unparseable. One deterministic failure, one adverse review
 * verdict, or a non-user waiver source denies and names the blocker.
 * A permitted waiver lands as a ledger record with the failed rule
 * IDs. Overrides never clear locks or failed runs; everything else is
 * fixed by work, re-pin, or re-run.
 */
export async function evaluateOverride(input: {
  worktree: string
  checks: Array<{
    id: string
    kind: string
    primitive?: string
    result: string
    enforced?: boolean
    detail?: string
    evidence?: Record<string, unknown>
  }>
  waiver: Waiver
}): Promise<OverrideVerdict> {
  if (input.waiver.source !== USER_GRANT_SOURCE) {
    return { permitted: false, reason: `Waiver source '${input.waiver.source}' is not the user-only grant path` }
  }
  const failed = input.checks.filter((check) => check.result === "fail")
  const blockers = failed.filter(
    (check) =>
      !(typeof check.evidence?.reviewerFailure === "string" && (REVIEWER_FAILURES as readonly string[]).includes(check.evidence.reviewerFailure)),
  )
  if (blockers.length > 0) {
    return { permitted: false, reason: `Override denied by non-waivable check(s): ${blockers.map((check) => check.id).join(", ")}` }
  }
  const ruleIds = failed.map((check) => check.id)
  const override = { ruleIds, source: input.waiver.source }
  await ensureStateRoot(input.worktree)
  await appendLedgerEntry(input.worktree, { kind: "override", ...override })
  return { permitted: true, override }
}
