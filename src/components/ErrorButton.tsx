import React, { useState } from 'react';
import { Bug } from 'lucide-react';

/**
 * Temporary verification button that throws a React render error on click
 * so Sentry error capture and the root ErrorBoundary fallback can be verified.
 */
export const ErrorButton: React.FC = () => {
  const [shouldBreak, setShouldBreak] = useState(false);

  if (shouldBreak) {
    throw new Error('Break the world — Sentry verification error');
  }

  return (
    <button
      type="button"
      onClick={() => setShouldBreak(true)}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-200 text-[11px] font-bold transition cursor-pointer"
      title="Temporary Sentry verification test button"
    >
      <Bug className="w-3.5 h-3.5" />
      <span>Break the world</span>
    </button>
  );
};
