# Packaging and publish plan

Goal: the workflow supervisor installs from a single published package with
no companion files the consumer maintains by hand. Status: packaging
started — increment 1 (doctor) implemented and gated 2026-12-18
(`docs/phase-ratchet/workflow-supervisor-packaging.md`); installer next.
Interim is machine-local symlinks (plugin dir + reviewer agent into the
live config); see project README.

## Constraints (verified, not assumed)

- The plugin API has no agent registration. `AgentEditor` exposes
  `list/get/default/update/remove` only — no `add` — so
  `agents/workflow-reviewer.md` cannot ship inside the package and
  self-register. It travels as data with a symlink step until the
  upstream API grows one.
- Permission rules are config by platform design. The workflow-state read
  allows ship as a documented snippet, never in code.
- Everything else already ships in the package: server, TUI, RPC, panel,
  commands (`ctx.command.transform` has a verified `editor.add`).

## Plan, modeled on oh-my-openagent

Precedent (their install doc, verified 2026-11-28): installer writes
companion config outside the package, bootstrap copies bundled agent
files into the host agents dir, and a `doctor` command verifies setup
instead of letting a skipped step fail silently.

- **Doctor first.** A `workflow-doctor` server command checking
  reviewer-agent resolution, single plugin registration, and state-dir
  readability. No filesystem mutation, testable here with the existing
  fake-client test pattern. A forgotten install step should fail
  visibly, not as an empty review.
- **Installer second.** Automates the symlink step and prints the
  permissions snippet. Idempotent; safe to re-run.

## Open questions (deferred to publish time)

- Package scope name and whether to flatten `src/plugins/*/` to the
  package root (`prepack` copy vs. restructure).
- Upstream feature request for agent registration, which would collapse
  the companion file to zero.
