import { useCallback, useState } from 'react';
import type { AccountInfo, OpenAIAccountInfo } from '../types';
import { useSessions } from '../stores/sessions';

                                                                              
                                                                              
                                               

export type AccountProvider = 'claude' | 'openai';
export type AccountBusy = {
  provider: AccountProvider;
  kind: 'switch' | 'add' | 'remove';
  id?: string;
} | null;
export type AccountActionError = { provider: AccountProvider; message: string } | null;

export function accountLabel(
  a: Pick<AccountInfo, 'email' | 'label' | 'id'> | Pick<OpenAIAccountInfo, 'email' | 'id'>,
): string {
  return a.email || ('label' in a ? a.label : undefined) || a.id;
}

const providerName = (provider: AccountProvider) => (provider === 'claude' ? 'Claude' : 'ChatGPT');

export function useAccountActions() {
  const refreshAccounts = useSessions((s) => s.refreshAccounts);
  const refreshAuth = useSessions((s) => s.refreshAuth);
  const refreshOpenAIAccounts = useSessions((s) => s.refreshOpenAIAccounts);
  const [busy, setBusy] = useState<AccountBusy>(null);
  const [error, setError] = useState<AccountActionError>(null);

  const run = useCallback(
    async (
      provider: AccountProvider,
      kind: 'switch' | 'add' | 'remove',
      id: string | undefined,
      fn: () => Promise<{ ok: boolean; error?: string }> | undefined,
    ): Promise<boolean> => {
      if (busy) return false;                      
      const fallback = `Could not ${kind} ${providerName(provider)} account`;
      if (provider === 'claude' ? !window.api.accounts : !window.api.openai?.accounts) {
        setError({ provider, message: `${providerName(provider)} account API unavailable` });
        return false;
      }
      setError(null);
      setBusy({ provider, kind, id });
      try {
        const r = await fn();
        if (!r?.ok) {
          setError({ provider, message: r?.error || fallback });
          return false;
        }
        if (provider === 'claude') {
          void refreshAccounts();
          void refreshAuth();
        } else {
          void refreshOpenAIAccounts();
        }
        return true;
      } catch (e: any) {
        setError({ provider, message: e?.message || fallback });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [busy, refreshAccounts, refreshAuth, refreshOpenAIAccounts],
  );

  const switchTo = useCallback(
    (provider: AccountProvider, id: string) =>
      run(provider, 'switch', id, () =>
        provider === 'claude' ? window.api.accounts?.switch?.(id) : window.api.openai.accounts?.switch?.(id)),
    [run],
  );
  const addAccount = useCallback(
    (provider: AccountProvider) =>
      run(provider, 'add', undefined, () =>
        provider === 'claude' ? window.api.accounts?.add?.() : window.api.openai.accounts?.add?.()),
    [run],
  );
  const removeAccount = useCallback(
    (provider: AccountProvider, id: string) =>
      run(provider, 'remove', id, () =>
        provider === 'claude' ? window.api.accounts?.remove?.(id) : window.api.openai.accounts?.remove?.(id)),
    [run],
  );

  return { busy, error, setError, switchTo, addAccount, removeAccount };
}

export function PlanBadge({ plan }: { plan?: string }) {
  if (!plan) return null;
  return (
    <span className="shrink-0 text-[9px] leading-none px-1.5 py-0.5 rounded bg-accent/15 text-accent border border-accent/30 font-semibold">
      {plan}
    </span>
  );
}
