# A35 — the write fence, live-proven (2026-12-11)

Gate for amendment A35 (fence resource-path normalization). Record
discipline: the phase-4 lock record carries the state; the witness
detail lives here.

## What failed first

The planned GREEN probe (an edit attempt on the locked test, as
acceptance for the lock fence) was **accepted** — no denial, no
`write_fence_denied` incident. The fence had never actually fired.

## Diagnosis

A temporary trace in the permission hook (file-based; plugin console
output does not reach the host log) captured the host's event shape:

```json
{"at":1797029915035,"action":"edit","resources":["test/core/rng.test.ts"],"sessionID":"ses_e1519c903ffeeSLGUKRviuxSQr"}
```

`resources[0]` is worktree-relative. The fence required an absolute
path (`rawPath.startsWith("/") ? rawPath : undefined`) and returned
silently otherwise — so it never consulted the lock.

## Fix

`permissionResourcePath` (writes.ts) absolutizes relative resources
against the session worktree before `resolveLogPath`'s containment
walk. Containment and symlink handling are unchanged; lock denial
still precedes the mode gate (A29).

## Witness (acceptance)

Second probe, after the fix, on the same locked test:

- Tool result, verbatim: `workflow supervisor: locked:red-green-tests`
- Incident recorded: `{"kind":"write_fence_denied","sessionID":"ses_e1519c903ffeeSLGUKRviuxSQr","detail":"test/core/rng.test.ts: locked:red-green-tests","time":1797030302961}`
- Builder's confirmation: no edit occurred, nothing to revert.
- The TEMP trace was removed after the proof; a plugin grep for the
  trace finds nothing, and the legitimate incident write remains.

## Ledger

- Suite: 398/398, 1306 assertions, 20 files (stated run; the reviewer
  cannot execute tests).
- Locked suite writes.test.ts amended under A35 — hash
  `f95d0809f244890dde130b2b637266cf31ddd26ddfc0ff708fc83795fd7a7b78`.
- Gate round 1: CONCERNS — the A35 record lacked this witness and
  still said the trace "stays until it passes". Corrected by adding
  the witness state to A35 and this file; no code change.
