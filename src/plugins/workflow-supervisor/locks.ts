// Phase 4 — locks: hash manifest at lock time, write-deny, re-verification,
// sanctioned reopening. Contract:
// docs/phase-ratchet/workflow-supervisor-phase-4.md §11.

export interface LockedFile {
  path: string
  sha256: string
}

export interface LockManifest {
  files: LockedFile[]
}

export function lockManifest(files: LockedFile[]): LockManifest {
  return { files: [...files] }
}

export function verifyLocks(
  manifest: LockManifest,
  current: LockedFile[],
): { pass: boolean; violations: string[] } {
  const violations: string[] = []
  const seen = new Map(current.map((file) => [file.path, file.sha256] as const))
  for (const file of manifest.files) {
    if (!seen.has(file.path)) {
      violations.push(`${file.path}: locked file is missing`)
    } else if (seen.get(file.path) !== file.sha256) {
      violations.push(`${file.path}: locked file changed`)
    }
  }
  const known = new Set(manifest.files.map((file) => file.path))
  for (const file of current) {
    if (!known.has(file.path)) {
      violations.push(`${file.path}: new file matches a locked role`)
    }
  }
  return { pass: violations.length === 0, violations }
}

export async function reopenLock(input: {
  manifest: LockManifest | Record<string, never>
  authorized: boolean
  scope?: string[]
}): Promise<{ stageReset: string; requiresRedEvidence: boolean; replacementManifest: LockManifest }> {
  if (input.authorized !== true) {
    throw new Error("Amending a locked test requires explicit user authorization")
  }
  void input.manifest
  return {
    stageReset: "red-entry",
    requiresRedEvidence: true,
    replacementManifest: { files: (input.scope ?? []).map((path) => ({ path, sha256: "pending-red" })) },
  }
}
