# Definition authoring

Use this skill when asked to create or adapt a workflow definition for
a project supervised by the workflow supervisor. It covers what you may
draft on your own, what the user must decide, and what the schema
enforces regardless of who wrote the file.

## What the agent may draft

Project-tier definition files at `.opencode/workflows/<name>.jsonc`.
Draft from the nearest built-in: extend it and override its parameters
instead of copying it. The four built-ins — `tdd`, `bug-fix`,
`scope-guard`, `contract-lock` — ship as validated fixtures in the
plugin package's `workflows/` directory; any one of them can be copied
as a starting point and will validate on its own.

The preferred shape is small:

```jsonc
{
  "extends": "tdd",
  "name": "my-tdd",
  "description": "Our TDD with a tighter fix budget."
}
```

What the definition file itself can do is a shallow top-level merge:
fields the child names replace the parent's (`name`, `description`), and
restating a section such as `transitions` replaces the parent's whole
map — so a child that wants one transition's rules different restates
that section in full. The engine also supports parameter-level
overrides by primitive type — for example, tightening every
`diff_budget` without rewriting the transitions that carry them —
applied at resolution time and recorded alongside the pin. That
mechanism is part of how the engine resolves a definition, not a field
of the definition file, and the project policy (`workflow.jsonc`)
carries only the playbook pointer plus the `paths` and `commands`
bindings today; the user-facing entry point for parameter-level
overrides arrives with the runtime wiring. Hand-author a full
definition only when no built-in fits the project's shape; start from
the catalogue entry closest to what the project needs and change as
little as possible.

## What the user must approve

The user approves the definition before it is pinned. Never present a
definition as already active, and never pin one silently: the builder
does not write the rules it will be judged by. Bring the user the draft,
say which built-in it extends and what it overrides, and let them
approve, amend, or reject. Their approval — typically the commit of the
definition file or an explicit word — is the pin.

Hand-written and third-party definitions remain fully valid. This skill
is the convenient path, not the only one: a user drafting a definition
by hand, or a tool generating one, produces exactly as legitimate a
file as this skill does. The format and its validator are the contract;
the authoring path is not.

## What the validator enforces

The schema is enforced by the engine, not by convention:

- `name` must match the file name; `format` must be supported.
- Unknown fields are rejected at every level — top level, stages,
  rules, nested rule specs, locks. A typo is an error, never a silent
  no-op.
- Transition keys must equal the declared `next` edges exactly, in both
  directions; every edge's rules are stated explicitly, even when the
  list is empty.
- Roles used in scope, rules, and locks must be declared; a `changed`
  rule may not name an optional role; required path and command roles
  must be bound in the project policy.
- Every stage is reachable from `initial`, a terminal stage is
  reachable from every stage, and `run` rules must set `expect`.
- Locks reference declared transitions (or `"start"`), and a lock's
  release follows its `at` along some path.

Validation fails closed and names the defect, so a malformed draft
cannot silently degrade into unenforced stages. When your draft is
rejected, fix the named defect; do not work around the validator.
