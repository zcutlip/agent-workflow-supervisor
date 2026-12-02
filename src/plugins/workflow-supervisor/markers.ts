// Phase 4, Increment 6 — contracted markers. The machine-readable
// contract for state-flipping signals, learned from turnstile: an
// exact marker from a contracted emitter flips state; echoes are
// suppressed; malformed markers are treated as absent (never guessed,
// never an error). The tolerant prose parsers (verdictOf, hasFindings
// and kin in steering.ts) keep their locked behavior; this table is
// the forward rule that increment 10's wiring adopts for new state
// flips. Locked suite: informed.test.ts (A14).

export type MarkerEmitter = "reviewer" | "supervisor" | "builder"

export interface MarkerContract {
  marker: "verdict" | "repeat"
  /** The emitter whose text may flip this state. */
  emitter: MarkerEmitter
  /** Exact match run against echo-stripped text. */
  pattern: RegExp
  /** Value reported on a match. */
  value: (match: RegExpMatchArray) => string
}

const VERDICT_VALUES = ["SUPPORTS_TRANSITION", "CONCERNS", "INSUFFICIENT_EVIDENCE", "NOT_REQUESTED"] as const

const CONTRACT: MarkerContract[] = [
  {
    marker: "verdict",
    emitter: "reviewer",
    pattern: /^Verdict: (SUPPORTS_TRANSITION|CONCERNS|INSUFFICIENT_EVIDENCE|NOT_REQUESTED)$/m,
    value: (match) => match[1] as string,
  },
  {
    marker: "repeat",
    emitter: "reviewer",
    // The exact phrase the reviewer instructions contract the
    // reviewer to emit (steering.ts). Substring match: the phrase
    // appears inline in a findings line.
    pattern: /previously steered, still unresolved/,
    value: () => "repeat",
  },
]

/**
 * Echo suppression: fenced code blocks and quote-prefixed lines are
 * someone else's words (quoted evidence, builder text) and never flip
 * state. Stripped before any contracted matching runs.
 */
export function stripEchoes(text: string): string {
  const lines = text.split("\n")
  const kept: string[] = []
  let fenced = false
  for (const line of lines) {
    if (/^[ \t]{0,3}```/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    if (/^[ \t]*>/.test(line)) continue
    kept.push(line)
  }
  return kept.join("\n")
}

export function parseMarker(input: {
  emitter: string
  marker: string
  text: string
}): string | null {
  const entry = CONTRACT.find((rule) => rule.marker === input.marker)
  if (entry === undefined) return null
  if (input.emitter !== entry.emitter) return null
  const match = stripEchoes(input.text).match(entry.pattern)
  if (match === null) return null
  const value = entry.value(match)
  if (entry.marker === "verdict" && !(VERDICT_VALUES as readonly string[]).includes(value)) return null
  return value
}
