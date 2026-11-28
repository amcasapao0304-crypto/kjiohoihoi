import type { User } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  LayoutDashboard,
  RefreshCw,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { GradesView } from './components/GradesView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { TuitionView } from './components/TuitionView.tsx';
import {
  buildActiveAlerts,
  computeCourseStats,
  computeCumulativeGpa,
} from './lib/academics.ts';
import {
  dispatchPendingReminders,
  getNotificationPermission,
  NotificationPermissionState,
  requestNotificationPermission,
  sendBrowserNotification,
} from './lib/notifications.ts';
import { copySupabaseSchemaToClipboard } from './lib/schemaSetup.ts';
import {
  ensureUserProfile,
  markTuitionPaid,
  retryCloudSync,
  seedSampleSemester,
  subscribeUserData,
  toggleEventCompleted,
  updateUserPreferences,
} from './lib/store.ts';
import { isSupabaseConfigured, supabase } from './lib/supabase.ts';
import type {
  Assessment,
  CalendarEvent,
  Course,
  TuitionFee,
  UserProfile,
} from './types.ts';

type NavTab = 'overview' | 'grades' | 'calendar' | 'tuition' | 'admin';

const STUDENT_NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'grades', label: 'Grades', icon: BookOpen },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'tuition', label: 'Tuition', icon: CreditCard },
];

function ScholarLedgerApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tuitionFees, setTuitionFees] = useState<TuitionFee[]>([]);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [schemaMissingError, setSchemaMissingError] = useState<string | null>(null);
  const [schemaBannerDismissed, setSchemaBannerDismissed] = useState(false);
  const [schemaCopied, setSchemaCopied] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);

  const [permissionState, setPermissionState] = useState<NotificationPermissionState>(() =>
    getNotificationPermission()
  );

  // Check URL params/hash for Supabase auth callback errors or PKCE confirmation code
  useEffect(() => {
    if (!supabase) return;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errDesc = params.get('error_description') || hashParams.get('error_description');
    if (errDesc) {
      setAuthError(errDesc);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    const code = params.get('code');
    if (code) {
      void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
        if (error) {
          setAuthError(error.message);
        } else {
          setAuthNotice('Email confirmed! You are now signed in.');
        }
        window.history.replaceState({}, document.title, window.location.pathname);
      });
    }
  }, []);

  // Supabase Auth session listener
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Supabase + IndexedDB real-time subscriptions when authenticated
  useEffect(() => {
    if (!user || !supabase) {
      setProfile(null);
      setCourses([]);
      setAssessments([]);
      setEvents([]);
      setTuitionFees([]);
      return;
    }

    let unsubData: (() => void) | undefined;
    let cancelled = false;

    void ensureUserProfile(user)
      .then(() => {
        if (cancelled) return;
        unsubData = subscribeUserData(user.id, {
          onProfile: setProfile,
          onCourses: setCourses,
          onAssessments: setAssessments,
          onEvents: setEvents,
          onTuition: setTuitionFees,
          onSyncMeta: (pending) => setHasPendingWrites(pending),
          onSchemaMissing: (msg) => {
            setSchemaMissingError(msg);
            if (msg) setSchemaBannerDismissed(false);
          },
          onError: (msg) => setToastMessage(msg),
        });
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : 'Unable to sync profile.';
        setToastMessage(message);
      });

    return () => {
      cancelled = true;
      if (unsubData) unsubData();
    };
  }, [user]);

  const isAdmin = profile?.role === 'admin';

  const navItems = useMemo(() => {
    if (!isAdmin) return STUDENT_NAV_ITEMS;
    return [
      { id: 'admin' as NavTab, label: 'Admin', icon: Shield },
      ...STUDENT_NAV_ITEMS,
    ];
  }, [isAdmin]);

  // If a non-admin ever lands on admin tab, reset cleanly
  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('overview');
    }
  }, [isAdmin, activeTab]);

  const courseStats = useMemo(
    () => courses.map((course) => computeCourseStats(course, assessments)),
    [courses, assessments]
  );

  const gpaSummary = useMemo(() => computeCumulativeGpa(courseStats), [courseStats]);

  const currency = profile?.currency || 'PHP';

  const alerts = useMemo(
    () => buildActiveAlerts(tuitionFees, events, currency),
    [tuitionFees, events, currency]
  );

  useEffect(() => {
    if (!user || !profile?.pushEnabled) return;
    dispatchPendingReminders(alerts, profile.pushEnabled);
  }, [user, profile?.pushEnabled, alerts]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 4500);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    setAuthNotice(null);
    setNeedsConfirmation(false);
    setSigningIn(true);
    try {
      const email = emailInput.trim();
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password: passwordInput,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              full_name: fullNameInput.trim() || email.split('@')[0],
            },
          },
        });
        if (error) {
          setAuthError(error.message);
        } else if (!data.session) {
          setNeedsConfirmation(true);
          setAuthNotice(
            `Confirmation link sent to ${email}. If clicking the link doesn't return here, add ${window.location.origin}/** to Supabase Redirect URLs or disable "Confirm email" in Supabase Auth settings.`
          );
          setAuthMode('signin');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: passwordInput,
        });
        if (error) {
          setAuthError(error.message);
          if (/confirm/i.test(error.message)) {
            setNeedsConfirmation(true);
          }
        }
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!supabase || !emailInput.trim()) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: emailInput.trim(),
        options: {
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) {
        setAuthError(error.message);
      } else {
        setAuthNotice(`A fresh confirmation link was sent to ${emailInput.trim()}.`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!supabase) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) setAuthError(error.message);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setSettingsOpen(false);
    setActiveTab('overview');
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  const handleEnablePush = async () => {
    if (!user) return;
    const result = await requestNotificationPermission();
    setPermissionState(result);
    if (result === 'granted') {
      await updateUserPreferences(user.id, { pushEnabled: true });
      await sendBrowserNotification(
        'ScholarLedger Reminders Enabled',
        'You will receive alerts for upcoming tuition due dates, exams, and deadlines.',
        'scholar-welcome'
      );
      setToastMessage('Push notifications enabled for this device.');
    } else if (result === 'denied') {
      setToastMessage('Notifications blocked in browser settings.');
    } else if (result === 'unsupported') {
      setToastMessage('This browser does not support Web Push notifications.');
    }
  };

  const handleDisablePush = async () => {
    if (!user) return;
    await updateUserPreferences(user.id, { pushEnabled: false });
    setToastMessage('Push reminders paused.');
  };

  const handleTestPush = async () => {
    const nextAlert = alerts[0];
    const ok = await sendBrowserNotification(
      nextAlert ? `Reminder: ${nextAlert.title}` : 'ScholarLedger Test Reminder',
      nextAlert
        ? nextAlert.subtitle
        : 'Tuition due-date and academic deadline alerts are active.',
      'scholar-test'
    );
    if (ok) {
      setToastMessage('Test notification sent.');
    } else {
      setToastMessage('Enable browser notification permission first.');
    }
  };

  const handleSeedSample = async () => {
    if (!user) return;
    setIsSeeding(true);
    try {
      await seedSampleSemester(user.id, profile?.termName || 'Fall 2026');
      setToastMessage('Sample semester loaded and saved.');
    } finally {
      setIsSeeding(false);
    }
  };

  const handleCopySchemaSql = async () => {
    const ok = await copySupabaseSchemaToClipboard();
    if (ok) {
      setSchemaCopied(true);
      setToastMessage('SQL schema copied! Paste & Run in Supabase → SQL Editor.');
      setTimeout(() => setSchemaCopied(false), 3000);
    } else {
      setToastMessage('Unable to copy automatically — please copy supabase/schema.sql.');
    }
  };

  const handleRetryCloudSync = async () => {
    if (!user) return;
    setRetryingSync(true);
    try {
      const res = await retryCloudSync(user.id);
      if (res.ok) {
        setSchemaMissingError(null);
        setToastMessage('All tables synced with Supabase!');
      } else if (res.error) {
        setToastMessage(res.error);
      } else {
        setToastMessage('Waiting for internet connection to sync.');
      }
    } finally {
      setRetryingSync(false);
    }
  };

  const handleNavigate = (tab: 'grades' | 'calendar' | 'tuition', courseId?: string) => {
    if (courseId) setSelectedCourseId(courseId);
    setActiveTab(tab);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <div className="h-5 w-36 bg-slate-200 rounded animate-pulse mx-auto" />
          <div className="h-3 w-52 bg-slate-200 rounded animate-pulse mx-auto" />
        </div>
      </div>
    );
  }

  if (!isSupabaseConfigured || !supabase) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
              ScholarLedger
            </span>
            <PWAInstallButton />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-slate-900">Connect your Supabase database</h1>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                  ScholarLedger is wired for Supabase PostgreSQL, Realtime sync, and Role-Based Row-Level Security. Complete these two steps to activate cloud sync:
                </p>
              </div>
            </div>

            <ol className="space-y-4 text-sm text-slate-700 border-t border-slate-100 pt-5">
              <li className="space-y-1.5">
                <div className="font-semibold text-slate-900">1. Run the database schema</div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Open your Supabase project&apos;s <span className="font-medium text-slate-800">SQL Editor</span> and execute <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">supabase/schema.sql</code> to create tables, Admin/Student RLS policies, and Realtime replication.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopySchemaSql()}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {schemaCopied ? 'Copied SQL!' : 'Copy SQL Schema'}
                </button>
              </li>
              <li className="space-y-1">
                <div className="font-semibold text-slate-900">2. Add your Supabase environment variables</div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  In AI Studio <span className="font-medium text-slate-800">Settings → Secrets</span>, add <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">VITE_SUPABASE_URL</code> and <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code>, then reload the app.
                </p>
              </li>
            </ol>
          </div>
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  // Signed-out onboarding / Supabase Auth experience
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
              ScholarLedger
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <PWAInstallButton />
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight">
                Grades, school calendar, and tuition reminders in one synced ledger.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Students manage their own personal grades, schedules, and tuition reminders. Administrators get a school-wide dashboard to oversee student GPAs, tuition balances, and campus calendars.
              </p>

              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
                <div>
                  <div className="font-semibold text-slate-900">Individual Student Access</div>
                  <div className="mt-0.5">Private per-student grades, calendar, and fees.</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-900">Admin Console</div>
                  <div className="mt-0.5">Manage student rosters, grades, and billing.</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-900">Offline & Push Alerts</div>
                  <div className="mt-0.5">IndexedDB outbox sync and payment alerts.</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  {authMode === 'signin' ? 'Sign in to your account' : 'Create your student account'}
                </h2>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin');
                      setAuthError(null);
                    }}
                    className={`min-h-[32px] px-3 text-xs font-medium rounded-md transition-colors ${
                      authMode === 'signin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setAuthError(null);
                    }}
                    className={`min-h-[32px] px-3 text-xs font-medium rounded-md transition-colors ${
                      authMode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 space-y-2">
                  <div>{authError}</div>
                  {needsConfirmation && emailInput.trim() && (
                    <button
                      type="button"
                      onClick={() => void handleResendConfirmation()}
                      className="font-semibold underline text-red-800 hover:text-red-900"
                    >
                      Resend confirmation email
                    </button>
                  )}
                </div>
              )}

              {authNotice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-2">
                  <div>{authNotice}</div>
                  {needsConfirmation && emailInput.trim() && (
                    <button
                      type="button"
                      onClick={() => void handleResendConfirmation()}
                      className="font-semibold underline text-emerald-900"
                    >
                      Resend confirmation link
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-3.5">
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      value={fullNameInput}
                      onChange={(e) => setFullNameInput(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="student@university.edu"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
                >
                  {signingIn
                    ? 'Please wait...'
                    : authMode === 'signin'
                      ? 'Sign In'
                      : 'Create Account'}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-200 w-full" />
                <span className="bg-white px-3 text-xs text-slate-400">or</span>
                <div className="border-t border-slate-200 w-full" />
              </div>

              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={signingIn}
                className="w-full min-h-[44px] px-4 py-2.5 bg-white text-slate-700 border border-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                Continue with Google
              </button>
            </div>
          </div>
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  const pageTitle =
    activeTab === 'admin'
      ? 'Admin Dashboard'
      : activeTab === 'overview'
        ? 'Academic Overview'
        : activeTab === 'grades'
          ? 'Grade Tracker'
          : activeTab === 'calendar'
            ? 'School Calendar'
            : 'Tuition & Payments';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 border-b border-slate-200 flex items-center">
          <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
            ScholarLedger
          </span>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'tuition' && alerts.filter((a) => a.kind === 'tuition').length > 0 && (
                  <span className="text-xs font-mono tabular-nums text-amber-700 font-semibold">
                    {alerts.filter((a) => a.kind === 'tuition').length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full min-h-[44px] px-3 py-2 rounded-lg text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {profile?.displayName || user.email || 'Student'}
              </div>
              <div className="text-[11px] text-slate-500 truncate capitalize">
                {profile?.role || 'student'} · {profile?.termName || 'Fall 2026'}
                {hasPendingWrites ? ' · Syncing' : ''}
              </div>
            </div>
            <Settings className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-16 lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-12 lg:h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-sm font-bold text-slate-900 font-display whitespace-nowrap shrink-0">
              ScholarLedger
            </span>
            <span className="lg:hidden text-slate-300" aria-hidden="true">/</span>
            <h1 className="text-sm lg:text-base font-semibold text-slate-900 truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((v) => !v)}
                aria-label="Open reminders"
                className="min-h-[40px] min-w-[40px] px-2.5 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors text-xs font-medium"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {alerts.length > 0 && (
                  <span className="font-mono tabular-nums text-amber-700 font-semibold">
                    {alerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">Reminders & Alerts</span>
                    <button
                      type="button"
                      onClick={() => setAlertsOpen(false)}
                      aria-label="Close reminders"
                      className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {alerts.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-500">
                        No overdue tuition or urgent deadlines right now.
                      </div>
                    ) : (
                      alerts.map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => {
                            setAlertsOpen(false);
                            setActiveTab(al.kind === 'tuition' ? 'tuition' : 'calendar');
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
                        >
                          <div className="text-xs font-semibold text-slate-900">{al.title}</div>
                          <div
                            className={`text-xs mt-0.5 ${
                              al.urgency === 'overdue'
                                ? 'text-red-700'
                                : al.urgency === 'due_soon'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {al.subtitle}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      Push: <span className="capitalize font-medium text-slate-700">{permissionState}</span>
                    </span>
                    {permissionState !== 'granted' || !profile?.pushEnabled ? (
                      <button
                        type="button"
                        onClick={() => void handleEnablePush()}
                        className="text-xs font-medium text-blue-700 hover:text-blue-800"
                      >
                        Enable Push
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleTestPush()}
                        className="text-xs font-medium text-blue-700 hover:text-blue-800"
                      >
                        Test Alert
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Account and sync settings"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 lg:px-8 py-6">
          {schemaMissingError && !schemaBannerDismissed && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-amber-950">
                    Supabase tables need setup or schema reload — your changes are saved locally
                  </div>
                  <p className="text-amber-800 leading-relaxed">
                    Database reported: <span className="font-mono">{schemaMissingError}</span>. Copy the SQL below, paste &amp; run it in your <span className="font-semibold">Supabase Dashboard → SQL Editor</span>, then click <span className="font-semibold">Retry Sync</span>.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleCopySchemaSql()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium bg-white text-slate-800 border border-amber-300 rounded-lg hover:bg-amber-100/60 transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {schemaCopied ? 'Copied SQL!' : 'Copy SQL Schema'}
                </button>
                <button
                  type="button"
                  disabled={retryingSync}
                  onClick={() => void handleRetryCloudSync()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium bg-amber-800 text-white rounded-lg hover:bg-amber-900 disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retryingSync ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {retryingSync ? 'Syncing...' : 'Retry Sync'}
                </button>
                <button
                  type="button"
                  onClick={() => setSchemaBannerDismissed(true)}
                  aria-label="Dismiss database setup banner"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-700 hover:bg-amber-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminDashboardView currentAdminUid={user.id} currency={currency} />
          )}

          {activeTab === 'overview' && (
            <OverviewView
              uid={user.id}
              courseStats={courseStats}
              gpaSummary={gpaSummary}
              events={events}
              tuitionFees={tuitionFees}
              currency={currency}
              alerts={alerts}
              pushEnabled={Boolean(profile?.pushEnabled)}
              permissionState={permissionState}
              onNavigate={handleNavigate}
              onEnablePush={() => void handleEnablePush()}
              onTestPush={() => void handleTestPush()}
              onMarkFeePaid={(fee) => void markTuitionPaid(user.id, fee.id, fee.paymentNote || 'In-Person (Cash / Cashier)')}
              onToggleEvent={(ev) => void toggleEventCompleted(user.id, ev.id, !ev.completed)}
              onSeedSample={() => void handleSeedSample()}
              onNotify={(msg) => setToastMessage(msg)}
              isSeeding={isSeeding}
            />
          )}

          {activeTab === 'grades' && (
            <GradesView
              uid={user.id}
              termName={profile?.termName || 'Fall 2026'}
              courseStats={courseStats}
              assessments={assessments}
              gpaSummary={gpaSummary}
              selectedCourseId={selectedCourseId}
              onSelectCourse={setSelectedCourseId}
              onNotify={(msg) => setToastMessage(msg)}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              uid={user.id}
              events={events}
              courses={courses}
              onNotify={(msg) => setToastMessage(msg)}
            />
          )}

          {activeTab === 'tuition' && (
            <TuitionView
              uid={user.id}
              termName={profile?.termName || 'Fall 2026'}
              currency={currency}
              tuitionFees={tuitionFees}
              pushEnabled={Boolean(profile?.pushEnabled)}
              permissionState={permissionState}
              onEnablePush={() => void handleEnablePush()}
              onChangeCurrency={(nextCurrency) =>
                void updateUserPreferences(user.id, { currency: nextCurrency }).then(() => {
                  setToastMessage(`Tuition currency updated to ${nextCurrency}.`);
                })
              }
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid items-center ${
          isAdmin ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-18 lg:bottom-5 right-4 z-50 flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}

      <OfflineIndicator />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        uid={user.id}
        permissionState={permissionState}
        onEnablePush={() => void handleEnablePush()}
        onDisablePush={() => void handleDisablePush()}
        onTestPush={() => void handleTestPush()}
        onSignOut={() => void handleSignOut()}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ScholarLedgerApp />
    </ErrorBoundary>
  );
}
