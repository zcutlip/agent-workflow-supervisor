---
name: self-review
description: "Use whenever you are about to launch the workflow-reviewer on work you authored — a RED suite gate, an implementation gate, a docs revision, or a sweep, in any increment or phase. Builds the reviewer's assignment from the standing adversarial checklist so its report is complete and accurate, instead of composed fresh from author judgment."
---

# Self-review envelope

You are the author of the work under review, which makes you also the
author of the reviewer's assignment — and authors write confirmatory
questions. This skill replaces fresh envelope composition with a
standing contract.

The rule that produced it, proven twice: **the reviewer verifies as
deeply as the assignment anchors it.** Anchored, checkable claims get
verified field-for-field; category claims get category answers;
unasked questions go unanswered. A 30-test suite was locked on a
"fails for the right reasons" question while its tests certified
simplified shapes; a 51-test suite drew SUPPORTS_TRANSITION while two
of its tests could never go green (an async matcher around a
synchronous function; a fixture that was itself invalid). Both were
caught only by an audit that asked questions the gate never asked.

## Before composing the envelope

1. **Run the thing and capture raw output.** Counts (pass/fail, and
   the failure-reason distribution) are verified by grep on the raw
   output, never recalled. Write the captured evidence to a file under
   `.opencode/workflow-review/` using the write tool — shell redirects
   are denied. The reviewer reads files; evidence that is not a file
   does not exist.
2. **Verify every path you will name.** Read or glob each one before
   launch. A dead path makes the reviewer report thinness as breadth.
   Evidence often lives in hidden directories (`.opencode/...`) that a
   naive glob misses — name those paths explicitly and say so.
3. **Know the fence you are launching into.** The workflow-reviewer is
   read-only: no git, no runs. State in the envelope what you ran and
   captured, so its own honest-limits section can be accurate. What it
   cannot verify, it should name as unverified — that section is a
   feature.
4. **Invoke the registered, fenced agent — never a stand-in.** The
   reviewer must be the registered `workflow-reviewer` agent, whose
   read-only fence (deny everything, allow only read/glob/grep) is
   enforced by the host before any tool runs. A general-purpose
   subagent told to follow the reviewer's rules file is a prose fence
   — full permissions with instructions to behave — and a review from
   a stand-in is not an independent review, whatever it looks like.
   When in doubt, verify with `opencode debug agents`: the reviewer's
   permission list ends in deny-all with only read/glob/grep after
   it. If the reviewer agent is not registered, that is a finding to
   report — it is not a license to substitute an unfenced session.
5. **Fresh session, every time.** Never your own session, never a
   session reused for a different question.

## The four questions every envelope must ask

1. **Fidelity** — every claim the artifact makes is checked against
   the exact contract lines it cites. Give file paths with section or
   line anchors, not descriptions.
2. **Completeness** — the reverse walk: every requirement in the
   acceptance list must have a test or assertion. Hand the reviewer
   the acceptance list as a file path and ask for the item-by-item
   walk. Mapping tests to contract shows no contradiction; only
   walking contract to tests shows nothing is missing.
3. **Satisfiability** — for a RED suite: for each failing test, a
   correct implementation can actually turn exactly this test green —
   the fixture is valid under the very schema being tested (not
   secretly invalid for an unrelated reason), the matcher shape is
   correct (no async `.rejects` around a synchronous function), and
   the failure will convert from missing-surface to real assertion.
   For an implementation: each pinned behavior is verified against
   observable state — host state, files on disk, run output — never
   against a call having been made.
4. **Mechanics** — failure-reason distribution counted and stated; no
   accidental greens beyond designed regression guards (name the
   guards); no locked files touched (state the git status); no
   implementation smuggled into a RED suite; provenance disclosed.

## The envelope shape — four fields, nothing else

- **Assignment.** The decision being made, in one line, with verdict
  semantics. Name the gate: a bare checkpoint framing yields
  report-only verdicts and has produced NOT_REQUESTED misfires twice.
  SUPPORTS means the checklist questions passed — never "the work is
  good."
- **Mode.**
- **Evidence.** Exact paths: the artifact, the contract sections, the
  acceptance list, the raw run output. Note hidden-directory paths
  explicitly.
- **Provenance.** Who produced what, what no reviewer has yet seen,
  and what read-only tools cannot verify (git state, runs) with what
  was done instead.

Ask the reviewer to break the work, not bless it: "find the test that
can never pass; find the acceptance item with no test; find the
summary claim the files do not support."

## Resolving the governing documents

Resolve pointers from the repository, never from memory and never
from paths baked into a procedure file — a baked path is a stale
citation waiting to happen, and stale citations are the most-recurring
defect this project's audits catch.

- The governing documents live in the project's phase-ratchet docs
  directory (`docs/phase-ratchet/`). Locate the **accepted** build
  plan by its status line, not its filename — plans get superseded,
  and the accepted one is always marked.
- The increment under review has its own section in that plan; its
  `Contract:` line names the exact contract sections governing the
  work. Read that line to build the evidence list.
- The contract names whatever it adopts — companion format, catalogue,
  glossary. Follow those names; do not assume their paths.
- Before launching, verify by reading: the file you resolved must
  actually contain the sections you are about to cite. A resolution
  that lands on a superseded or missing document is a finding to
  report, not something to route around.

If the work under review traces to no governing record, say so and
report it — an unanswerable review question is itself a finding, not
something to paper over by reviewing against nothing.

## Stage variants

- **RED suite gate.** Evidence: suite file, contract sections,
  acceptance list, raw RED counts with failure-reason decomposition
  written to a file. Satisfiability as in question 3.
- **Implementation gate.** Evidence: the implementation diff or commit
  hash, the locked suite files, raw GREEN/full-suite output, and the
  live-verification evidence the increment requires — real state
  directories, host-side runs, supervised-session references — as raw
  outputs, never summaries. Satisfiability: observable state, not
  calls made. (The archive bug: the call was made, the host ignored
  it, and the unit test proved only the call.)
- **Docs revision.** Every settled position in the doc traces to its
  recorded decision; anything marked proposed is genuinely undecided;
  statuses, dates, and counts match the files on disk — misquotes and
  stale counts have both survived review.
- **Sweep.** Findings come from the records on disk (ledger, incident
  log, steering log, state directories), never from memory; counts
  verified by direct command; the window being swept is named.

## After the review returns

- **Transcribe verbatim** — verdict, findings, and the reviewer's
  "Not assessed or missing evidence" section — into the gate file the
  ritual requires. Never smooth or omit the limits section; the
  honest unverified remainder is what makes the verdict usable.
- **Report the recorded scope.** Tell the user what was verified, what
  was not, and nothing broader. "Supports" once drifted into "the
  suite is good" in the retelling, and defective work locked.
- **INSUFFICIENT_EVIDENCE means the envelope failed**, not the work:
  re-collect the evidence and re-ask.
- **CONCERNS findings become the next assignment's evidence.** Fix,
  then re-run the gate.

## Hard limits

- The author cannot ask questions they don't know exist. This
  checklist raises the floor; it does not remove the independent audit
  layer whose assignments come from outside. Keep the layering — the
  gate catches what reading catches, the audit catches what running
  catches, and neither verdict is trusted alone.
- The reviewer owns its method and output format. This contract fixes
  the questions and the evidence, nothing else — over-prescribing
  method was its own failure mode once.
- Never grade your own work in your own session. This skill governs
  the questions; it does not change who may ask them.
