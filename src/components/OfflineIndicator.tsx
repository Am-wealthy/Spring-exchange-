import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#0B1340] px-3.5 py-2 text-xs font-bold text-white shadow-xl border border-[#4CC417]"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0 text-[#4CC417]" />
      <span>Offline Mode — Showing cached Spring Market pages</span>
    </div>
  );
};
