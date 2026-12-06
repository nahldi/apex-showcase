                                                                    
  
                                                                           
                                                                         
                                                                           
                                                                               
                                                                         
                                                                            
                           

export interface EditMissSuggestion {
                                            
  line: number;
                                                        
  snippet: string;
                                                               
  reason: string;
}

export interface EditMissResult {
                                                                     
  matchCount: number;
                                                                                
  message: string;
  suggestions: EditMissSuggestion[];
}

const SNIPPET_MAX = 120;

                                                                   
function normalizeWs(line: string): string {
  return line.replace(/[ \t]+/g, ' ').trim();
}

function makeSnippet(line: string): string {
  const trimmed = line.trim();
  return trimmed.length > SNIPPET_MAX ? trimmed.slice(0, SNIPPET_MAX - 1) + '\u2026' : trimmed;
}

                                                                     
function countExact(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += needle.length;
  }
  return count;
}

                                                            
function tokenize(line: string): string[] {
  return line.toLowerCase().split(/[^a-z0-9_$]+/i).filter(Boolean);
}

export function explainEditMiss(
  content: string,
  oldString: string,
  opts?: { maxSuggestions?: number },
): EditMissResult {
  const maxSuggestions = Math.max(1, opts?.maxSuggestions ?? 2);

  if (!oldString) {
    return { matchCount: 0, message: 'search text is empty', suggestions: [] };
  }

  const matchCount = countExact(content, oldString);
  if (matchCount === 1) return { matchCount: 1, message: '', suggestions: [] };
  if (matchCount > 1) {
    return {
      matchCount,
      message: `found ${matchCount} matches — add surrounding context so the search text is unique`,
      suggestions: [],
    };
  }

                               
  const contentLines = content.split('\n');
  const normContent = contentLines.map(normalizeWs);

                                                                              
  const searchLines = oldString.split('\n').map(normalizeWs);
  let start = 0;
  let end = searchLines.length;
  while (start < end && !searchLines[start]) start += 1;
  while (end > start && !searchLines[end - 1]) end -= 1;
  const normSearch = searchLines.slice(start, end);

  const suggestions: EditMissSuggestion[] = [];

                                                                              
                                                
  if (normSearch.length > 0) {
    outer: for (let i = 0; i + normSearch.length <= normContent.length; i++) {
      for (let j = 0; j < normSearch.length; j++) {
        if (normContent[i + j] !== normSearch[j]) continue outer;
      }
      suggestions.push({
        line: i + 1,
        snippet: makeSnippet(contentLines[i]),
        reason: 'whitespace/indentation differs (tabs vs spaces or leading indent)',
      });
      if (suggestions.length >= maxSuggestions) break;
    }
  }

  if (suggestions.length > 0) {
    const first = suggestions[0];
    return {
      matchCount: 0,
      message:
        `search text not found exactly, but a whitespace-insensitive match exists at line ${first.line} — ` +
        `whitespace/indentation differs (tabs vs spaces or leading indent); copy the line exactly as it appears in the file`,
      suggestions,
    };
  }

                                                                           
                                        
  const anchor = normSearch[0] ?? '';
  const anchorTokens = new Set(tokenize(anchor));
  if (anchorTokens.size > 0) {
    const scored: { line: number; score: number }[] = [];
    for (let i = 0; i < normContent.length; i++) {
      if (!normContent[i]) continue;
      let hits = 0;
      const lineTokens = tokenize(normContent[i]);
      const seen = new Set<string>();
      for (const t of lineTokens) {
        if (anchorTokens.has(t) && !seen.has(t)) {
          hits += 1;
          seen.add(t);
        }
      }
      if (hits > 0) scored.push({ line: i + 1, score: hits / Math.max(anchorTokens.size, lineTokens.length) });
    }
    scored.sort((a, b) => b.score - a.score || a.line - b.line);
    for (const { line } of scored.slice(0, maxSuggestions)) {
      suggestions.push({
        line,
        snippet: makeSnippet(contentLines[line - 1]),
        reason: `closest text at line ${line}`,
      });
    }
  }

  const message = suggestions.length
    ? `search text not found — closest text at line ${suggestions[0].line}; re-read that region and match it exactly`
    : 'search text not found — nothing similar in the file; re-read the file to build the search text';

  return { matchCount: 0, message, suggestions };
}
