import { useState } from 'react';

/** Copia el valor completo al portapapeles; la pantalla muestra solo un tramo. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  return (
    <button className="copy-btn" onClick={copy} title={label} aria-label={label}>
      {copied ? '✓' : '⧉'}
    </button>
  );
}
