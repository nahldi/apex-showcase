export const LEGACY_MEMORY_QUARANTINE = true as const

export interface WorkspaceMemoryEntry {
  value: string
  workspaceKey?: string
}

export type WorkspaceMemoryEntries<T extends WorkspaceMemoryEntry = WorkspaceMemoryEntry> = Record<string, T>

export type WorkspaceMemoryRead =
  | { status: 'found'; value: string; sourceKey: string }
  | { status: 'quarantined'; claimable: true; sourceKey: string }
  | { status: 'missing' }

export type WorkspaceMemoryClaim<T extends WorkspaceMemoryEntry = WorkspaceMemoryEntry> =
  | { status: 'claimed'; entries: WorkspaceMemoryEntries<T>; sourceKey: string }
  | { status: 'conflict' | 'foreign' | 'missing'; entries: WorkspaceMemoryEntries<T> }

function ownedKey(workspaceKey: string, key: string): string {
  return `${workspaceKey}\u0000${key}`
}

export function readWorkspaceMemoryEntry<T extends WorkspaceMemoryEntry>(
  entries: WorkspaceMemoryEntries<T>,
  key: string,
  workspaceKey: string,
): WorkspaceMemoryRead {
  const target = ownedKey(workspaceKey, key)
  const owned = entries[target]
  if (owned) return { status: 'found', value: owned.value, sourceKey: target }

  const legacy = entries[key]
  if (!legacy) return { status: 'missing' }
  if (legacy.workspaceKey === workspaceKey) {
    return { status: 'found', value: legacy.value, sourceKey: key }
  }
  if (LEGACY_MEMORY_QUARANTINE) {
    return { status: 'quarantined', claimable: true, sourceKey: key }
  }
  return { status: 'found', value: legacy.value, sourceKey: key }
}

export function claimLegacyMemoryEntry<T extends WorkspaceMemoryEntry>(
  entries: WorkspaceMemoryEntries<T>,
  key: string,
  workspaceKey: string,
): WorkspaceMemoryClaim<T> {
  const legacy = entries[key]
  if (!legacy) return { status: 'missing', entries }
  if (legacy.workspaceKey && legacy.workspaceKey !== workspaceKey) {
    return { status: 'foreign', entries }
  }
  const target = ownedKey(workspaceKey, key)
  if (entries[target]) return { status: 'conflict', entries }

  const next: WorkspaceMemoryEntries<T> = {
    ...entries,
    [target]: { ...legacy, workspaceKey } as T,
  }
  delete next[key]
  return { status: 'claimed', entries: next, sourceKey: target }
}
