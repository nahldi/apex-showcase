                                                                                
                                                              

interface Rule {
  tag: string;
  patterns: RegExp[];
}

const RULES: Rule[] = [
  {
    tag: 'coding',
    patterns: [
      /\b(function|class|const|let|var|import|export|def|return|null|undefined)\b/i,
      /\b(typescript|javascript|python|rust|golang|java|swift|c\+\+)\b/i,
      /\b(refactor|implement|tsc|npm|build|compile|lint)\b/i,
      /\bfile:line\b/i,
    ],
  },
  {
    tag: 'debugging',
    patterns: [
      /\b(bug|error|exception|stack ?trace|TypeError|ReferenceError|SyntaxError|crash|broken|fail(?:ing|ed)?)\b/i,
      /\b(panic|fatal|null reference|undefined is not|cannot read|debug|fix)\b/i,
    ],
  },
  {
    tag: 'research',
    patterns: [
      /\b(research|investigate|find out|how does|what is|explain|compare|tradeoffs?)\b/i,
      /\b(documentation|docs|api reference|spec|RFC|standard)\b/i,
    ],
  },
  {
    tag: 'planning',
    patterns: [
      /\b(plan|design|architect(?:ure)?|approach|strategy|roadmap|steps?)\b/i,
      /\b(consider|tradeoff|option|alternative|propose|outline)\b/i,
    ],
  },
  {
    tag: 'review',
    patterns: [
      /\b(review|audit|check|inspect|critique|feedback|PR|pull request|diff)\b/i,
      /\b(security|vulnerab|injection|XSS|CSRF|leak)\b/i,
    ],
  },
  {
    tag: 'docs',
    patterns: [
      /\b(write docs|readme|documentation|comment|jsdoc|tsdoc|docstring)\b/i,
    ],
  },
  {
    tag: 'shell',
    patterns: [
      /\b(bash|shell|terminal|command line|cd |ls |grep |npm |yarn |git |docker )/i,
    ],
  },
];

export function classifySession(text: string): string[] {
  const tags = new Set<string>();
  for (const r of RULES) {
    let hits = 0;
    for (const p of r.patterns) {
      if (p.test(text)) hits++;
      if (hits >= 1) break;
    }
    if (hits > 0) tags.add(r.tag);
  }
                               
  return Array.from(tags).slice(0, 4);
}
