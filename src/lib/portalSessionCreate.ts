import type { Session } from '../types';

const CREATE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const PRINCIPAL_HASH_RE = /^[a-f0-9]{32}$/;

export interface PortalSessionCreateRequest {
  createId: string;
  principalHash: string;
  model?: string;
  effort?: string;
  workspaceDir?: string;
}

export interface PortalSessionCreateStore {
  getSessions: () => Session[];
  newSession: (model?: string, opts?: Partial<Session>) => Session;
  persistNow: () => Promise<boolean>;
}

export interface PortalSessionCreateResult {
  ok: boolean;
  sessionId?: string;
  reused?: boolean;
  error?: string;
  retryable?: boolean;
}

   
                                                              
  
                                                                                  
                                                                                
                                                                             
   
export async function createPortalSession(
  store: PortalSessionCreateStore,
  request: PortalSessionCreateRequest,
): Promise<PortalSessionCreateResult> {
  const createId = String(request.createId || '').trim();
  const principalHash = String(request.principalHash || '').trim().toLowerCase();
  if (!CREATE_ID_RE.test(createId) || !PRINCIPAL_HASH_RE.test(principalHash)) {
    return { ok: false, error: 'invalid authenticated create request' };
  }

  const prior = store.getSessions().find((session) => (
    session.portalCreateId === createId
    && session.portalPrincipalHash === principalHash
  ));
  if (prior) {
    const durable = await store.persistNow();
    return durable
      ? { ok: true, sessionId: prior.id, reused: true }
      : { ok: false, error: 'session persistence failed', retryable: true };
  }

  const model = typeof request.model === 'string' && request.model.trim()
    ? request.model.trim()
    : undefined;
  const opts: Partial<Session> = {
    portalCreateId: createId,
    portalPrincipalHash: principalHash,
  };
  if (typeof request.workspaceDir === 'string' && request.workspaceDir.trim()) {
    opts.workspaceDir = request.workspaceDir.trim();
  }
  if (typeof request.effort === 'string' && request.effort.trim()) {
    opts.effort = request.effort.trim() as Session['effort'];
  }

  const created = store.newSession(model, opts);
  const persisted = store.getSessions().find((session) => session.id === created.id);
  if (!persisted) return { ok: false, error: 'renderer create failed to enter session store' };
  if (!await store.persistNow()) {
                                                                               
                                                                  
    return { ok: false, error: 'session persistence failed', retryable: true };
  }
  return { ok: true, sessionId: persisted.id };
}
