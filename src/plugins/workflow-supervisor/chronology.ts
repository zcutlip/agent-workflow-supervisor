// Phase 4, Increment 9 — `written_before` over the write log.
// Pure function over explicit inputs: changed paths, window write
// events, classifier-flagged paths known to exist on disk, roles,
// and the enforced flag. Cycle-scoping is the caller's job (filter
// before calling); transitions.ts does it from the log + cycle
// markers. Locked suite: chronology.test.ts (A21). Internal-only.

export interface RoleBindings {
  paths?: Record<string, string[]>
  contract?: string
}

export interface LogWriteEvent {
  seq: number
  path: string
}

export interface WrittenBeforeVerdict {
  result: "pass" | "fail" | "unknown"
  evidence: {
    first: string
    then: string
    firstWrites: Record<string, number>
    thenWrites: Record<string, number>
    unobserved?: string[]
    reason?: string
  }
  detail?: string
}

function roleGlobs(policy: RoleBindings, role: string): string[] {
  if (role === "contract") {
    return policy.contract !== undefined ? [policy.contract] : []
  }
  return policy.paths?.[role] ?? []
}

function matchesAny(globs: string[], path: string): boolean {
  return globs.some((glob) => new Bun.Glob(glob).match(path))
}

/**
 * The companion rule, with our graded strictness: observed
 * first-before-then passes; observed contradiction fails everywhere
 * (proven wrong, not unproven); anything unprovable records
 * unknown below enforce and fails naming the files in enforce.
 * Unknown is non-denying for outcome purposes; enforce mode never
 * emits it.
 */
export function evaluateWrittenBefore(input: {
  first: string
  then: string
  policy: RoleBindings
  changedPaths: string[]
  events: LogWriteEvent[]
  shellPaths: string[]
  shellExists: string[]
  enforced: boolean
}): WrittenBeforeVerdict {
  const firstGlobs = roleGlobs(input.policy, input.first)
  const thenGlobs = roleGlobs(input.policy, input.then)
  // Role-matching flagged paths existing on disk join their role
  // sets: with an event they participate in ordering; without one
  // they are unobserved (the slice the diff backstop misses —
  // ignored files ls-files never lists). Flagged paths matching no
  // role are irrelevant to this rule. Bounded confidence stands:
  // an event proves a write happened, not that it was the first.
  const flaggedFirst = input.shellPaths.filter(
    (path) => matchesAny(firstGlobs, path) && input.shellExists.includes(path),
  )
  const flaggedThen = input.shellPaths.filter(
    (path) => matchesAny(thenGlobs, path) && input.shellExists.includes(path),
  )
  const firstFiles = [...new Set([...input.changedPaths.filter((path) => matchesAny(firstGlobs, path)), ...flaggedFirst])].sort()
  const thenFiles = [...new Set([...input.changedPaths.filter((path) => matchesAny(thenGlobs, path)), ...flaggedThen])].sort()
  const evidence: WrittenBeforeVerdict["evidence"] = {
    first: input.first,
    then: input.then,
    firstWrites: {},
    thenWrites: {},
  }
  if (thenFiles.length === 0) return { result: "pass", evidence }

  const earliest = (paths: string[]): Map<string, number> => {
    const found = new Map<string, number>()
    for (const event of input.events) {
      if (!paths.includes(event.path) || found.has(event.path)) continue
      found.set(event.path, event.seq)
    }
    return found
  }
  const firstWrites = earliest(firstFiles)
  const thenWrites = earliest(thenFiles)
  for (const [path, seq] of firstWrites) evidence.firstWrites[path] = seq
  for (const [path, seq] of thenWrites) evidence.thenWrites[path] = seq

  // Role files (diff-known or flagged) with no event are unobserved.
  const unobserved = [
    ...firstFiles.filter((path) => !firstWrites.has(path)),
    ...thenFiles.filter((path) => !thenWrites.has(path)),
  ].sort()
  if (unobserved.length > 0) {
    evidence.unobserved = unobserved
    if (!input.enforced) {
      return { result: "unknown", evidence, detail: `Chronology unprovable: ${unobserved.join(", ")} changed with no write event` }
    }
    return { result: "fail", evidence, detail: `Chronology denied in enforce: ${unobserved.join(", ")} changed with no write event` }
  }

  if (firstFiles.length === 0 || firstWrites.size === 0) {
    evidence.reason = `No ${input.first}-role writes in the window: first-before ordering unproven`
    if (!input.enforced) return { result: "unknown", evidence }
    return { result: "fail", evidence, detail: `Chronology denied in enforce: no ${input.first}-role writes in the window` }
  }

  const firstMin = Math.min(...firstWrites.values())
  const thenMin = Math.min(...thenWrites.values())
  if (firstMin < thenMin) return { result: "pass", evidence }
  return {
    result: "fail",
    evidence,
    detail: `Chronology contradicted: first ${input.then} write at seq ${thenMin} precedes first ${input.first} write at seq ${firstMin}`,
  }
}
