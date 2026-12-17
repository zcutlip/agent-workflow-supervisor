import { appendFile, mkdir, readFile, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { SteeringCoordinator, hasFindings, verdictOf } from "./steering.ts"

// Session visibility for the workflow supervisor: the server part records
// steering deliveries and assembles per-session supervision state; the TUI
// part renders it as a footer badge and an on-demand panel over the RPC
// channel. Nothing here changes review or steering behavior — read paths only,
// plus the append-only steering log.

export interface SteeringDelivery {
  sessionID: string
  checkpointID: string
  text: string
  attempts: number
  time: number
}

/** Append-only record of steering messages actually sent to builders. */
export class SteeringLog {
  private readonly file: string

  constructor(worktree: string) {
    this.file = join(worktree, ".opencode", "workflow-state", "steering.jsonl")
  }

  async record(delivery: SteeringDelivery): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true })
    await appendFile(this.file, `${JSON.stringify(delivery)}\n`)
  }

  async list(sessionID?: string): Promise<SteeringDelivery[]> {
    let raw: string
    try {
      raw = await readFile(this.file, "utf8")
    } catch {
      return []
    }
    const entries: SteeringDelivery[] = []
    for (const line of raw.split("\n")) {
      if (line.trim() === "") continue
      try {
        entries.push(JSON.parse(line))
      } catch {
        // A malformed line never hides the deliveries around it.
      }
    }
    return sessionID === undefined ? entries : entries.filter((entry) => entry.sessionID === sessionID)
  }

  // A16 follow-up — delivery acknowledgments and reload-tolerant re-arm.
  // The steering log alone cannot say whether a message was *sent* (the
  // record is written before the synthetic call, and a send can fail);
  // without that, a reload loses the in-memory delivery queue and the
  // finding never wakes anyone. Acks are a separate file so every
  // existing reader keeps its shape.
  private get ackFile(): string {
    return join(dirname(this.file), "steering-acks.jsonl")
  }

  /** Record that the delivery for this checkpoint was accepted by the host. */
  async acknowledge(input: { sessionID: string; checkpointID: string }): Promise<void> {
    await mkdir(dirname(this.ackFile), { recursive: true })
    await appendFile(this.ackFile, `${JSON.stringify({ ...input, time: Date.now() })}\n`)
  }

  /**
   * The newest steering entry per session that has no delivery ack and
   * is newer than the currency window. Older entries are treated as
   * historical: re-waking a builder about a days-old finding is noise,
   * and the standing context reassertion still carries its content.
   */
  async listUndelivered(options: { sessionID?: string; nowMs?: number; windowMs?: number } = {}): Promise<SteeringDelivery[]> {
    const nowMs = options.nowMs ?? Date.now()
    const windowMs = options.windowMs ?? 12 * 60 * 60 * 1000
    let ackRaw: string
    try {
      ackRaw = await readFile(this.ackFile, "utf8")
    } catch {
      ackRaw = ""
    }
    const acked = new Set<string>()
    for (const line of ackRaw.split("\n")) {
      if (line.trim() === "") continue
      try {
        const ack = JSON.parse(line) as { sessionID?: unknown; checkpointID?: unknown }
        if (typeof ack.sessionID === "string" && typeof ack.checkpointID === "string") {
          acked.add(`${ack.sessionID}\0${ack.checkpointID}`)
        }
      } catch {
        // Malformed ack lines are ignored; at worst an entry re-arms once.
      }
    }
    const latest = new Map<string, SteeringDelivery>()
    for (const entry of await this.list(options.sessionID)) {
      if (typeof entry.time !== "number" || nowMs - entry.time > windowMs) continue
      if (acked.has(`${entry.sessionID}\0${entry.checkpointID}`)) continue
      const previous = latest.get(entry.sessionID)
      if (previous === undefined || entry.time >= previous.time) latest.set(entry.sessionID, entry)
    }
    return [...latest.values()]
  }
}

export interface CheckpointSummary {
  id: string
  status: string
  verdict: string | null
  trigger: string | null
  requestedMode: string | null
  effectiveMode: string | null
  time: number | null
}

/**
 * The last `limit` checkpoints, oldest first. Summaries come from the ledger
 * index plus each checkpoint's own record; the verdict is read from the
 * checkpoint's report when one exists, so it is null for failed checkpoints.
 */
export async function listCheckpoints(worktree: string, limit = 10): Promise<CheckpointSummary[]> {
  const root = join(worktree, ".opencode", "workflow-state")
  let raw: string
  try {
    raw = await readFile(join(root, "index.jsonl"), "utf8")
  } catch {
    return []
  }
  const entries: { id: string; status: string }[] = []
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue
    try {
      const entry = JSON.parse(line)
      if (typeof entry?.id !== "string") continue
      entries.push({
        id: entry.id,
        status: typeof entry.status === "string" ? entry.status : "unknown",
      })
    } catch {
      // Skip malformed index lines.
    }
  }

  const summaries: CheckpointSummary[] = []
  for (const { id, status } of entries.slice(-limit)) {
    const directory = join(root, "checkpoints", id)
    let record: any = {}
    let time: number | null = null
    try {
      const path = join(directory, "checkpoint.json")
      record = JSON.parse(await readFile(path, "utf8"))
      time = (await stat(path)).mtimeMs
    } catch {
      record = {}
    }
    let verdict: string | null = null
    try {
      verdict = verdictOf(await readFile(join(directory, "report.md"), "utf8"))
    } catch {
      verdict = null
    }
    summaries.push({
      id,
      status: typeof record.status === "string" ? record.status : status,
      verdict,
      trigger: typeof record.trigger === "string" ? record.trigger : null,
      requestedMode: typeof record.requestedMode === "string" ? record.requestedMode : null,
      effectiveMode: typeof record.effectiveMode === "string" ? record.effectiveMode : null,
      time,
    })
  }
  return summaries
}

export interface SessionReview {
  checkpointID: string
  verdict: string
  hasFindings: boolean
}

/**
 * Latest completed or failed review for this observed session, read from the
 * durable ledger. Other sessions in the same folder never overwrite it.
 */
export async function latestSessionReview(
  worktree: string,
  sessionID: string,
): Promise<SessionReview | null> {
  const root = join(worktree, ".opencode", "workflow-state", "checkpoints")
  let raw: string
  try {
    raw = await readFile(join(worktree, ".opencode", "workflow-state", "index.jsonl"), "utf8")
  } catch {
    return null
  }
  const ids = raw
    .split("\n")
    .flatMap((line) => {
      if (line.trim() === "") return []
      try {
        const entry = JSON.parse(line)
        return typeof entry?.id === "string" ? [entry.id] : []
      } catch {
        return []
      }
    })
  for (let index = ids.length - 1; index >= 0; index -= 1) {
    const id = ids[index]
    const directory = join(root, id)
    let record: any
    try {
      record = JSON.parse(await readFile(join(directory, "checkpoint.json"), "utf8"))
    } catch {
      continue
    }
    if (record?.observedSessionID !== sessionID) continue
    if (record?.status === "failed") {
      return { checkpointID: id, verdict: "REVIEW_FAILED", hasFindings: false }
    }
    if (record?.status !== "completed") continue
    let report: string
    try {
      report = await readFile(join(directory, "report.md"), "utf8")
    } catch {
      return { checkpointID: id, verdict: "UNKNOWN", hasFindings: false }
    }
    return { checkpointID: id, verdict: verdictOf(report), hasFindings: hasFindings(report) }
  }
  return null
}

/** Read a report for display, capped to keep the RPC payload bounded. */
export async function readReportText(
  path: string,
  cap = 20_000,
): Promise<{ text: string; truncated: boolean } | null> {
  let text: string
  try {
    text = await readFile(path, "utf8")
  } catch {
    return null
  }
  if (text.length > cap) return { text: text.slice(0, cap), truncated: true }
  return { text, truncated: false }
}

export interface BadgeState {
  sessionID: string
  active: boolean
  mode: string
  hasUnresolved: boolean
  attempts: number
  limit: number
  episodeMode: "collab" | "delegate"
  reviewing: boolean
  findingsWaiting: boolean
  // A16 — a helper blocked on a user-held permission decision is named on
  // the badge instead of looking like reviewer work.
  blocked: boolean
  blockedOn: string[]
  muted: boolean
  review: SessionReview | null
  // Increment 10 — the playbook's live stage, null when no instance is
  // active. The TUI footer shows it so a gate knows where it stands.
  stage: string | null
  stageEntrySnapshot: string | null
  // Increment 11 — the last gate judgment (transition outcome),
  // distinct from the per-turn review verdict. Null when no
  // transition has been evaluated for the active instance. This is
  // the fix for the live-observed desync where a just-granted stage
  // sat next to a stale turn-review concern.
  gate: { outcome: string; requestId: string } | null
  // Authority repair — explicit degraded state: a hard configuration or
  // host failure that must not look like healthy supervision. Null when
  // the supervisor is operating normally (including the visible
  // contract-only fallback, which is a warning, not a degraded state).
  degraded: { code: string; message: string } | null
}

/** Badge data for one session: policy-derived mode plus coordinator view. */
export function supervisionBadgeFromPolicy(input: {
  sessionID: string
  policy: any
  view?: { attempts: number; limit: number; hasUnresolved: boolean }
  episodeMode?: "collab" | "delegate"
  reviewing?: boolean
  findingsWaiting?: boolean
  blockedOn?: string[]
  muted?: boolean
  review?: SessionReview | null
  stage?: string
  stageEntrySnapshot?: string
  gate?: { outcome: string; requestId: string } | null
  degraded?: { code: string; message: string } | null
}): BadgeState {
  const view = input.view
  const episodeMode = input.episodeMode ?? "delegate"
  const blockedOn = Array.isArray(input.blockedOn) ? input.blockedOn.filter((line) => typeof line === "string") : []
  const common = {
    sessionID: input.sessionID,
    hasUnresolved: view?.hasUnresolved ?? false,
    attempts: view?.attempts ?? 0,
    limit: view?.limit ?? 3,
    episodeMode,
    reviewing: input.reviewing ?? false,
    findingsWaiting: input.findingsWaiting ?? false,
    blocked: blockedOn.length > 0,
    blockedOn,
    muted: input.muted === true,
    review: input.review ?? null,
    stage: input.stage ?? null,
    stageEntrySnapshot: input.stageEntrySnapshot ?? null,
    gate: input.gate ?? null,
    degraded: input.degraded ?? null,
  }
  if (!input.policy?.active) return { ...common, active: false }
  return {
    ...common,
    active: true,
    mode: typeof input.policy.effectiveMode === "string" ? input.policy.effectiveMode : "advisory",
  }
}

/** Full panel state for one session. Inactive policies collapse to `{active:false}`. */
export function buildSupervisionState(input: {
  sessionID: string
  policy: any
  view?: { attempts: number; limit: number; hasUnresolved: boolean }
  episodeMode?: "collab" | "delegate"
  reviewing?: boolean
  findingsWaiting?: boolean
  blockedOn?: string[]
  muted?: boolean
  reassertion?: string
  steering: SteeringDelivery[]
  checkpoints: CheckpointSummary[]
  latestReport: { path: string; text: string; truncated: boolean } | null
}): any {
  if (!input.policy?.active) return { active: false }
  const blockedOn = Array.isArray(input.blockedOn) ? input.blockedOn.filter((line) => typeof line === "string") : []
  return {
    active: true,
    mode: typeof input.policy.effectiveMode === "string" ? input.policy.effectiveMode : "advisory",
    episodeMode: input.episodeMode ?? "delegate",
    reviewing: input.reviewing ?? false,
    findingsWaiting: input.findingsWaiting ?? false,
    blocked: blockedOn.length > 0,
    blockedOn,
    muted: input.muted === true,
    contractPath: typeof input.policy.contractPath === "string" ? input.policy.contractPath : "",
    hasUnresolved: input.view?.hasUnresolved ?? false,
    attempts: input.view?.attempts ?? 0,
    limit: input.view?.limit ?? 3,
    reassertion: input.reassertion ?? null,
    steering: input.steering,
    checkpoints: input.checkpoints,
    latestReport: input.latestReport,
  }
}
