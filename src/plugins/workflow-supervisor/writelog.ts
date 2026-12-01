// Phase 4 — durable write-event log. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §8. Hash-chained,
// restart-surviving record of observed writes: which file, which session,
// in order, each entry numbered.

import { createHash } from "node:crypto"

export interface WriteEvent {
  seq: number
  path: string
  sessionID: string
  time: number
  hash: string
  prevHash: string | null
}

function eventHash(prevHash: string | null, seq: number, path: string, sessionID: string, time: number): string {
  return createHash("sha256").update(`${prevHash ?? "GENESIS"}\0${seq}\0${path}\0${sessionID}\0${time}`).digest("hex")
}

export function appendWrite(
  log: WriteEvent[],
  input: { path: string; sessionID: string; time: number },
): WriteEvent {
  const previous = log.length === 0 ? null : log[log.length - 1]
  const event: WriteEvent = {
    seq: log.length,
    path: input.path,
    sessionID: input.sessionID,
    time: input.time,
    hash: "",
    prevHash: previous === null ? null : previous.hash,
  }
  event.hash = eventHash(event.prevHash, event.seq, event.path, event.sessionID, event.time)
  log.push(event)
  return event
}

export function firstWriteOrder(
  log: WriteEvent[],
  firstPaths: string[],
  thenPaths: string[],
): "first-before-then" | "then-before-first" | "unknown" {
  const firstSet = new Set(firstPaths)
  const thenSet = new Set(thenPaths)
  let firstTime = Number.POSITIVE_INFINITY
  let thenTime = Number.POSITIVE_INFINITY
  for (const event of log) {
    if (firstSet.has(event.path)) firstTime = Math.min(firstTime, event.time)
    if (thenSet.has(event.path)) thenTime = Math.min(thenTime, event.time)
  }
  if (!Number.isFinite(firstTime) || !Number.isFinite(thenTime)) return "unknown"
  return firstTime <= thenTime ? "first-before-then" : "then-before-first"
}
