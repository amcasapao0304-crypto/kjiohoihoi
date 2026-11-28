import { Bell, LogOut, Smartphone, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { NotificationPermissionState } from '../lib/notifications.ts';
import { updateUserPreferences } from '../lib/store.ts';
import { CurrencyCode, FIELD_LIMITS, SUPPORTED_CURRENCIES, UserProfile } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  uid: string;
  permissionState: NotificationPermissionState;
  onEnablePush: () => void;
  onDisablePush: () => void;
  onTestPush: () => void;
  onSignOut: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  profile,
  uid,
  permissionState,
  onEnablePush,
  onDisablePush,
  onTestPush,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [studentId, setStudentId] = useState(profile?.studentId || '');
  const [termName, setTermName] = useState(profile?.termName || 'Fall 2026');
  const [currency, setCurrency] = useState<CurrencyCode>(profile?.currency || 'PHP');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setStudentId(profile.studentId);
    setTermName(profile.termName);
    setCurrency(profile.currency || 'PHP');
  }, [profile]);

  if (!open) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await updateUserPreferences(uid, {
        displayName: displayName || profile?.displayName || 'Student',
        studentId: studentId ?? profile?.studentId ?? '',
        termName: termName || 'Fall 2026',
        currency,
      });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Account & Sync Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-500">Signed in for cross-device sync</div>
                <div className="text-sm font-medium text-slate-900 mt-0.5">{profile?.email}</div>
              </div>
              <div className="text-xs font-medium text-slate-600 capitalize">
                {profile?.role || 'student'} account
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Display Name</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Student ID</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.STUDENT_ID_MAX}
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  placeholder="STU-2026-01"
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Active Term</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.TERM_NAME_MAX}
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tuition Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full min-h-[42px] px-3 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-emerald-700 font-medium">
                {savedNotice ? 'Preferences saved and synced' : ''}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-4 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>
          </form>

          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Bell className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Push Notifications
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Status: <strong className="text-slate-900 capitalize">{permissionState}</strong>.{' '}
              {permissionState === 'denied'
                ? 'Browser notifications are blocked. Allow notifications in your browser site settings to receive tuition due-date alerts.'
                : 'Enable alerts for upcoming tuition payments and exam deadlines.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {permissionState !== 'granted' || !profile?.pushEnabled ? (
                <button
                  type="button"
                  onClick={onEnablePush}
                  className="min-h-[40px] px-4 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800"
                >
                  Enable Push Notifications
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onTestPush}
                    className="min-h-[40px] px-4 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    Send Test Notification
                  </button>
                  <button
                    type="button"
                    onClick={onDisablePush}
                    className="min-h-[40px] px-4 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Pause Alerts
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Smartphone className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Offline Access & App Install
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your grades, schedule, and tuition installments are cached locally in IndexedDB and served offline via the installed Service Worker.
            </p>
            <PWAInstallButton />
          </div>

          <div className="border-t border-slate-200 pt-5 flex items-center justify-between">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
