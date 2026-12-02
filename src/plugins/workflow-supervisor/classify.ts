// Phase 4, Increment 9 — the shell-write classifier. Pure function:
// given a shell command string, decide whether it may have written
// files and extract literal redirect targets. A net with holes by
// design — positive evidence only; the diff-derived unobserved set
// is the backstop that never misses disk state. Locked suite:
// classify.test.ts (A21). Internal-only; hook wiring feeding the
// verdicts into the log is increment 10.

const WRITER_VERBS = [
  /\bsed\s+[^|;&]*-i\b/,
  /\bgit\s+apply\b/,
  /\bpatch\b/,
  /\b(?:npm|bun)\s+(?:install|add|remove|ci)\b/,
  /\bpip\s+install\b/,
  /\bcp\s+/,
  /\bmv\s+/,
]

/**
 * tee with path args writes files; bare tee (or flags only) writes
 * stdout. Returns the file args, or null when no files are written.
 */
function teeTargets(haystack: string): string[] | null {
  const match = /\btee\s+([^|;&]*)/.exec(haystack)
  if (match === null) return null
  const args = (match[1] ?? "").trim().split(/\s+/).filter((arg) => arg !== "" && !arg.startsWith("-"))
  return args.length > 0 ? args : null
}

export interface ShellClassification {
  mayWrite: boolean
  paths: string[]
}

/** Strip single/double-quoted spans (their contents are data, never syntax). */
function stripQuotes(command: string): string {
  return command.replace(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/g, "")
}

/** Strip heredoc bodies (input text, never commands). */
function stripHeredocs(command: string): string {
  return command.replace(/<<-?\s*(['"]?)(\S+)\1[\s\S]*?^\s*\2\s*$/gm, "")
}

/** Extract literal redirect targets: > file, >> file, &> file, >& file. Excludes fd-duplication (N>&M) and /dev/null. */
function redirectTargets(command: string): string[] {
  const paths: string[] = []
  const pattern = /(^|[|&;]\s*|[^>\d\w])>{1,2}\s*(['"]?)([^\s;'"()]+)\2|&>\s*(['"]?)([^\s;'"()]+)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(command)) !== null) {
    const target = match[3] ?? match[5]
    if (target === undefined) continue
    // N>&M and >&N duplicate descriptors, never files.
    if (/^\d+$/.test(target) || target === "-" || target === "&") continue
    if (target === "/dev/null") continue
    paths.push(target)
  }
  // Bare N>file (fd-number prefix): the same file write — unless the
  // target is a descriptor duplication (&N) or /dev/null.
  const fdPattern = /\b\d+>\s*(['"]?)([^\s;'"()]+)/g
  while ((match = fdPattern.exec(command)) !== null) {
    const target = match[2] as string
    if (target.startsWith("&") || /^\d+$/.test(target) || target === "/dev/null") continue
    paths.push(target)
  }
  return [...new Set(paths)]
}

/**
 * Classify one shell command. mayWrite is true only on positive
 * evidence (a literal redirect to a real target, or a known writer
 * verb); everything else is clean with no paths. $(...) content is
 * scanned one level deep; quoted spans and heredoc bodies are
 * stripped first so data never flags.
 */
export function classifyShellCommand(input: { command: string }): ShellClassification {
  // Heredocs first: stripping quotes first would destroy quoted
  // delimiters (<<'EOF'), leaving the body visible to the scanner.
  const command = stripQuotes(stripHeredocs(input.command))
  const nested: string[] = []
  const capturePattern = /\$\(([^()]*)\)/g
  let capture: RegExpExecArray | null
  while ((capture = capturePattern.exec(command)) !== null) {
    nested.push(capture[1] as string)
  }
  const haystack = [command, ...nested].join("\n")
  const paths = redirectTargets(haystack)
  if (paths.length > 0) return { mayWrite: true, paths }
  const tee = teeTargets(haystack)
  if (tee !== null) return { mayWrite: true, paths: tee }
  for (const verb of WRITER_VERBS) {
    if (verb.test(haystack)) return { mayWrite: true, paths: [] }
  }
  return { mayWrite: false, paths: [] }
}
