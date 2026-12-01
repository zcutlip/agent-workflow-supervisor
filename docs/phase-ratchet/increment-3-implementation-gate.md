# Increment 3 — Instances, snapshots, ledger: implementation gate

One round, by a fresh fenced workflow-reviewer session with the
four-question envelope.

## (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

By question, as verified:

- **Fidelity** — the implemented `acquireMutex` (state.ts:124–161) is
  the exclusive-create `{pid, at}` lock file Amendment A8 records:
  `wx` create, liveness reclamation through signal 0, bounded retries
  with injectable timeout defaulting to 10 s, fail-closed `state_error`
  at the deadline, advisory scope. The recorded tradeoff — liveness
  checks that can wait out a pid-reuse window before failing closed —
  is exactly what the code realizes; no kernel-held release is
  claimed.
- **Completeness** — every non-deferred Increment 3 bullet is genuinely
  delivered: baseline from real git HEAD (null before the first
  commit) and the contract hash; pins; initial stage and cycle 1;
  `current` tracking; refused active start with the ledger unchanged;
  the real-byte snapshot manifest with ignored and state files
  excluded via `ls-files --cached --others --exclude-standard`;
  diff-against-manifest-not-HEAD; mutex, atomic writes, claims, and
  the ledger. Terminal lifecycle: ended with endedAt, `instance-ended`
  appended, a second end refused, restart after end with the ended
  record retained. The disclosed deferrals (start rules/locks,
  the restart gate, the `cp-` formula) are outside this increment.
- **Satisfiability** — each of the 19 tests delivers its pinned
  behavior against real observable state: genuinely re-parsed and
  re-verified chain, real signal-0 liveness, real `wx` claims, real
  temp+fsync+rename, real byte hashes. No placeholder return, fake
  hash, permissive validator, or vacuous chain check. The A10
  corrections are demonstrably test-only: the suite uses
  `stat().isDirectory()` while `ensureStateRoot` only calls
  mkdir/readFile; the suite passes `-c commit.gpgsign=false` while
  the implementation only issues `rev-parse` and `ls-files`, never
  `commit`.
- **Mechanics** — all named surfaces exported at the pinned lines;
  imports confined to node builtins, `./state.ts`, and the increment-1
  `definition.ts`; the written record carries exactly the eleven
  pinned fields and `readInstance` enforces exactly that set.

Not assessed or missing evidence (verbatim from the reviewer):

- Suite sha256 `8574c7d2…` and git state cannot be verified with
  read-only tools; the lock record and provenance stand as supplied.
  The 174/174 / 809-assertion / 9-file GREEN output was read from
  `.opencode/workflow-review/increment-3-green.txt` and was not
  re-executed here.
- The atomic-write test's mechanism limit (temp+fsync+rename vs.
  small in-place writes) was disclosed at the RED gate and remains;
  rename itself is not directly observable.
- Companion §9.4's "one mutex covers all writes / claim and its ledger
  entry land together" and symlink/path-containment checks are not
  pinned by the locked suite or the enumerated acceptance list, so
  they were not elevated to findings; they remain outside this
  increment's pin set.

Outcome: Increment 3's implementation gate closes. The increment is
complete per the plan's ritual: RED suite locked (A9) as amended
(A10) → implementation → independent review of the implementation.
