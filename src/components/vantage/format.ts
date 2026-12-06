                                                                            
                                                                        

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '--';
  return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '--';
  return `$${fmtPrice(v)}`;
}

                                                    
export function fmtUsdCompact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `$${(v / 1_000).toFixed(1)}k`;
  return `$${fmtPrice(v)}`;
}

export function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '--';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(2)}%`;
}

export function fmtChange(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '';
  const sign = v > 0 ? '+' : '';
  return `${sign}${fmtPrice(v)}`;
}

                                                                      
export function deltaTone(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return 'text-text-muted';
  return v >= 0 ? 'text-success' : 'text-danger';
}
