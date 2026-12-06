                                                                              
  
                                                                                  
                                                                               
                                                                                 
                                                                             
  
                                                                              
                                                                            
                                                                                 
                                                                               
                                                                               
  
                                                                                 
                                           

const PROBE = 16;
const BLOOM_BITS = 1 << 22;                                                    
const BLOOM_MASK = BLOOM_BITS - 1;

export class SubstringPrefilter {
  private readonly haystack: string;

  private readonly bits: Uint32Array | null;

  constructor(haystack: string) {
    this.haystack = haystack;
    this.bits = haystack.length >= PROBE ? buildBloom(haystack) : null;
  }

                                                                                         
  includes(needle: string): boolean {
    const bits = this.bits;
    if (bits === null || needle.length < PROBE) return this.haystack.includes(needle);
    let hash = 0;
    for (let i = 0; i < PROBE; i++) hash = (Math.imul(hash, 31) + needle.charCodeAt(i)) | 0;
    const a = (hash >>> 0) & BLOOM_MASK;
    if ((bits[a >>> 5] & (1 << (a & 31))) === 0) return false;
    const b = (Math.imul(hash, 0x9e3779b1) >>> 0) & BLOOM_MASK;
    if ((bits[b >>> 5] & (1 << (b & 31))) === 0) return false;
    return this.haystack.includes(needle);
  }
}

function buildBloom(haystack: string): Uint32Array {
  const bits = new Uint32Array(BLOOM_BITS >>> 5);
  let hash = 0;
  for (let i = 0; i < PROBE; i++) hash = (Math.imul(hash, 31) + haystack.charCodeAt(i)) | 0;
  let power = 1;
  for (let i = 1; i < PROBE; i++) power = Math.imul(power, 31) | 0;
  let a = (hash >>> 0) & BLOOM_MASK;
  bits[a >>> 5] |= 1 << (a & 31);
  let b = (Math.imul(hash, 0x9e3779b1) >>> 0) & BLOOM_MASK;
  bits[b >>> 5] |= 1 << (b & 31);
  for (let i = PROBE; i < haystack.length; i++) {
    hash = (Math.imul((hash - Math.imul(haystack.charCodeAt(i - PROBE), power)) | 0, 31) + haystack.charCodeAt(i)) | 0;
    a = (hash >>> 0) & BLOOM_MASK;
    bits[a >>> 5] |= 1 << (a & 31);
    b = (Math.imul(hash, 0x9e3779b1) >>> 0) & BLOOM_MASK;
    bits[b >>> 5] |= 1 << (b & 31);
  }
  return bits;
}
