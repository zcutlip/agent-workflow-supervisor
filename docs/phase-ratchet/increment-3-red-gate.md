# Increment 3 — Instances, snapshots, ledger: RED gate

Two rounds, both by the same fenced workflow-reviewer session with the
four-question envelope.

## First round (2026-11-30) — CONCERNS

**Verdict: CONCERNS.** RED mechanics verified sound (both modules
absent, all tests failing at first import, git via Bun.spawnSync
appropriate for a real-worktree persistence suite, the pre-capture
contradiction fix confirmed). Blocked by five findings:

- **Blocking** — the strict-read "missing field" fixture destructured a
  nonexistent `extra` property, leaving a byte-identical valid record;
  the test could never pass a correct implementation.
- **Blocking** — the ledger-encoding assertion demanded caller fields
  lead the line; a globally sorted encoding with the four engine fields
  (`at`, caller, `kind`, `prevHash`, `seq`) can never satisfy it.
- **Blocking** — the mutex test pinned a PID-file lock absent from the
  contract: writing bytes to `.mutex` holds no flock, so a correct
  flock implementation sails through, and the stale-pid case passed
  only vacuously.
- **Major** — atomic writes (§9.4 temp+fsync+rename; plan line 122) had
  no test; an implementation writing JSON in place would pass the whole
  suite.
- **Minor** — the restart-only-by-user-command restriction was unpinned
  and its deferral undisclosed.

Two deferral rulings from the same review: start-rules/locks deferral
is the plan's own §15 sequencing (steps 4, 5, 8), not a hole; the `cp-`
checkpoint formula is already pinned by the locked contract suite and
correctly untouched.

Corrections applied pre-lock: the fixture removes a real engine field
(`cycle`); the encoding assertion pins the contract-correct globally
sorted line; the mutex became a recorded decision — Amendment A8 in the
contract's lock record ports the companion's flock as an
exclusive-create PID-file lock with the same advisory semantics, the
reason stated (Bun's node:fs exposes no flock; FFI would add
platform-specific libc paths), and the tradeoff stated
(liveness-based reclamation versus kernel-held release); a new
atomic-writes test pins the observable property (a reader loop during
twenty concurrent writes never sees a partial value; no temp files
remain; the header discloses that rename itself is not directly
observable); and the restart deferral is disclosed in the header with
its increment-10 target.

## Second round (2026-11-30, follow-up) — SUPPORTS_TRANSITION

**Verdict: SUPPORTS_TRANSITION.** All five findings resolved, verified
with line citations: the missing-field fixture now removes a real
engine field; the encoding pin matches §9.4's sorted-key encoding;
Amendment A8 is recorded with sound numbering after A7, its reason and
tradeoff on the record, and the header presents the PID-file as the
amended mechanism rather than the companion's; the atomic test pins
§9.4's "old content or the new, never partial" guarantee with the
mechanism limit disclosed; the restart deferral names exactly what is
pinned. One minor new finding in the response's own evidence file: the
import decomposition was reversed (stated `./state.ts` 9 /
`./instances.ts` 10 where the suite has 10/9 — the atomic test imports
state.ts). Corrected after the verdict with the empirical count
(10/9); the gate was unaffected.

Residual caveat on the atomic test, disclosed by the reviewer rather
than hidden: payloads are single-syscall sized, so the test cannot
distinguish true temp+fsync+rename from small in-place writes under
Bun's single-threaded I/O — a mechanism-level limit, not a gap in the
pinned obligation.

Not assessed or missing evidence (verbatim from the reviewer):

- Suite sha256 `f7b309ae…` is supplied but was not recomputed
  (read-only review; no command execution).
- The 174-test run was not re-executed here; the 155 pass / 19 fail
  and failure shapes are taken from the supplied evidence, with the
  import-count error noted and since corrected.
- Git state cannot be verified read-only; the supplied status stands.

Outcome: the suite is locked (A9 in the contract's lock record).
Implementation — `state.ts` and `instances.ts` — follows acceptance.
