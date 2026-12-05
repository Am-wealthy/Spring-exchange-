import React, { useEffect, useState } from 'react';
import {
  X,
  Bell,
  BellRing,
  Package,
  Flame,
  GraduationCap,
  Film,
  ShoppingBag,
  CheckCheck,
} from 'lucide-react';
import { AppNotification, NotificationKind } from '../types';
import { getSupabaseAccessToken } from '../lib/supabase';
import { subscribeToCampusPushNotifications } from '../utils/pwa';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onSelectNotification: (notification: AppNotification) => void;
}

function getKindMeta(kind: NotificationKind) {
  switch (kind) {
    case 'order':
      return {
        icon: Package,
        iconBg: 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]',
        label: 'Order Update',
      };
    case 'flash_drop':
      return {
        icon: Flame,
        iconBg: 'bg-[#0B1340] text-[#4CC417]',
        label: 'Flash Drop',
      };
    case 'registration':
      return {
        icon: GraduationCap,
        iconBg: 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]',
        label: 'Registration',
      };
    case 'video':
      return {
        icon: Film,
        iconBg: 'bg-[#0B1340] text-white',
        label: 'Church Reel',
      };
    case 'listing':
    default:
      return {
        icon: ShoppingBag,
        iconBg: 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]',
        label: 'Marketplace',
      };
  }
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllRead,
  onSelectNotification,
}) => {
  const [pushStatus, setPushStatus] = useState<'idle' | 'enabling' | 'enabled' | 'denied' | 'unsupported'>('idle');
  const [pushMessage, setPushMessage] = useState<string>('');

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    if (!('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
      setPushStatus('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setPushStatus('denied');
      return;
    }
    if (Notification.permission === 'granted') {
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          setPushStatus(sub ? 'enabled' : 'idle');
        })
        .catch(() => setPushStatus('idle'));
      return;
    }
    setPushStatus('idle');
  }, [isOpen]);

  const handleEnablePush = async () => {
    setPushStatus('enabling');
    setPushMessage('');
    const accessToken = await getSupabaseAccessToken().catch(() => null);
    const result = await subscribeToCampusPushNotifications({ accessToken });
    if (result.subscribed) {
      setPushStatus('enabled');
      setPushMessage('Device push alerts active for orders and Flash Drops.');
    } else if (result.permission === 'denied') {
      setPushStatus('denied');
      setPushMessage(result.error || 'Notifications blocked in browser settings.');
    } else if (result.permission === 'unsupported') {
      setPushStatus('unsupported');
    } else {
      setPushStatus('idle');
      if (result.error) setPushMessage(result.error);
    }
  };

  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Spring Market Notifications"
    >
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 dark:border-[#1E2E7A] max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b-2 border-[#4CC417] text-white px-5 py-4 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#4CC417]/20 border border-[#4CC417]/50 flex items-center justify-center flex-shrink-0">
              <Bell className="w-5 h-5 text-[#4CC417]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-heading font-extrabold text-base sm:text-lg text-white truncate">
                Notifications
              </h2>
              <p className="text-xs text-white/80 truncate">
                {unreadCount > 0
                  ? `${unreadCount} unread Spring Market alert${unreadCount === 1 ? '' : 's'}`
                  : 'All Spring Market alerts read'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-white/20 text-white transition cursor-pointer"
              aria-label="Close notifications"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Push Notifications Strip */}
        {pushStatus !== 'unsupported' && (
          <div className="px-4 py-2.5 bg-[#EEF2FB] dark:bg-[#14205C] border-b border-[#C6D2EC] dark:border-[#24368A] flex items-center justify-between gap-3 flex-shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0B1340] dark:text-slate-100 flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-[#2A7D0E] dark:text-[#6BE33A]" />
                <span>
                  {pushStatus === 'enabled'
                    ? 'Device Push Alerts Active'
                    : pushStatus === 'denied'
                    ? 'Push Alerts Blocked in Browser'
                    : 'Get Instant Device Push Alerts'}
                </span>
              </p>
              {pushMessage && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">{pushMessage}</p>
              )}
            </div>
            {pushStatus !== 'enabled' && pushStatus !== 'denied' && (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                disabled={pushStatus === 'enabling'}
                className="px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] text-xs font-extrabold transition cursor-pointer flex-shrink-0"
              >
                {pushStatus === 'enabling' ? 'Enabling...' : 'Enable Push Alerts'}
              </button>
            )}
          </div>
        )}

        {/* Notifications Feed */}
        <div className="overflow-y-auto p-3.5 sm:p-4 space-y-2.5 bg-[#F8FAFC] dark:bg-[#060A24] flex-1">
          {notifications.length === 0 ? (
            <div className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-8 text-center">
              <Bell className="w-10 h-10 text-slate-300 dark:text-slate-500 mx-auto mb-2" />
              <h3 className="font-bold text-sm text-slate-800 dark:text-slate-100">No Notifications Yet</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Order alerts, Flash Drops, and registration updates will appear here.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const meta = getKindMeta(item.kind);
              const Icon = meta.icon;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNotification(item)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 cursor-pointer ${
                    item.read
                      ? 'bg-white dark:bg-[#0B1340] border-slate-200 dark:border-[#1E2E7A] hover:border-slate-300 dark:hover:border-[#24368A]'
                      : 'bg-[#EEF2FB]/80 dark:bg-[#14205C] border-[#C6D2EC] dark:border-[#4CC417]/60 hover:border-[#4CC417] shadow-2xs'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${meta.iconBg}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-slate-400 flex-shrink-0">
                        {item.timestamp}
                      </span>
                    </div>
                    <h3 className="font-heading font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                      {item.message}
                    </p>
                  </div>

                  {!item.read && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-[#4CC417] flex-shrink-0 mt-1"
                      aria-label="Unread notification"
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
