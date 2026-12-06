import type { CSSProperties } from 'react';
import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-async';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';

interface HighlightedCodeBlockProps {
  code: string;
  language?: string;
  customStyle?: CSSProperties;
}

export default function HighlightedCodeBlock({ code, language, customStyle }: HighlightedCodeBlockProps) {
  return (
    <SyntaxHighlighter
      style={vscDarkPlus as { [key: string]: CSSProperties }}
      language={language || 'text'}
      PreTag="div"
      customStyle={customStyle}
    >
      {code}
    </SyntaxHighlighter>
  );
}
