import { Plugin } from "@opencode/plugin"
import { join, resolve } from "node:path"
import { buildAutomaticEvidence, buildExplicitEvidence, turnChangedFiles, turnTools } from "./evidence.ts"
import { IncidentLog } from "./incidents.ts"
import { FileLedger } from "./ledger.ts"
import { WorkflowObserver, checkpointInputSchema } from "./observer.ts"
import { resolveWorkflowPolicy, titleMuted } from "./policy.ts"
import { runReviewer } from "./reviewer.ts"
import { escalationEvent, SteeringCoordinator, wakeMessage } from "./steering.ts"
import {
  automaticReviewAllowed,
  classifyTurn,
  deliveryPlan,
  EpisodeState,
  HeldWakes,
  MuteState,
  routeReport,
} from "./routing.ts"
import { deferRecord, WorkSettle } from "./settle.ts"
import { isPrivateAuthorityServer } from "./server-mode.ts"
import { appendLedgerEntry, ensureStateRoot } from "./state.ts"
import { persistDefer, clearDefer, listDefers } from "./defer-store.ts"
import {
  decideWriteLogging,
  resolvePlaybookDefinition,
  resolveTurnInstance,
  usesContractRouting,
  stageSuppressesAutomatics,
  stageDriven,
  shouldRunInformedScope,
  isPathWritable,
  latestGate,
} from "./wiring.ts"
import { recordShell, recordWrite, readWriteEvents } from "./writes.ts"
import { listGrants, USER_GRANT_SOURCE } from "./grants.ts"
import { requestTransition, grantTransition } from "./wiring.ts"
import { judgeReviewReport } from "./review.ts"
import {
  buildSupervisionState,
  latestSessionReview,
  listCheckpoints,
  readReportText,
  SteeringLog,
  supervisionBadgeFromPolicy,
} from "./supervision.ts"
import { WorkflowSupervisorRpc } from "./rpc.ts"
import { runDoctor } from "./doctor.ts"

const observedEventTypes = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.step.started",
  "session.step.ended",
  "session.step.failed",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  // A16 — a helper's user-held permission prompt is a named wait, not
  // reviewer work: the badge says what is blocked and settlement pauses.
  "permission.v2.asked",
  "permission.v2.replied",
] as any[]

function dataOf(result: any): any[] {
  if (Array.isArray(result)) return result
  if (Array.isArray(result?.data)) return result.data
  return []
}

function latestUserRequest(messages: any[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.type !== "user") continue
    if (typeof message.text === "string" && message.text.trim() !== "") return message.text
    for (const part of message.content ?? []) {
      if (part?.type === "text" && typeof part.text === "string" && part.text.trim() !== "") return part.text
    }
  }
  return "User request unavailable"
}

function latestAssistantText(messages: any[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.type !== "assistant") continue
    if (typeof message.text === "string" && message.text.trim() !== "") return message.text
    for (const part of message.content ?? []) {
      if (part?.type === "text" && typeof part.text === "string" && part.text.trim() !== "") return part.text
    }
  }
  return undefined
}

export default Plugin.define({
  id: "local.workflow-supervisor",
  async setup(ctx) {
    const rpc = await ctx.rpc.register(WorkflowSupervisorRpc, {
      supervisionBadge: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        if (sessionID === "") return supervisionBadgeFromPolicy({ sessionID, policy: null })
        let directory = ctx.location.directory
        try {
          const session = await ctx.session.get({ sessionID })
          directory = session.location?.directory ?? directory
        } catch {
          // Keep the location default; the failure below carries the message.
        }
        const streamDegraded = degradedByDirectory.get(directory) ?? null
        try {
          const policy = await resolveForSession(sessionID)
          const badge = await badgeForSession(sessionID, policy)
          if (streamDegraded !== null && badge?.degraded == null) {
            return { ...badge, degraded: streamDegraded }
          }
          return badge
        } catch (error: any) {
          const degraded = {
            code: String(error?.code ?? "configuration_error"),
            message: String(error?.message ?? error),
          }
          emitConfigurationError(directory, degraded)
          return supervisionBadgeFromPolicy({
            sessionID,
            policy: null,
            episodeMode: episodes.mode(sessionID),
            muted: mutes.isMuted(sessionID),
            degraded,
          })
        }
      },
      supervisionState: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        if (sessionID === "") return { active: false }
        try {
          const resolved = await resolveForSession(sessionID)
          if (!resolved) return { active: false }
          const directory = resolved.worktree
          const [deliveries, checkpoints] = await Promise.all([
            new SteeringLog(directory).list(sessionID),
            listCheckpoints(directory, 10),
          ])
          let latestReport: { path: string; text: string; truncated: boolean } | null = null
          for (let index = checkpoints.length - 1; index >= 0; index -= 1) {
            const summary = checkpoints[index]
            if (summary.status !== "completed") continue
            const path = join(directory, ".opencode", "workflow-state", "checkpoints", summary.id, "report.md")
            const report = await readReportText(path)
            if (report) {
              latestReport = { path, ...report }
              break
            }
          }
          return buildSupervisionState({
            sessionID,
            policy: resolved,
            view: steering.view(sessionID),
            episodeMode: episodes.mode(sessionID),
            reviewing: reviewing.has(sessionID),
            findingsWaiting: waitingFindings.has(sessionID),
            blockedOn: settle.deferState(sessionID).blockedOn,
            muted: mutedFor(sessionID, resolved),
            reassertion: steering.context(sessionID),
            steering: deliveries,
            checkpoints,
            latestReport,
          })
        } catch {
          return { active: false }
        }
      },
      supervisionEpisode: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        const mode = input?.mode === "collab" ? "collab" : "delegate"
        if (sessionID !== "") {
          if (mode === "collab") {
            episodes.setCollab(sessionID)
            // A8 — collab disarms any armed ride; attempts and fingerprints
            // survive so the delivered-message ledger and dedup stay intact.
            steering.disarm(sessionID)
          } else {
            episodes.setDelegate(sessionID)
          }
        }
        let badge: any
        try {
          const policy = sessionID === "" ? null : await resolveForSession(sessionID)
          badge = await badgeForSession(sessionID, policy)
        } catch {
          badge = supervisionBadgeFromPolicy({ sessionID, policy: null, episodeMode: episodes.mode(sessionID) })
        }
        await rpc.events.emit("stateUpdated", badge).catch(() => {})
        return { sessionID, mode: episodes.mode(sessionID) }
      },
      supervisionMute: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        const muted = input?.muted === true
        if (sessionID !== "") {
          // A16 — user-held mute lever; in-memory, dies with the server.
          if (muted) mutes.mute(sessionID)
          else mutes.unmute(sessionID)
        }
        let badge: any
        try {
          const policy = sessionID === "" ? null : await resolveForSession(sessionID)
          badge = await badgeForSession(sessionID, policy)
        } catch {
          badge = supervisionBadgeFromPolicy({ sessionID, policy: null, episodeMode: episodes.mode(sessionID), muted })
        }
        await rpc.events.emit("stateUpdated", badge).catch(() => {})
        return { sessionID, muted: badge?.muted === true }
      },
      supervisionCheckpoint: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        if (sessionID === "") return { sessionID, accepted: false }
        // /ws-review <question> — the trailing text typed at the TUI
        // command rides through as the review's assignment; blank means
        // the plain explicit checkpoint of today.
        const question =
          typeof input?.question === "string" && input.question.trim() !== "" ? input.question.trim() : undefined
        let directory = ctx.location.directory
        try {
          const session = await ctx.session.get({ sessionID })
          directory = session.location?.directory ?? directory
        } catch {
          return { sessionID, accepted: false }
        }
        // Fire-and-forget: the badge shows the reviewing state; the verdict
        // lands on disk and in stateUpdated when the reviewer finishes.
        // Explicit checkpoints remain report-only — findings never steer.
        reviewing.add(sessionID)
        supervisedSessions.add(sessionID)
        void observerFor(directory)
          .explicitCheckpoint(sessionID, question === undefined ? {} : { question })
          .catch(() => {})
          .finally(() => {
            reviewing.delete(sessionID)
            emitBadge(sessionID)
          })
        return { sessionID, accepted: true }
      },
      workflowTransition: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        // 2026-12-11 — authority requires a private (TUI-spawned) server:
        // the shared service publishes its API password to a
        // same-user-readable file, so a gate there is grantable by any
        // same-user process (server-mode.ts).
        if (!isPrivateAuthorityServer(process.argv)) {
          return { sessionID, advanced: false, requestId: null, reason: "authority requires a private server (run the TUI with --standalone); the shared service cannot grant" }
        }
        if (sessionID === "") return { sessionID, advanced: false, requestId: null, reason: "no session" }
        let directory = ctx.location.directory
        try {
          const session = await ctx.session.get({ sessionID })
          directory = session.location?.directory ?? directory
        } catch {
          return { sessionID, advanced: false, requestId: null, reason: "session not found" }
        }
        const policy = await resolveForSession(sessionID)
        const playbook = await resolvePlaybook(directory, policy)
        if (playbook === null) return { sessionID, advanced: false, requestId: null, reason: "no playbook" }
        const current = await resolveTurnInstance({ worktree: directory })
        if (current === null) return { sessionID, advanced: false, requestId: null, reason: "no active instance" }
        const { readInstance } = await import("./instances.ts")
        const record = await readInstance({ worktree: directory, instanceId: current.instanceId })
        const from = record.stage as string
        let to = typeof input?.to === "string" && input.to !== "" ? input.to : undefined
        if (to === undefined) {
          const { readFile } = await import("node:fs/promises")
          const { statePath } = await import("./state.ts")
          try {
            const pending = JSON.parse(await readFile(statePath(directory, "instances", current.instanceId, "pending.json"), "utf8"))
            to = (pending.edge as string).split(" -> ")[1]
          } catch {
            return { sessionID, advanced: false, requestId: null, reason: "no pending transition" }
          }
        }
        try {
          const result = await grantTransition({
            worktree: directory,
            instanceId: current.instanceId,
            definition: playbook.definition,
            // Raw policy shape (see the transition tool's correction #3):
            // grant-staleness hashes the policy identity — hashing the
            // resolved object (session fields included) would never match.
            policy: policy.policy,
            from,
            to,
            sessionID,
            source: USER_GRANT_SOURCE,
            episodes,
          })
          emitBadge(sessionID)
          return { sessionID, advanced: result.advanced, requestId: result.requestId, reason: null }
        } catch (error: any) {
          return { sessionID, advanced: false, requestId: null, reason: String(error?.message ?? error) }
        }
      },
      workflowStart: async (input: any) => {
        const sessionID = typeof input?.sessionID === "string" ? input.sessionID : ""
        // 2026-12-11 — same authority guard as workflowTransition: an
        // instance may start only in a private TUI-spawned server.
        if (!isPrivateAuthorityServer(process.argv)) {
          return { sessionID, started: false, instanceId: null, reason: "authority requires a private server: run the TUI with --standalone" }
        }
        let directory = ctx.location.directory
        try {
          const session = await ctx.session.get({ sessionID })
          directory = session.location?.directory ?? directory
        } catch {
          // Keep the location default; the refusal reason carries the rest.
        }
        if (sessionID === "") {
          return { sessionID, started: false, instanceId: null, reason: "no session" }
        }
        let policy: any
        try {
          policy = await resolveForSession(sessionID)
        } catch (error: any) {
          return { sessionID, started: false, instanceId: null, reason: String(error?.message ?? error) }
        }
        let playbook: any
        try {
          playbook = await resolvePlaybook(directory, policy)
        } catch (error: any) {
          return { sessionID, started: false, instanceId: null, reason: String(error?.message ?? error) }
        }
        if (playbook === null) return { sessionID, started: false, instanceId: null, reason: "no playbook configured" }
        // A31 — the user start lever: pins the definition and policy,
        // records the adoption baseline, enters initial, begins
        // cycle 1. Refused while active (startInstance enforces);
        // ended instances stay on disk, restart happens only here.
        // Correction round (gate finding 1): the policy hash encodes
        // the canonical JSON to bytes — sha256Hex takes Uint8Array,
        // not an object. Correction round (gate finding 2): the
        // contract path passes through worktree-relative
        // (policy.policy.contract is the raw config value;
        // startInstance joins it under the worktree, and an absolute
        // path would hash-miss silently).
        try {
          const { startInstance } = await import("./instances.ts")
          const { sha256Hex, canonicalize } = await import("./state.ts")
          const policyHash = sha256Hex(new TextEncoder().encode(JSON.stringify(canonicalize(policy.policy ?? {}))))
          const contractRelative = typeof policy.policy?.contract === "string" ? policy.policy.contract : null
          const { instanceId } = await startInstance({
            worktree: directory,
            resolved: playbook,
            policySha256: policyHash,
            contractPath: contractRelative,
          })
          emitBadge(sessionID)
          return { sessionID, started: true, instanceId, reason: null }
        } catch (error: any) {
          return { sessionID, started: false, instanceId: null, reason: String(error?.message ?? error) }
        }
      },
    })
    const observers = new Map<string, WorkflowObserver>()
    const steering = new SteeringCoordinator({ limit: 3 })
    const episodes = new EpisodeState()
    // A9 — deferred automatic checkpoints, keyed by the observed session.
    const settle = new WorkSettle()
    const pendingRuns = new Map<string, {
      directory: string
      timer: ReturnType<typeof setTimeout>
      paused: boolean
    }>()
    const deferTimeoutMs = 10 * 60 * 1000
    // A11-batch — live supervision state. activeSessions: currently
    // executing (delivery-at-completion picks live vs queued). supervisedSessions:
    // seen in an enabled project (standing context contract). waitingFindings:
    // findings queued into an idle session, cleared at prompt admission.
    // reviewing: a checkpoint, including the reviewer run, is in flight.
    const activeSessions = new Set<string>()
    const supervisedSessions = new Set<string>()
    const waitingFindings = new Set<string>()
    const reviewing = new Set<string>()
    // A16 — user-held mute lever, wakes held while a folder is busy, and
    // the folder each active session belongs to. All in-memory: they die
    // with the server, like the episode override.
    const mutes = new MuteState()
    const heldWakes = new HeldWakes()
    const heldWakeTexts = new Map<string, { text: string; directory: string; checkpointID: string }>()
    const sessionDirs = new Map<string, string>()

    const readInstanceStage = async (worktree: string, instanceId: string): Promise<string | undefined> => {
      const { readInstance } = await import("./instances.ts")
      const record = await readInstance({ worktree, instanceId })
      return typeof record.stage === "string" ? record.stage : undefined
    }

    // Increment 10 — resolved playbook per worktree, cached for the
    // plugin's life: definitions and policies pin per instance, so
    // the resolution a live gate ran is the one the badge and hook
    // see. Cleared on plugin teardown.
    // A31-debug correction: callers pass the RESOLVED policy (raw
    // config nested at .policy); the wrapper read .playbook off the
    // top level, saw undefined, and returned null — killing the whole
    // playbook layer live while the probe (given the raw shape) worked.
    const playbookByWorktree = new Map<string, any>()
    const resolvePlaybook = async (directory: string, policy: any): Promise<any | null> => {
      if (policy == null) return null
      const raw = policy.policy ?? policy
      // 2026-12-07 schema fix — the definition pointer is `workflow`.
      // `playbook` is gone entirely (no alias, no deprecation): a config
      // that still uses it fails the policy parse as an unknown field.
      if (typeof raw.workflow !== "string") return null
      if (playbookByWorktree.has(directory)) return playbookByWorktree.get(directory)
      // A31-debug correction #2: return the FULL resolveDefinition result,
      // not the slim {name, definition} — startInstance's recordPins needs
      // tier/path/sha256, and the slim shape wrote a record whose workflow
      // pin carried only {name}, which readInstance's strict validator
      // rejects. Every other consumer reads .definition or .status and is
      // unaffected by the richer object.
      const { resolveDefinition } = await import("./definition.ts")
      const mode = policy.effectiveMode ?? raw.mode
      const found = await resolveDefinition({ name: raw.workflow, worktree: directory, mode })
      if ((found as any).status !== "found") return null
      playbookByWorktree.set(directory, found)
      return found
    }

    // Authority repair — explicit degraded state and the visible
    // contract-only fallback. Badge reads resolve policy and definition
    // (below enforce an absent/unresolvable name runs contract-only
    // review with a warning + ledger record; hard failures surface
    // degraded). Both emissions are deduplicated per fingerprint.
    const degradedByDirectory = new Map<string, { code: string; message: string }>()
    const configEmitted = new Set<string>()
    const emitConfigurationError = (directory: string, degraded: { code: string; message: string }): void => {
      const fingerprint = `badge:${directory}:${degraded.code}:${degraded.message}`
      if (configEmitted.has(fingerprint)) return
      configEmitted.add(fingerprint)
      void rpc.events.emit("configurationError", { ...degraded, fingerprint }).catch(() => {})
    }
    const fallbackRecorded = new Set<string>()
    const recordContractOnlyFallback = async (
      directory: string,
      mode: string,
      workflow: string | null,
    ): Promise<void> => {
      const key = `${directory}\0${mode}\0${workflow ?? ""}`
      if (fallbackRecorded.has(key)) return
      fallbackRecorded.add(key)
      const label =
        workflow === null
          ? "no workflow definition configured"
          : `workflow definition '${workflow}' did not resolve`
      emitConfigurationError(directory, {
        code: "workflow_fallback",
        message: `Workflow supervisor: ${label}; running contract-only review in ${mode} mode (default applied)`,
      })
      try {
        await ensureStateRoot(directory)
        await appendLedgerEntry(directory, { kind: "workflow-fallback", mode, workflow, default: "contract-only" })
      } catch {
        // Best-effort record: a failed fallback ledger write must not break
        // the badge; the user-facing warning still surfaced.
      }
    }

    const mutedFor = (sessionID: string, policy: any): boolean =>
      mutes.isMuted(sessionID) || titleMuted(policy?.policy?.muteTitles, policy?.session?.title)

    const siblingActiveIn = (directory: string, exclude: string): boolean => {
      for (const id of activeSessions) {
        if (id === exclude) continue
        const dir = sessionDirs.get(id)
        if (dir === undefined) return true
        if (resolve(dir) === resolve(directory)) return true
      }
      return false
    }

    const badgeForSession = async (sessionID: string, policy: any): Promise<any> => {
      const review = policy?.active && typeof policy.worktree === "string"
        ? await latestSessionReview(policy.worktree, sessionID)
        : null
      const directory = policy?.session?.location
      let stage: string | undefined
      let stageEntrySnapshot: string | undefined
      let gate: { outcome: string; requestId: string } | null = null
      let degraded: { code: string; message: string } | undefined
      if (typeof directory === "string") {
        try {
          const current = await resolveTurnInstance({ worktree: directory })
          if (current !== null) {
            const { readInstance } = await import("./instances.ts")
            const record = await readInstance({ worktree: directory, instanceId: current.instanceId })
            stage = record.stage as string
            stageEntrySnapshot = record.stageEntrySnapshot as string
            // Increment 11 — the last gate judgment rides the badge: a
            // just-advanced stage next to a stale per-turn concern read
            // as a contradiction live; the gate field carries the
            // decision-relevant fact.
            gate = await latestGate({ worktree: directory, instanceId: current.instanceId }).catch(() => null)
          }
        } catch {
          // No active instance or no playbook: nothing to surface.
        }
        // Authority repair — workflow resolution state for the badge.
        // Below enforce an absent/unresolvable name is the visible
        // contract-only fallback; a broken definition or an enforce
        // miss is a hard failure and surfaces degraded.
        const raw = policy?.policy ?? policy
        const mode = policy?.effectiveMode ?? raw?.mode ?? "advisory"
        const workflowName = typeof raw?.workflow === "string" ? raw.workflow : null
        if (workflowName === null) {
          if (mode === "enforce") {
            degraded = {
              code: "workflow_missing",
              message: "No workflow definition configured in enforce mode; transitions cannot run",
            }
            emitConfigurationError(directory, degraded)
          } else {
            await recordContractOnlyFallback(directory, mode, null)
          }
        } else {
          try {
            const found = await resolvePlaybook(directory, policy)
            if (found === null) {
              if (mode === "enforce") {
                degraded = { code: "unresolvable", message: `Unresolvable workflow definition '${workflowName}'` }
                emitConfigurationError(directory, degraded)
              } else {
                await recordContractOnlyFallback(directory, mode, workflowName)
              }
            }
          } catch (error: any) {
            degraded = {
              code: String(error?.code ?? "workflow_resolution"),
              message: String(error?.message ?? error),
            }
            emitConfigurationError(directory, degraded)
          }
        }
      }
      return supervisionBadgeFromPolicy({
        sessionID,
        policy,
        view: steering.view(sessionID),
        episodeMode: episodes.mode(sessionID),
        reviewing: reviewing.has(sessionID),
        findingsWaiting: waitingFindings.has(sessionID),
        muted: mutedFor(sessionID, policy),
        blockedOn: settle.deferState(sessionID).blockedOn,
        review,
        stage,
        stageEntrySnapshot,
        gate,
        degraded,
      })
    }

    const emitBadge = (sessionID: string): void => {
      void resolveForSession(sessionID)
        .then(async (policy: any) => rpc.events.emit("stateUpdated", await badgeForSession(sessionID, policy)))
        .catch(() => {})
    }

    const resolveForSession = async (sessionID: string) => {
      const session = await ctx.session.get({ sessionID })
      const directory = session.location?.directory ?? ctx.location.directory
      const policy = await resolveWorkflowPolicy(directory)
      if (!policy) return null
      return {
        ...policy,
        session: {
          id: session.id,
          parentID: session.parentID,
          agent: session.agent,
          location: directory,
          metadata: session.metadata,
          // A16 — session title is the declaration the optional muteTitles
          // patterns match (utility sessions such as commit agents).
          title: session.title,
        },
      }
    }

    const observerFor = (directory: string): WorkflowObserver => {
      const existing = observers.get(directory)
      if (existing) return existing

      let observer: WorkflowObserver
      const ledger = new FileLedger(directory)
      observer = new WorkflowObserver({
        location: directory,
        resolvePolicy: resolveForSession,
        captureEvidence: async (sessionID, trigger, input, policy, options) => {
          const session = await ctx.session.get({ sessionID })
          const messages = await ctx.session.context({ sessionID })
          const request = latestUserRequest(messages)
          const assistantText = latestAssistantText(messages)
          const location = { directory: session.location?.directory ?? directory }
          const status = dataOf(await ctx.vcs.status({ location }))
          const workingDiff = dataOf(await ctx.vcs.diff({ location, mode: "working" }))
          const turnDiff = undefined
          // A16 — the turn's own file writes and tool calls come from the
          // captured step/tool events plus the assistant's message parts;
          // classification is mechanical, never a model call.
          const events = trigger === "execution" ? observer.bufferedEvents(sessionID) : undefined
          const turnFiles = trigger === "execution" ? turnChangedFiles(events) : undefined
          const tools = trigger === "execution" ? turnTools(events, messages) : []
          const turnClass =
            trigger === "execution" ? classifyTurn({ turnFiles, tools }) : undefined
          const common = {
            session: policy.session,
            policy,
            latestUserRequest: request,
            latestAssistantText: assistantText,
            workingDiff,
            status,
            provenance: {
              trigger,
              sessionID,
              source: trigger === "execution"
                ? "session.execution.succeeded"
                : "workflow.checkpoint",
              turnDiff: trigger === "execution"
                ? "unavailable: plugin context exposes no session.diff"
                : undefined,
              ...(options?.defer === undefined ? {} : { defer: options.defer }),
            },
          }
          if (trigger === "explicit") {
            return {
              ...buildExplicitEvidence({
                ...common,
                input,
                question: typeof input?.question === "string" ? input.question : undefined,
                turnDiff,
                events: undefined,
              }),
              turnFiles,
              turnClass,
              turnTools: tools,
            }
          }
          return {
            ...buildAutomaticEvidence({
              ...common,
              turnDiff,
              events,
              // A6 — previously delivered steering for this observed session;
              // the reviewer uses it to mark repeats instead of re-litigating.
              steeringLog: await new SteeringLog(directory).list(sessionID),
            }),
            turnFiles,
            turnClass,
            turnTools: tools,
          }
        },
        runReviewer: (input) => runReviewer({ ...input, client: ctx }),
        ledger,
        notify: async (error) => {
          await rpc.events.emit("configurationError", {
            code: String(error.code ?? "configuration_error"),
            message: String(error.message ?? "Workflow supervisor configuration error"),
            fingerprint: String(error.fingerprint ?? error.code ?? "configuration_error"),
          })
        },
        log: (error) => console.error("[workflow-supervisor]", error),
        timeoutMs: 5 * 60 * 1_000,
      })
      observers.set(directory, observer)
      return observer
    }

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "workflow",
        description: "Passive workflow checkpoints backed by an independent reviewer",
      })
      editor.add({
        name: "transition",
        description:
          "Request a stage transition against the active playbook. Runs deterministic checks and the reviewer, advances when clean, parks for a user grant otherwise. Returns the outcome.",
        input: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target stage name" },
          },
          required: ["to"],
          additionalProperties: false,
        },
        options: { codemode: false },
        execute: async (input: any, context: any) => {
          const session = await ctx.session.get({ sessionID: context.sessionID })
          const directory = session.location?.directory ?? ctx.location.directory
          const policy = await resolveForSession(context.sessionID)
          const playbook = await resolvePlaybook(directory, policy)
          if (playbook === null) return { content: "no playbook configured" }
          const current = await resolveTurnInstance({ worktree: directory })
          if (current === null) return { content: "no active instance" }
          try {
            const { readWriteEvents } = await import("./writes.ts")
            const events = (await readWriteEvents({ worktree: directory, instanceId: current.instanceId }))
              .filter((event: any) => event.kind === "write")
              .map((event: any) => ({ path: event.path as string, seq: event.seq as number }))
            const result = await requestTransition({
              worktree: directory,
              instanceId: current.instanceId,
              definition: playbook.definition,
              // A31-debug correction #3: the wiring layer's contract is the
              // RAW policy shape (the locked suites pass policyFor() raw);
              // passing the resolved object left commands/paths nested and
              // every rule read them as unbound/unassigned.
              policy: policy.policy,
              to: input.to as string,
              sessionID: context.sessionID,
              events,
              enforced: policy?.effectiveMode === "enforce",
              episodes,
              grants: await listGrants({ worktree: directory, instanceId: current.instanceId }),
              review: async ({ rubric, requestId }) => {
                try {
                  const { ensureStateRoot, statePath } = await import("./state.ts")
                  await ensureStateRoot(directory)
                  const evidencePath = statePath(directory, "instances", current.instanceId, "transitions", requestId, "evidence.json")
                  const eventsPath = statePath(directory, "instances", current.instanceId, "transitions", requestId, "events.json")
                  const outcome = await runReviewer({
                    client: ctx,
                    location: directory,
                    contractPath: policy?.contractPath ?? "",
                    evidencePath,
                    eventsPath,
                    provenance: { trigger: "transition", requestId, rubric },
                    timeoutMs: 5 * 60 * 1000,
                    question: rubric,
                  })
                  return { report: outcome.report }
                } catch (error: any) {
                  return { error: String(error?.message ?? error) }
                }
              },
            })
            emitBadge(context.sessionID)
            return { content: JSON.stringify(result) }
          } catch (error: any) {
            return { content: `transition failed: ${String(error?.message ?? error)}` }
          }
        },
      })
      editor.add({
        name: "checkpoint",
        description:
          "Request an independent review of the current working-tree changes. Returns only the checkpoint ID and state path.",
        input: checkpointInputSchema as any,
        options: { codemode: false },
        execute: async (input: any, context: any) => {
          const session = await ctx.session.get({ sessionID: context.sessionID })
          const directory = session.location?.directory ?? ctx.location.directory
          const result = await observerFor(directory).explicitCheckpoint(context.sessionID, input)
          if (result.status === "disabled") return { content: "disabled" }
          if (result.status === "error") return { content: "configuration_error" }
          if (result.status === "completed") {
            emitBadge(context.sessionID)
          }
          if (result.checkpointID) {
            return {
              content: JSON.stringify({
                checkpointID: result.checkpointID,
                statePath: result.statePath,
              }),
            }
          }
          return { content: result.status }
        },
      })
    })

    // Packaging increment 1 — workflow-doctor. Additive and
    // feature-detected: contexts without a command API (the locked
    // authority-suite fake) keep their current setup behavior.
    const commandApi = (ctx as any).command
    if (commandApi && typeof commandApi.transform === "function") {
      await commandApi.transform((editor: any) => {
        editor.add({
          name: "workflow-doctor",
          description:
            "Check workflow supervisor setup: reviewer agent, plugin registration, and state-dir readability",
          execute: async ({ sessionID }: any) => {
            let directory = ctx.location.directory
            try {
              const session = await ctx.session.get({ sessionID })
              directory = session.location?.directory ?? directory
            } catch {
              // Fall back to the server location, same as other commands.
            }
            const result = await runDoctor({
              directory,
              listAgents: () => (ctx as any).agent.list(),
              listPlugins: () => (ctx as any).plugin.list(),
            })
            await ctx.session.synthetic({
              sessionID,
              text: result.text,
              metadata: { workflowDoctor: true },
            })
            if (result.event !== undefined) {
              await rpc.events.emit("configurationError", result.event).catch(() => {})
            }
          },
        })
      })
    }

    const contextHook = await ctx.session.hook("context", (event: any) => {
      const sessionID = event?.sessionID
      if (typeof sessionID !== "string") return
      const lines: string[] = []
      if (supervisedSessions.has(sessionID)) {
        lines.push(
          "Workflow supervisor: every finished turn in this project is independently reviewed. Findings are delivered as soon as each review completes; an idle session is woken to act on them. Present stage-complete only after the reviewer returns clean, or name the findings that remain and why they stand.",
        )
      }
      const reassertion = steering.context(sessionID)
      if (reassertion !== undefined) lines.push(reassertion)
      if (lines.length === 0) return
      event.system.push({ type: "text", text: lines.join("\n") })
    })

    // A4 — one-ride demotion. Prompt admission is the signal; synthetic
    // steering messages never run this hook, so the ride is consumed only by
    // the user's genuine next prompt (documented server-plugin hook,
    // Hooks → Sessions → Prompt admission).
    const promptHook = await ctx.session.hook("prompt", (event: any) => {
      const sessionID = event?.sessionID
      if (typeof sessionID !== "string") return
      steering.promptAdmitted(sessionID)
      // A11-batch — the user's prompt consumes queued findings; the badge
      // drops the waiting marker.
      if (waitingFindings.delete(sessionID)) {
        emitBadge(sessionID)
      }
    })

    // Increment 10 — the §11 write fence, on the host's documented
    // permission surface (ctx.permission.hook("evaluate")). Runs
    // after static rules: a configured deny is final and never
    // reaches us, so the fence layers playbook decisions on top of
    // the config fence, never instead of it. An edit/write action
    // consults the active lock and the stage's writable roles and
    // denies what the gate would deny, naming the blocker. Silent
    // when no playbook or instance is active: contract-only
    // projects feel nothing.
    const permissionHook = await (ctx as any).permission.hook("evaluate", async (event: any) => {
      try {
        const action = typeof event?.action === "string" ? event.action : ""
        const sessionID = typeof event?.sessionID === "string" ? event.sessionID : ""
        const rawPath = Array.isArray(event?.resources) && typeof event.resources[0] === "string" ? event.resources[0] : undefined
        if ((action === "edit" || action === "write" || action === "shell") && rawPath !== undefined && sessionID !== "") {
          let directory = ctx.location.directory
          try {
            const session = await ctx.session.get({ sessionID })
            directory = session.location?.directory ?? directory
          } catch {
            return
          }
          const policy = await resolveForSession(sessionID).catch(() => null)
          if (policy === null) return
          const playbook = await resolvePlaybook(directory, policy).catch(() => null)
          if (playbook === null) return
          // 2026-12-11 — CLI guard: the opencode binary is the first
          // step of every API end-run (spawn your own private pair and
          // call authority there). A builder never needs it; deny with
          // a message that states the boundary. This runs before the
          // instance check on purpose: an agent could otherwise mint an
          // instance through a self-spawned server in a project that has
          // not started one yet. Lexical, so quoting and scripts remain
          // residuals (cli-guard.ts).
          if (action === "shell") {
            const { invokesOpenCodeCli } = await import("./cli-guard.ts")
            if (invokesOpenCodeCli(rawPath)) {
              event.effect = "deny"
              event.message =
                "workflow supervisor: the opencode CLI is reserved to the user; an agent may not start or call a server"
              void new IncidentLog(directory)
                .record({ kind: "cli_fence_denied", sessionID, detail: rawPath.slice(0, 300) })
                .catch(() => {})
            }
            return
          }
          const current = await resolveTurnInstance({ worktree: directory }).catch(() => null)
          if (current === null) return
          const { permissionResourcePath, resolveLogPath } = await import("./writes.ts")
          const candidate = permissionResourcePath(directory, rawPath)
          if (candidate === undefined) return
          const relative = await resolveLogPath(directory, candidate).catch(() => null)
          if (relative === null) {
            // Outside the worktree: the static fence owns this case.
            return
          }
          const verdict = await isPathWritable({
            worktree: directory,
            instanceId: current.instanceId,
            // Raw path bindings (isPathLocked/pathRoles read the raw
            // shape) plus the resolved effectiveMode for the A29 mode
            // gate — one object carrying both.
            policy: { ...(policy.policy ?? policy), effectiveMode: policy.effectiveMode },
            definition: playbook.definition,
            path: relative,
          })
          if (!verdict.writable) {
            event.effect = "deny"
            event.message = `workflow supervisor: ${verdict.reason}`
            void new IncidentLog(directory)
              .record({ kind: "write_fence_denied", sessionID, detail: `${relative}: ${verdict.reason}` })
              .catch(() => {})
          }
        }
      } catch {
        // The fence never breaks the permission flow: on doubt, the
        // static config and the gate decide, not this hook.
      }
    })

    // A9 — the post-settle checkpoint runner, shared by the immediate and
    // deferred paths. Collab is re-checked at run time so a flip between
    // defer and run is honored.
    const runExecutionCheckpoint = async (
      sessionID: string,
      directory: string,
      defer?: any,
    ): Promise<void> => {
      // A8 — collab suspends the per-turn automatic trigger; explicit
      // checkpoints are user-requested and unaffected.
      if (!automaticReviewAllowed(episodes.mode(sessionID))) return
      // A16 — a muted session (user lever or declared title) skips the
      // automatic trigger entirely; skips are logged for sweeps. Explicit
      // checkpoints bypass this path and are never muted.
      let policy: any = null
      try {
        policy = await resolveForSession(sessionID)
        if (mutedFor(sessionID, policy)) {
          void new IncidentLog(directory)
            .record({ kind: "muted_turn_skipped", sessionID })
            .catch(() => {})
          return
        }
      } catch {
        // Configuration errors surface through the observer's own path.
      }
      // Increment 10 — stage-driven automatics: a user-driven stage
      // suspends the per-turn trigger the way collab does (shaping,
      // not supervised work); the drive comes from the instance's
      // current stage, defaulting to agent when no playbook or
      // stage is declared.
      try {
        const current = await resolveTurnInstance({ worktree: directory })
        if (current !== null) {
          const playbook = await resolvePlaybook(directory, policy)
          const stage = playbook !== null
            ? await readInstanceStage(directory, current.instanceId).catch(() => undefined)
            : undefined
          const suppression = stageSuppressesAutomatics({
            definition: playbook?.definition ?? null,
            stage: stage ?? "",
            episodeMode: episodes.mode(sessionID),
          })
          if (suppression.suppress && stageDriven({ definition: playbook?.definition ?? null, stage: stage ?? "" }) === "user") {
            void new IncidentLog(directory)
              .record({ kind: "user_driven_stage_skipped", sessionID, detail: suppression.reason })
              .catch(() => {})
            return
          }
        }
      } catch {
        // Resolution failures fall through to the normal checkpoint path.
      }
      // A11-batch — the review-in-flight state is visible on the badge for
      // the whole checkpoint, including the reviewer run.
      reviewing.add(sessionID)
      supervisedSessions.add(sessionID)
      emitBadge(sessionID)
      let result: any
      try {
        result = await observerFor(directory).handleExecutionSucceeded(
          sessionID,
          defer === undefined ? undefined : { defer },
        )
      } finally {
        reviewing.delete(sessionID)
        emitBadge(sessionID)
      }
      // A16 — chore turns (no writes, git-family commands only) are not
      // work; the observer skips them before any reviewer is created. The
      // skip is logged so sweeps can see what was not reviewed.
      if (result?.status === "skipped") {
        void new IncidentLog(directory)
          .record({
            kind: "chore_turn_skipped",
            sessionID,
            detail: (result.commands ?? []).join(" | "),
          })
          .catch(() => {})
        return
      }
      if (result?.status !== "completed" || result.trigger !== "execution") {
        if (result?.status === "failed") {
          void new IncidentLog(directory)
            .record({ kind: "review_failed", sessionID, detail: result.checkpointID })
            .catch(() => {})
        }
        return
      }
      // Increment 10 (k) — informed-advisory checkpoints also run
      // the scope evaluation non-enforcing: same code the gate
      // runs, results persisted on the checkpoint for the envelope's
      // verified-rules. Below enforce only; enforce evaluates at
      // the gate, contract-only has no stages to check.
      if (
        result?.status === "completed" &&
        shouldRunInformedScope({ policy, mode: policy?.effectiveMode ?? policy?.requestedMode ?? "off" })
      ) {
        try {
          const playbook = await resolvePlaybook(directory, policy)
          if (playbook !== null) {
            const current = await resolveTurnInstance({ worktree: directory })
            if (current !== null) {
              const { evaluateStageScope } = await import("./transitions.ts")
              const stageRecord = await readInstanceStage(directory, current.instanceId)
              if (stageRecord !== undefined) {
                const verdict = await evaluateStageScope({
                  worktree: directory,
                  instanceId: current.instanceId,
                  stage: stageRecord,
                  // Raw shape (correction #3 class): pathRoles reads
                  // paths off the raw policy.
                  policy: policy.policy ?? policy,
                  definition: playbook.definition,
                })
                if (!verdict.pass) {
                  await new IncidentLog(directory)
                    .record({ kind: "informed_scope_violations", sessionID, detail: verdict.violations.join(" | ") })
                    .catch(() => {})
                }
                result.verifiedRules = [
                  ...(Array.isArray(result.verifiedRules) ? result.verifiedRules : []),
                  `scope:${stageRecord}:${verdict.pass ? "pass" : "fail"}`,
                ]
                const description = playbook.definition?.stages?.[stageRecord]?.description
                if (typeof description === "string") {
                  result.stageRubric = { stage: stageRecord, description }
                }
              }
            }
          }
        } catch {
          // Informed scope is advisory signal, never checkpoint-blocking.
        }
      }
      // A7/A8 — route before steering. A user-channel report never
      // reaches the builder inbox, consumes no attempt, and sets no
      // reassertion; the ledger and reports on disk already carry it.
      // Increment 10 — the contract-file proxy is legacy: with stage
      // declarations the file heuristic is off and every finding
      // takes the stage-driven builder channel unless collab says
      // otherwise.
      const hasStages = await resolvePlaybook(directory, policy)
        .then((playbook) => playbook !== null && !usesContractRouting({ definition: playbook.definition }))
        .catch(() => false)
      const routing = routeReport({
        episodeMode: episodes.mode(sessionID),
        workingDiff: result.workingDiff ?? [],
        contractPath: result.contractPath,
        worktree: result.worktree,
        hasStages,
      })
      if (routing.channel === "builder") {
        const decision = steering.consider({
          sessionID,
          requestedMode: result.requestedMode,
          checkpointID: result.checkpointID,
          report: result.report,
          contractPath: result.contractPath,
          reportPath: result.reportPath,
        })
        if (decision.action === "steer") {
          // A13 — a wake carries its frame: the builder knows it was woken
          // by the supervisor, fixes, states what changed, and ends the
          // turn without questions to the user or stage-complete claims.
          const active = activeSessions.has(sessionID)
          const siblingActive = siblingActiveIn(directory, sessionID)
          const plan = deliveryPlan({ active, episodeMode: episodes.mode(sessionID), siblingActive })
          const text = plan.resume ? wakeMessage(decision.text) : decision.text
          // A held wake's queue send is only a placeholder — the real
          // delivery is the held release. Acking here would make the
          // held wake un-rearmable after a reload (gate finding: the
          // ack must ride the send that actually carries the wake).
          const held = !plan.resume && siblingActive && !active
          await new SteeringLog(directory).record({
            sessionID,
            checkpointID: result.checkpointID,
            text,
            attempts: decision.attempts,
            time: Date.now(),
          })
          // A12 — deliver the moment the review completes: live into the
          // running turn when the builder is active; an idle delegate-mode
          // builder is woken to act on its findings. Collab routes to the
          // user channel upstream and never reaches here.
          await ctx.session.synthetic({
            sessionID,
            text,
            delivery: plan.delivery,
            resume: plan.resume,
            metadata: {
              workflowSupervisor: true,
              checkpointID: result.checkpointID,
            },
          })
          // Acknowledge only when this send carried the wake (or the live
          // steer). A held placeholder stays unacked until the held
          // release acks the actual resume send, so a reload while held
          // re-arms it.
          if (!held) {
            await new SteeringLog(directory)
              .acknowledge({ sessionID, checkpointID: result.checkpointID })
              .catch(() => {})
          }
          if (plan.resume) {
            void new IncidentLog(directory)
              .record({ kind: "findings_wake", sessionID, detail: result.checkpointID })
              .catch(() => {})
          } else if (held) {
            // A16 — an idle builder with an active sibling: the findings
            // queue with a badge marker, and the wake is held until the
            // folder is quiet so two sessions never edit one tree at once.
            waitingFindings.add(sessionID)
            heldWakes.hold(sessionID, directory)
            heldWakeTexts.set(sessionID, {
              text: decision.text,
              directory,
              checkpointID: result.checkpointID,
            })
            void new IncidentLog(directory)
              .record({ kind: "findings_held_wake", sessionID, detail: `${result.checkpointID} active=[${[...activeSessions].join(",")}]` })
              .catch(() => {})
          }
        } else if (decision.action === "escalate") {
          console.warn(
            "[workflow-supervisor] steering limit reached",
            { sessionID, checkpointID: result.checkpointID, attempts: decision.attempts },
          )
          // A5 — user-facing escalation; the TUI toasts it.
          await rpc.events
            .emit(
              "escalationRaised",
              escalationEvent({
                sessionID,
                checkpointID: result.checkpointID,
                attempts: decision.attempts,
              }),
            )
            .catch(() => {})
          void new IncidentLog(directory)
            .record({ kind: "steering_escalated", sessionID, detail: `${result.checkpointID} attempts=${decision.attempts}` })
            .catch(() => {})
        } else if (decision.action === "report") {
          // A14 — minor-only findings: recorded in the checkpoint ledger,
          // surfaced at the gate, never delivered. The loop ends here.
          void new IncidentLog(directory)
            .record({ kind: "minor_report_only", sessionID, detail: result.checkpointID })
            .catch(() => {})
        }
      }
      emitBadge(sessionID)
    }

    // A16 — the defer timer. A helper blocked on a user-held permission
    // decision pauses the deadline (a user-input wait is unbounded and
    // named on the badge); a genuinely stuck helper is force-run at the
    // deadline with a defer record naming the missing evidence.
    // Live defect 12 — the armed defer is mirrored to disk: a reload
    // used to drop the timer and the turn went unreviewed entirely.
    const armDeferTimer = (
      sessionID: string,
      directory: string,
      delayMs: number = deferTimeoutMs,
      originalArmedAt?: number,
      originalDeadlineAt?: number,
    ): void => {
      const existing = pendingRuns.get(sessionID)
      if (existing !== undefined) clearTimeout(existing.timer)
      const armedAt = originalArmedAt ?? Date.now()
      // A re-arm preserves the original deadline: an expired one stays
      // expired (a second reload still forces), never resets to now.
      const deadlineAt = originalDeadlineAt ?? Date.now() + delayMs
      void persistDefer({ worktree: directory, sessionID, directory, deadlineAt, armedAt }).catch(() => {})
      const timer = setTimeout(() => {
        const pending = pendingRuns.get(sessionID)
        if (pending === undefined) return
        const state = settle.deferState(sessionID)
        if (state.blockedOn.length > 0) {
          pending.paused = true
          void new IncidentLog(pending.directory)
            .record({ kind: "defer_paused_user_wait", sessionID, detail: state.blockedOn.join(" | ") })
            .catch(() => {})
          return
        }
        pendingRuns.delete(sessionID)
        settle.clear(sessionID)
        void clearDefer({ worktree: pending.directory, sessionID }).catch(() => {})
        void new IncidentLog(pending.directory)
          .record({
            kind: "defer_deadline_forced",
            sessionID,
            detail: `inFlight=${state.inFlight}`,
          })
          .catch(() => {})
        void runExecutionCheckpoint(sessionID, pending.directory, deferRecord(state, Date.now() - armedAt))
      }, delayMs)
      pendingRuns.set(sessionID, { directory, timer, paused: false })
    }

    // Live defect 12 — resume a defer that outlived a reload. Runs on
    // the first activity seen for a directory (same trigger as the
    // delivery re-arm); an expired deadline force-runs immediately,
    // a live one re-arms for its remainder. The in-memory settle
    // state is empty after a reload, so the deadline is the contract
    // either way, and the run's defer record stays honest.
    const rearmDefers = async (directory: string): Promise<void> => {
      const defers = await listDefers({ worktree: directory }).catch(() => [])
      for (const entry of defers) {
        if (entry.directory !== directory) continue
        if (pendingRuns.has(entry.sessionID)) continue
        const remaining = Math.max(0, entry.deadlineAt - Date.now())
        armDeferTimer(entry.sessionID, directory, remaining, entry.armedAt, entry.deadlineAt)
        await new IncidentLog(directory)
          .record({
            kind: "defer_rearmed",
            sessionID: entry.sessionID,
            detail: remaining === 0 ? "deadline passed; forcing" : `remainingMs=${remaining}`,
          })
          .catch(() => {})
      }
    }

    // A16 follow-up (live, 2026-12-03): a held wake released only on
    // the NEXT execution-terminal event, so a hold taken when a
    // sibling was briefly active could sit forever because nobody
    // prompted the folder again — the tree was quiet while the plugin
    // never re-checked. The check now also runs on a timer (quiet
    // folders release within a minute; the event path stays as the
    // fast path).
    const releaseHeldWakes = async (): Promise<void> => {
      for (const folder of heldWakes.folders()) {
        if (siblingActiveIn(folder, "")) continue
        for (const heldID of heldWakes.release(folder)) {
          const pending = heldWakeTexts.get(heldID)
          heldWakeTexts.delete(heldID)
          if (pending === undefined) continue
          await ctx.session
            .synthetic({
              sessionID: heldID,
              text: wakeMessage(pending.text),
              delivery: "queue",
              resume: true,
              metadata: { workflowSupervisor: true, checkpointID: pending.checkpointID },
            })
            .then(async () => {
              await new SteeringLog(pending.directory)
                .acknowledge({ sessionID: heldID, checkpointID: pending.checkpointID })
                .catch(() => {})
              return new IncidentLog(pending.directory).record({
                kind: "findings_wake",
                sessionID: heldID,
                detail: `${pending.checkpointID} held-release`,
              })
            })
            .catch(() => {})
          waitingFindings.delete(heldID)
        }
      }
    }
    const heldWakeTimer = setInterval(() => {
      void releaseHeldWakes()
    }, 60_000)

    // A16 follow-up — reload tolerance. Delivery coordination is
    // in-memory, so any plugin reload (this plugin's files, a config
    // change, a restart) drops a held or unsent wake while the
    // steering log keeps the finding. On the first event seen for a
    // worktree, re-arm the newest unacknowledged delivery per session
    // (currency window: 12h — older findings are history, and the
    // standing context reassertion still carries their text).
    const rearmedDirs = new Set<string>()
    const rearmDeliveries = async (directory: string): Promise<void> => {
      const undelivered = await new SteeringLog(directory).listUndelivered().catch(() => [])
      let armed = 0
      for (const entry of undelivered) {
        waitingFindings.add(entry.sessionID)
        heldWakes.hold(entry.sessionID, directory)
        heldWakeTexts.set(entry.sessionID, {
          text: entry.text,
          directory,
          checkpointID: entry.checkpointID,
        })
        armed += 1
        await new IncidentLog(directory)
          .record({ kind: "findings_rearmed", sessionID: entry.sessionID, detail: entry.checkpointID })
          .catch(() => {})
      }
      // Immediately attempt delivery: if the folder is quiet the wake
      // fires now; otherwise the hold releases when it quiets.
      if (armed > 0) await releaseHeldWakes()
    }

    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: observedEventTypes,
        signal: controller.signal,
      })) {
        const sessionID = (event as any).data?.sessionID
        if (typeof sessionID !== "string") continue
        const directory = (event as any).location?.directory ?? ctx.location.directory
        if (!rearmedDirs.has(directory)) {
          rearmedDirs.add(directory)
          void rearmDeliveries(directory)
          void rearmDefers(directory)
        }
        const observer = observerFor(directory)
        const type = (event as any).type as string

        // A9 — work-settle bookkeeping, independent of observer dispatch.
        // Reviewer sessions are parentless and never tracked.
        if (type === "session.execution.started") {
          activeSessions.add(sessionID)
          sessionDirs.set(sessionID, directory)
          void ctx.session
            .get({ sessionID })
            .then((session: any) => {
              if (typeof session?.parentID === "string") settle.trackChild(session.parentID, sessionID)
            })
            .catch(() => {})
        } else if (type === "permission.v2.asked") {
          // A16.1 — the host does not deliver this event to server-plugin
          // subscriptions (verified 2026-11-23, filament: a minute-long
          // prompt produced no incident and no event in checkpoint
          // evidence). The handler stays as a future-proof path: if a
          // later host delivers it, the wait is named generically and the
          // deadline pauses. Nothing below claims a command it cannot hear.
          const resources = (event as any).data?.resources
          const command =
            Array.isArray(resources) && typeof resources[0] === "string"
              ? resources[0]
              : String((event as any).data?.action ?? "permission prompt")
          const parent = settle.childBlocked(sessionID, command)
          if (parent !== undefined) {
            const pending = pendingRuns.get(parent)
            if (pending !== undefined && !pending.paused) {
              clearTimeout(pending.timer)
              pending.paused = true
            }
            void new IncidentLog(directory)
              .record({ kind: "defer_paused_user_wait", sessionID: parent, detail: command })
              .catch(() => {})
            emitBadge(parent)
          }
        } else if (type === "permission.v2.replied") {
          const parent = settle.childUnblocked(sessionID)
          if (parent !== undefined) {
            const pending = pendingRuns.get(parent)
            if (
              pending !== undefined &&
              pending.paused &&
              settle.hasInFlight(parent) &&
              settle.deferState(parent).blockedOn.length === 0
            ) {
              armDeferTimer(parent, pending.directory)
            }
            emitBadge(parent)
          }
        } else if (
          type === "session.execution.succeeded" ||
          type === "session.execution.failed" ||
          type === "session.execution.interrupted"
        ) {
          activeSessions.delete(sessionID)
          const settledParent = settle.childSettled(sessionID)
          if (settledParent !== undefined) {
            const pending = pendingRuns.get(settledParent)
            if (pending !== undefined) {
              pendingRuns.delete(settledParent)
              clearTimeout(pending.timer)
              void clearDefer({ worktree: pending.directory, sessionID: settledParent }).catch(() => {})
              void runExecutionCheckpoint(settledParent, pending.directory)
            }
          }
          // A16 — a quiet folder releases held wakes: the findings reach
          // their builder only when no other session is editing the tree.
          // (The timer above re-runs the same check every minute so a
          // hold cannot outlive the quiet it was waiting for.)
          await releaseHeldWakes()
        }

        if (type === "session.execution.succeeded") {
          void observer.recordEvent(event).then(async (owned) => {
            if (!owned) return
            // A9 — defer while the observed session has helpers in flight;
            // the deferred capture then sees their posted results in the
            // parent transcript. The deadline force-run bounds a helper
            // that never settles.
            if (settle.hasInFlight(sessionID)) {
              armDeferTimer(sessionID, directory)
              return
            }
            settle.clear(sessionID)
            void runExecutionCheckpoint(sessionID, directory)
          })
        } else {
          await observer.recordEvent(event)
        }

        // Increment 10 — mechanical write/shell capture for playbook
        // projects, on the shapes the host actually delivers (verified
        // from checkpoint events.json, 2026-12-02): changed files ride
        // session.step.ended under data.files (worktree-relative); shell
        // commands ride session.tool.called under data.input.command.
        // The earlier tool-event shape (data.tool / data.path) does not
        // exist on this host, so nothing ever recorded — the live
        // red->green gate failed "changed: 0 files" for exactly this
        // reason. Gated on the active instance: no instance, no log.
        if (type === "session.step.ended" || type === "session.tool.called") {
          const current = await resolveTurnInstance({ worktree: directory }).catch(() => null)
          if (current !== null) {
            const { readInstance } = await import("./instances.ts")
            const record = await readInstance({ worktree: directory, instanceId: current.instanceId }).catch(() => null)
            if (record !== null) {
              const payload = (event as any).data ?? {}
              if (type === "session.step.ended" && Array.isArray(payload.files)) {
                // A step that changed files is the harness's authoritative
                // write observation: record each file against the cycle.
                // The tool label is nominal — consumers read kind/seq/path.
                for (const file of payload.files) {
                  if (typeof file !== "string" || file.trim() === "") continue
                  const absolute = file.startsWith("/") ? file : resolve(directory, file)
                  void recordWrite({
                    worktree: directory,
                    instanceId: current.instanceId,
                    cycle: record.cycle as number,
                    sessionId: sessionID,
                    tool: "write",
                    path: absolute,
                  }).catch(async (error) => {
                    await new IncidentLog(directory)
                      .record({ kind: "write_capture_failed", sessionID, detail: `record ${file}: ${String(error?.message ?? error)}` })
                      .catch(() => {})
                  })
                }
              } else if (type === "session.tool.called" && typeof payload.input?.command === "string") {
                // Shell-family call: the classifier decides whether it
                // may write; flagged paths feed the chronology rule.
                const command = payload.input.command as string
                const decision = await decideWriteLogging({ worktree: directory, tool: "shell", command, sessionId: sessionID }).catch(async (error) => {
                  await new IncidentLog(directory)
                    .record({ kind: "write_capture_failed", sessionID, detail: `classify ${command.slice(0, 80)}: ${String(error?.message ?? error)}` })
                    .catch(() => {})
                  return { action: "ignore" as const }
                })
                if (decision.action === "classify-shell") {
                  void recordShell({
                    worktree: directory,
                    instanceId: current.instanceId,
                    cycle: record.cycle as number,
                    sessionId: sessionID,
                    command: decision.command,
                    mayWrite: decision.mayWrite,
                    paths: decision.paths,
                  }).catch(async (error) => {
                    await new IncidentLog(directory)
                      .record({ kind: "write_capture_failed", sessionID, detail: `shell ${decision.command.slice(0, 80)}: ${String(error?.message ?? error)}` })
                      .catch(() => {})
                  })
                }
              }
            }
          }
        }
      }
    })().catch((error) => {
      if (controller.signal.aborted) return
      const directory = ctx.location.directory
      const degraded = {
        code: "event_stream_failed",
        message: `Event stream failed: ${String((error as any)?.message ?? error)}`,
      }
      degradedByDirectory.set(directory, degraded)
      emitConfigurationError(directory, degraded)
      console.error("[workflow-supervisor] event stream failed", error)
    })

    return () => {
      void contextHook.dispose()
      void promptHook.dispose()
      void (permissionHook as any)?.dispose?.()
      clearInterval(heldWakeTimer)
      controller.abort()
      for (const pending of pendingRuns.values()) clearTimeout(pending.timer)
      pendingRuns.clear()
    }
  },
})
