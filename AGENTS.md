# AGENTS.md — workflow-supervisor

## Code exploration
- Start with the codebase index when it is enabled: use the index retrieval tools (`codebase_search`, `codebase_peek`, `codebase_context`) before `read`/`grep`/`glob` — it is very fast and token-efficient. If unsure it exists, check `index_status`; build it with `/index` when missing.
- Fall back to `read`/`grep`/`glob` for the exact lines you will quote or edit, files the index does not cover (gitignored paths), or when the index is stale or unavailable.
- The index is a starting point, not proof: confirm anything a gate or citation depends on against the actual file.

## Documentation exploration
- For questions about the project's documented design, decisions, and process, start with rag-mcp: the `rag` MCP server's `query_documents` tool searches the indexed `docs/` corpus — the same fast, token-efficient win the code index gives for code.
- Corpus: markdown under `docs/` (synced on server start and watched every 30s; `claude-port-old` excluded). Fall back to `read`/`grep` on `docs/` when the server is not connected, a doc is newer than the last sync, or the query is about exact lines.
- Retrieval is a pointer, not proof: quote and cite from the actual file, and do not treat a hit's excerpt as the whole document.

## Verify
- `bun test src/plugins/workflow-supervisor` is the only gate — no lint/typecheck toolchain or `scripts/` dir survived the extraction. `ses_reviewer archive via sdk: NOT archived` lines in the output are known harmless noise, not failures.
- `git diff --check` before finishing any edit round.
- No `.opencode/workflow.jsonc` exists here, so the plugin is inert in this checkout — nothing fires automatically.

## Layout
- `src/plugins/workflow-supervisor/` — plugin modules with colocated `*.test.ts` suites. Locked suites are hash-pinned in the Phase 4 contract: never edit them; change them only by recorded amendment with a fresh run.
- `src/plugins/workflow-supervisor/workflows/` — the four built-in playbooks as shipped fixtures. `skills/definition-authoring/` — the definition-authoring skill.
- `docs/glossary.md` — the project's vocabulary: one meaning per term, words to avoid. Read it before writing docs.
- `docs/phase-ratchet/` — phase contracts, the build plan, per-increment gate files. The gap audit is the decisions record; the challenges log is the harness-agnostic transfer log.
- `docs/claude-port/` is a git submodule (the Companion's full document set); `docs/assets/` is a gitignored packaging input — present on disk, untracked by design.
- `.opencode/workflow-review/` is transient evidence I write for reviewers (gitignored). Verdicts live in `docs/phase-ratchet/` gate files, never there.

## Build ritual (Phase 4)
- One increment at a time, never bundled: RED suite → independent review → lock → implementation → independent review of the implementation. Order and done-criteria live in `docs/phase-ratchet/workflow-supervisor-phase-4-plan.md` (accepted, 11 increments).
- Build-process vocabulary (conversation, not product terms — not in `docs/glossary.md`):
  - **Phase** — 1–5 (1 on-demand review, 2 observation, 3 steering, 4 deterministic gates, 5 reliability).
  - **Increment** — the gated unit ("phase 4, increment 8"); the authority work is a **repair increment**.
  - **Step** — where an increment currently stands: `contract` → `RED` → `RED review` → `lock` → `implementation` → `implementation review` → `commit round` (the user's). RED, not a "stage" — stage means a workflow definition's named step (`red`, `green`, `refactor`) and is reserved for that.
  - Status answers take the form "RED for phase 4, increment 8" / "contract step of the authority repair increment".
- Gate reviews run through the registered `workflow-reviewer` agent only — never a general subagent told to act read-only (a prose fence, not a fence). Build the envelope from `.opencode/skills/self-review/`: fidelity, completeness, satisfiability, mechanics.
- "Approved and committed" from the user means approval plus go — proceed immediately when a next step is pending.

## Evidence and record discipline
- Lock record keeps state, never narrative: one line per amendment, gate round, or build (hash, counts, verdict, pointer). Narrative lives in the linked gate file.
- Evidence is computed, never recalled: counts by grep on raw output, hashes from the tool, failure reasons from the actual error blocks. A caught fabrication gets named in the record as invented.
- Gate files transcribe verdicts verbatim with limits sections intact.
- Amendments carry original wording, new wording, and reason, with a fresh run before implementation resumes.

## Environment gotchas (each paid for in gate rounds)
- Commit signing is mandatory. If `git commit` fails with the 1Password/SSH socket error, that is a hard failure: stop and report it to the user, who must restart 1Password and restore the socket — never bypass it with `-c commit.gpgsign=false` or `--no-gpg-sign`.
- `Bun.file(dir).exists()` is false for directories on this runtime — assert directories via stat/isDirectory.
- `echo` is denied in shell; keep commands single-purpose. No ad-hoc `bun -e` probes (denied) — verify through the suite instead.
- A multi-line edit whose first line starts with indentation can fail spuriously; prefer unique single-line anchors, and re-read rather than trusting an EPERM/denial (writes sometimes apply anyway).
- I don't commit; the user does. Leave everything uncommitted, with code and docs staged as separate commits per increment.
