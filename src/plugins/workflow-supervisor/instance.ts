// Phase 4 — instance state: runs of a playbook. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §5. Deterministic code;
// persistence itself stays the ledger's job.

export interface WorkflowInstance {
  stage: string
  cycle: number
  status: "active" | "ended"
  startedAt: string
  pins: Record<string, any>
  endedAt?: string
}

export async function startInstance(input: {
  directory: string
  definition: { initial: string }
  policyHash: string
}): Promise<WorkflowInstance> {
  void input.directory
  return {
    stage: input.definition.initial,
    cycle: 1,
    status: "active",
    startedAt: new Date().toISOString(),
    pins: { policyHash: input.policyHash },
  }
}

export async function enterTerminal(
  instance: WorkflowInstance,
  stage: string,
): Promise<WorkflowInstance> {
  return { ...instance, stage, status: "ended", endedAt: new Date().toISOString() }
}

export function supervised(instance: WorkflowInstance, kind: "turn" | "explicit"): boolean {
  if (instance.status !== "ended") return true
  return kind === "explicit"
}
