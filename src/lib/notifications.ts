import type { ActiveAlert } from '../types.ts';
import { getTodayISO } from './academics.ts';

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function sendBrowserNotification(
  title: string,
  body: string,
  tag?: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: tag || `scholar-${Date.now()}`,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

const FIRED_STORAGE_KEY = 'scholarledger_fired_alerts_v1';

export function dispatchPendingReminders(alerts: ActiveAlert[], pushEnabled: boolean): void {
  if (!pushEnabled || getNotificationPermission() !== 'granted') return;

  const today = getTodayISO();
  let firedMap: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    if (raw) firedMap = JSON.parse(raw) as Record<string, string>;
  } catch {
    firedMap = {};
  }

  let updated = false;
  for (const alert of alerts) {
    if (alert.urgency === 'upcoming') continue;
    const key = `${alert.id}:${today}`;
    if (!firedMap[key]) {
      void sendBrowserNotification(
        alert.kind === 'tuition' ? `Tuition Reminder: ${alert.title}` : `Deadline Reminder: ${alert.title}`,
        alert.subtitle,
        alert.id
      );
      firedMap[key] = today;
      updated = true;
    }
  }

  if (updated) {
    try {
      // Prune entries not from today
      const pruned: Record<string, string> = {};
      for (const [k, v] of Object.entries(firedMap)) {
        if (v === today) pruned[k] = v;
      }
      localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      // Ignore storage quota errors
    }
  }
}
