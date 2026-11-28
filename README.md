# workflow-supervisor

Passive workflow checkpoints backed by an independent reviewer. Extracted
from `opencode-config` with history preserved via `git filter-repo`
(`--path` keep-set, original `src/` + `docs/` layout intact).

Plugin source: `src/plugins/workflow-supervisor/` (see its `README.md` for
semantics). `package.json` there carries the publishable `exports`
(`.` / `./tui` / `./rpc`) and the `@opencode/plugin` dependency; local-path
loading works with or without it.

## Local install (this machine)

Point the config at the plugin directory:

```jsonc
{
  "plugins": [
    "/Users/zach/Sync/Projects/src/workflow-supervisor/src/plugins/workflow-supervisor"
  ]
}
```

## Cutover from opencode-config

Still required in the live config, not shipped here:

- `src/agents/workflow-reviewer.md` and
  `src/commands/{workflow-review,approved,im-back}.md` — the agent the
  plugin spawns and its manual/presence commands; copy into the consuming
  config until the plugin registers them itself.
- Workflow-state read allows (the `.opencode/opencode.jsonc` entries
  covering `.opencode/workflow-state/**`) — without these the reviewer
  fence blocks the plugin's own state reads.
- Delete the original `src/plugins/workflow-supervisor/` only after the
  new copy loads, or the plugin registers twice.

## Publish later

Scope the package name, decide whether to flatten `src/plugins/*/` to the
package root, and `npm publish` — the `exports` map already matches the
required shape.
