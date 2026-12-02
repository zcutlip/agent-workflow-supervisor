# Increment 8 — Locks: implementation gate

Two rounds. First round CONCERNS (one major: reopening locks
unprotected from re-take/release — side doors around the sanctioned
path). Correction round CONCERNS (guard placement after the write,
double-reopen silently re-entering RED entry, stale header). Final
re-gate SUPPORTS.

## First round (2026-12-01) — CONCERNS

**Verdict: CONCERNS. One major finding.**

- **Major** — while a lock is reopening, `takeLock` silently
  replaced the manifest and cleared the mark, and `releaseLock`
  silently removed the lock; either changes the locked set without
  the granted RED evidence §11 requires. Minimum correction:
  reject both for reopening locks, leaving `completeReopen` as the
  sole closer.
- Standing rulings: file-set parity between take and check (both
  `listWorktreeFiles`); the reopening skip records rather than
  hides; reset order correct (mark cannot precede a failed reset);
  no-permanent-holiday delivered though unpinned; both build
  corrections accurate; A18's required policy consumed correctly.

Corrections applied (A19): both guards added; 2 tests added (both
failed pre-fix, passed post-fix).

## Correction round (2026-12-01) — CONCERNS

**Verdict: CONCERNS. Two majors, one minor.**

- **Major (F1)** — the takeLock guard sat after the manifest
  overwrite: a rejected re-take still silently rewrote the
  manifest. Minimum correction: move the guard above the write and
  pin manifest-unchanged.
- **Major (F2)** — re-requesting reopen on an open reopen silently
  re-ran `enterStage` (cycle advanced again, duplicate ledger
  entry). Minimum correction: reject before `enterStage`, or
  idempotent return with record.
- **Minor** — the suite header still said 22 tests with no
  implementation.

Corrections applied: guard moved above enumeration (verified order:
ensureStateRoot → guard → readRoleFiles → manifest write); the
re-take test asserts byte-identical manifest after rejection;
requestReopen rejects already-open before the manifest read;
double-reopen test asserts rejection plus cycle still 2; header
states 25 with the module implemented.

## Re-gate (2026-12-01) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION. No findings.**

All three corrections landed and pinned: the guard precedes every
lock-state write (the only pre-throw operation is the idempotent
state-root setup); the double-reopen rejects before manifest read
and second enterStage (rejection judged the honest shape — the
first request already returned the scope, and a retry would advance
the cycle again); the header states the true count. Nothing else
moved beyond the three corrections and the disclosed readRoleFiles
reuse.

Not assessed or missing evidence (verbatim from the reviewer):

- The 293/293 result, 1080 assertions, hash values, and git state
  are asserted in the envelope/supplied status; read-only tools
  cannot re-run, recompute, or diff them.
- The delta comparison is textual against the files as read in the
  prior round, not a git diff; no change outside the three
  corrections was found, but that claim rests on the supplied
  status.

Outcome: Increment 8's implementation gate closes. The increment
is complete per the plan's ritual: RED suite locked (A17, re-locked
under A18/A19) → implementation → independent review of the
implementation.
