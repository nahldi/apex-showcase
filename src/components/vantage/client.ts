                             
  
                                                                                
                                                                        
                                                                                
                                                                             
                             

                                                                             
                
interface VantageBridge {
  fetch?: (path: string, init?: { method?: string; body?: string }) => Promise<{
    ok: boolean;
    status?: number;
                                                                             
                                                                   
    data?: unknown;
    error?: string;
    body?: unknown;
  }>;
}

function bridge(): VantageBridge | undefined {
  try {
    const api = (window as unknown as { api?: { vantage?: VantageBridge } }).api;
    return api?.vantage;
  } catch {
    return undefined;
  }
}

export interface VantageResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

   
                                                                             
                                                                              
                                                                               
                                                                 
   
export async function vantageFetch<T = unknown>(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<VantageResponse<T>> {
  const method = init?.method || 'GET';
  const bodyObj = init?.body;

  const b = bridge();
  if (!b?.fetch) {
    return { ok: false, status: 0, data: null, error: 'VANTAGE bridge unavailable.' };
  }
  try {
    const r = await b.fetch(path, {
      method,
      body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined,
    });
                                                                             
                                                                        
    const payload = (r.data !== undefined ? r.data : r.body) as T | null;
    return { ok: !!r.ok, status: r.status ?? (r.ok ? 200 : 0), data: payload ?? null, error: r.error };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: e instanceof Error ? e.message : String(e) };
  }
}

// ----------------------------------------------------------------------------
//                                                         
// ----------------------------------------------------------------------------

export interface Position {
  symbol: string;
  qty: number;
  avg_cost: number;
  last: number | null;
  market_value: number | null;
  unrealized_pl: number | null;
  unrealized_pl_pct: number | null;
  allocation_pct: number | null;
  sector?: string | null;
}

export interface Portfolio {
  cash: number;
  invested: number;
  total_value: number;
  realized_pl: number;
  starting_balance: number;
  positions: Position[];
}

export interface HotSymbol {
  symbol: string;
  direction: 'bullish' | 'bearish';
  score: number;
  count: number;
  sources: string[];
  headline: string;
  price: number | null;
  change_pct: number | null;
}

export interface Quote {
  price: number | null;
  change_pct?: number | null;
}

export interface WatchlistQuote {
  symbol: string;
  price: number | null;
  change_pct: number | null;
  spark?: number[];
}

export interface ScoreboardHorizon {
  graded: number;
  correct: number;
  hit_rate_pct: number | null;
}

export interface Scoreboard {
  horizons: Record<string, ScoreboardHorizon>;
  total_calls: number;
  recent: Array<{
    symbol: string;
    action: string;
    confidence: number;
    price_at_call: number | null;
    source: string;
    created_at: string;
    return_1w: number | null;
    return_1m: number | null;
    return_3m: number | null;
  }>;
}

// ----------------------------------------------------------------------------
//                                         
// ----------------------------------------------------------------------------

export interface StatsSummary {
  benchmark?: { points?: Array<{ date: string; equity: number }> };
  trades?: Record<string, unknown>;
  equity?: Record<string, unknown>;
}

export const vantageApi = {
  portfolio: () => vantageFetch<Portfolio>('/api/portfolio'),
  hotSignals: () => vantageFetch<HotSymbol[]>('/api/signals/hot'),
  scoreboard: () => vantageFetch<Scoreboard>('/api/ai/scoreboard'),
  stats: () => vantageFetch<StatsSummary>('/api/stats'),
  quote: (symbol: string) => vantageFetch<Quote>(`/api/market/quote/${encodeURIComponent(symbol.toUpperCase())}`),
  watchlistQuotes: () => vantageFetch<{ quotes: WatchlistQuote[]; updated_at: string }>('/api/watchlist/quotes'),
  health: () => vantageFetch('/api/system/health'),
  trade: (symbol: string, side: 'buy' | 'sell', qty: number, note: string) =>
    vantageFetch('/api/portfolio/trade', { method: 'POST', body: { symbol: symbol.toUpperCase(), side, qty, note } }),
};
