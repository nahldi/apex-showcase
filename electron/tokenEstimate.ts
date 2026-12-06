   
                                                                          
                                                   
   

export const BYTES_PER_TOKEN = 4;
export const IMAGE_TOKEN_ESTIMATE = 765;

export function estimateTokens(s: string): number {
  return Math.floor(s.length / BYTES_PER_TOKEN);
}

export function exceedsThreshold(used: number, cw: number, pct: number): boolean {
  if (cw <= 0) return false;
  return used * 100 >= cw * pct;
}
