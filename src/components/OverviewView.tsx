import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  Edit3,
  GraduationCap,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  CourseComputed,
  deriveTuitionStatus,
  diffDaysFromToday,
  formatCurrency,
  formatShortDate,
  formatTime12,
  getTodayISO,
} from '../lib/academics.ts';
import type { NotificationPermissionState } from '../lib/notifications.ts';
import { saveAssessment, saveCourse } from '../lib/store.ts';
import type { ActiveAlert, AssessmentStatus, CalendarEvent, CurrencyCode, TuitionFee } from '../types.ts';

interface OverviewViewProps {
  uid: string;
  courseStats: CourseComputed[];
  gpaSummary: { gpa: number | null; totalCredits: number; gradedCredits: number };
  events: CalendarEvent[];
  tuitionFees: TuitionFee[];
  currency: CurrencyCode;
  alerts: ActiveAlert[];
  pushEnabled: boolean;
  permissionState: NotificationPermissionState;
  onNavigate: (tab: 'grades' | 'calendar' | 'tuition', courseId?: string) => void;
  onEnablePush: () => void;
  onTestPush: () => void;
  onMarkFeePaid: (fee: TuitionFee) => void;
  onToggleEvent: (ev: CalendarEvent) => void;
  onSeedSample: () => void;
  onNotify?: (message: string) => void;
  isSeeding: boolean;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  uid,
  courseStats,
  gpaSummary,
  events,
  tuitionFees,
  currency,
  alerts,
  pushEnabled,
  permissionState,
  onNavigate,
  onEnablePush,
  onTestPush,
  onMarkFeePaid,
  onToggleEvent,
  onSeedSample,
  onNotify,
  isSeeding,
}) => {
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editAssessmentId, setEditAssessmentId] = useState<string>('');
  const [editScore, setEditScore] = useState<string>('0');
  const [editMaxScore, setEditMaxScore] = useState<string>('100');
  const [editStatus, setEditStatus] = useState<AssessmentStatus>('graded');
  const [editTarget, setEditTarget] = useState<string>('90');
  const [savingInline, setSavingInline] = useState(false);

  const startInlineEdit = (item: CourseComputed) => {
    const primary =
      item.assessments.find((a) => a.status === 'graded') || item.assessments[0] || null;
    setEditingCourseId(item.course.id);
    setEditAssessmentId(primary ? primary.id : '__new__');
    setEditScore(primary ? String(primary.score) : item.currentPercentage !== null ? item.currentPercentage.toFixed(1) : '0');
    setEditMaxScore(primary ? String(primary.maxScore) : '100');
    setEditStatus(primary ? primary.status : 'graded');
    setEditTarget(String(item.course.targetGrade));
  };

  const handleSelectAssessmentInInline = (item: CourseComputed, nextId: string) => {
    setEditAssessmentId(nextId);
    if (nextId === '__new__') {
      setEditScore('90');
      setEditMaxScore('100');
      setEditStatus('graded');
      return;
    }
    const found = item.assessments.find((a) => a.id === nextId);
    if (found) {
      setEditScore(String(found.score));
      setEditMaxScore(String(found.maxScore));
      setEditStatus(found.status);
    }
  };

  const handleSaveInline = async (e: React.FormEvent, item: CourseComputed) => {
    e.preventDefault();
    setSavingInline(true);
    try {
      const nextTarget = Math.min(100, Math.max(0, Number(editTarget) || 0));
      if (nextTarget !== item.course.targetGrade) {
        await saveCourse(
          uid,
          {
            code: item.course.code,
            title: item.course.title,
            term: item.course.term,
            credits: item.course.credits,
            instructor: item.course.instructor,
            targetGrade: nextTarget,
            accent: item.course.accent,
          },
          item.course.id
        );
      }

      const existing =
        editAssessmentId && editAssessmentId !== '__new__'
          ? item.assessments.find((a) => a.id === editAssessmentId)
          : undefined;

      const nextMax = Math.min(10000, Math.max(1, Number(editMaxScore) || 100));
      const nextScore = editStatus === 'pending' ? 0 : Math.min(10000, Math.max(0, Number(editScore) || 0));

      if (existing) {
        await saveAssessment(
          uid,
          {
            courseId: item.course.id,
            title: existing.title,
            category: existing.category,
            score: nextScore,
            maxScore: nextMax,
            weight: existing.weight,
            dueDate: existing.dueDate,
            status: editStatus,
          },
          existing.id
        );
      } else {
        await saveAssessment(uid, {
          courseId: item.course.id,
          title: 'Course Grade',
          category: 'Exam',
          score: nextScore,
          maxScore: nextMax,
          weight: 100,
          dueDate: getTodayISO(),
          status: editStatus,
        });
      }

      setEditingCourseId(null);
      onNotify?.(`Updated grade for ${item.course.code}.`);
    } finally {
      setSavingInline(false);
    }
  };

  const unpaidFees = tuitionFees.filter((f) => f.status === 'unpaid');
  const outstandingTotal = unpaidFees.reduce((sum, f) => sum + f.amount, 0);
  const nextFee = unpaidFees[0] || null;

  const upcomingEvents = events
    .filter((ev) => !ev.completed && diffDaysFromToday(ev.date) >= 0)
    .slice(0, 5);

  const isEmpty = courseStats.length === 0 && events.length === 0 && tuitionFees.length === 0;

  if (isEmpty) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 md:p-12 text-center max-w-2xl mx-auto mt-4">
        <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-4">
          <GraduationCap className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Your academic ledger is ready</h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          Add your courses, upcoming classes and exam dates, or tuition installments. Everything stays
          synced across your devices and accessible offline.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={isSeeding}
            onClick={onSeedSample}
            className="min-h-[44px] px-5 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
          >
            {isSeeding ? 'Loading Sample Semester...' : 'Load Sample Semester'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('grades')}
            className="min-h-[44px] px-5 py-2.5 bg-white text-slate-700 border border-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors"
          >
            Add First Course
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Column Metric Strip */}
      <section aria-label="Semester Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cumulative GPA</span>
            <GraduationCap className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {gpaSummary.gpa !== null ? gpaSummary.gpa.toFixed(2) : '—'}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">/ 4.00 scale</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {courseStats.length} course{courseStats.length === 1 ? '' : 's'} · {gpaSummary.totalCredits} credits
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Upcoming Deadlines</span>
            <CalendarClock className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {events.filter((e) => !e.completed && diffDaysFromToday(e.date) >= 0 && diffDaysFromToday(e.date) <= 7).length}
            </span>
            <span className="text-xs text-slate-500">in next 7 days</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500 truncate">
            {upcomingEvents[0] ? `Next: ${upcomingEvents[0].title}` : 'No upcoming items'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Tuition Balance</span>
            <CreditCard className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(outstandingTotal, currency)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {nextFee
              ? `Next due ${formatShortDate(nextFee.dueDate)}`
              : 'All tuition installments paid'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Due-Date Alerts</span>
            <Bell className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {alerts.length}
            </span>
            <span className="text-xs text-slate-500">active reminder{alerts.length === 1 ? '' : 's'}</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {permissionState === 'granted' && pushEnabled
              ? 'Push notifications active'
              : 'Push alerts paused'}
          </p>
        </div>
      </section>

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Course Standing + Upcoming Schedule */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Course Standing</h2>
                <p className="text-xs text-slate-500 mt-0.5">Weighted average across graded coursework</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('grades')}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-blue-700 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Manage Grades
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {courseStats.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No courses added yet. Add a course in the Grades tab to track GPA.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {courseStats.map((item) => {
                  const pct = item.currentPercentage;
                  const onTarget = pct === null || pct >= item.course.targetGrade;
                  const isEditing = editingCourseId === item.course.id;
                  return (
                    <div key={item.course.id} className="transition-colors">
                      <div className="px-5 py-3.5 hover:bg-slate-50/70 flex items-center justify-between gap-4 min-h-[60px]">
                        <button
                          type="button"
                          onClick={() => onNavigate('grades', item.course.id)}
                          className="min-w-0 flex-1 text-left focus:outline-none"
                        >
                          <div className="text-sm font-medium text-slate-900 truncate">
                            {item.course.code} — {item.course.title}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                            <span>{item.course.term}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{item.course.credits} cr</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">Target {item.course.targetGrade}%</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingCourseId(null) : startInlineEdit(item)
                          }
                          title="Click to edit grade and target"
                          aria-label={`Edit grade for ${item.course.code}`}
                          className="group text-right shrink-0 rounded-lg px-2.5 py-1.5 -mr-2 hover:bg-blue-50/80 border border-transparent hover:border-blue-200 transition-colors"
                        >
                          <div className="flex items-center justify-end gap-1.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                            <span>
                              {pct !== null ? `${pct.toFixed(1)}% (${item.letterGrade})` : 'No grades yet'}
                            </span>
                            <Edit3
                              className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-700 transition-colors shrink-0"
                              aria-hidden="true"
                            />
                          </div>
                          <div
                            className={`text-xs font-medium mt-0.5 ${
                              pct === null
                                ? 'text-slate-400'
                                : onTarget
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {pct === null ? 'Pending' : onTarget ? 'On target' : 'Below target'}
                          </div>
                        </button>
                      </div>

                      {isEditing && (
                        <form
                          onSubmit={(e) => void handleSaveInline(e, item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditingCourseId(null);
                          }}
                          className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-end gap-3"
                        >
                          {item.assessments.length > 1 && (
                            <div className="min-w-[160px] flex-1">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Assessment
                              </label>
                              <select
                                value={editAssessmentId}
                                onChange={(e) => handleSelectAssessmentInInline(item, e.target.value)}
                                className="w-full min-h-[36px] px-2.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                {item.assessments.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.title} ({a.weight}%)
                                  </option>
                                ))}
                                <option value="__new__">+ Add Course Grade</option>
                              </select>
                            </div>
                          )}

                          <div className="w-24">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Status
                            </label>
                            <select
                              value={editStatus}
                              onChange={(e) => setEditStatus(e.target.value as AssessmentStatus)}
                              className="w-full min-h-[36px] px-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                            >
                              <option value="graded">Graded</option>
                              <option value="pending">Pending</option>
                            </select>
                          </div>

                          <div className="w-24">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Score
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="10000"
                              autoFocus
                              disabled={editStatus === 'pending'}
                              value={editScore}
                              onChange={(e) => setEditScore(e.target.value)}
                              className="w-full min-h-[36px] px-2.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          <div className="w-20">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Max
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min="1"
                              max="10000"
                              required
                              disabled={editStatus === 'pending'}
                              value={editMaxScore}
                              onChange={(e) => setEditMaxScore(e.target.value)}
                              className="w-full min-h-[36px] px-2.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          <div className="w-24">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Target (%)
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max="100"
                              required
                              value={editTarget}
                              onChange={(e) => setEditTarget(e.target.value)}
                              className="w-full min-h-[36px] px-2.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          <div className="flex items-center gap-1.5 ml-auto">
                            <button
                              type="button"
                              onClick={() => setEditingCourseId(null)}
                              aria-label="Cancel grade edit"
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="submit"
                              disabled={savingInline}
                              className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 disabled:opacity-60"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              {savingInline ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Upcoming Schedule</h2>
                <p className="text-xs text-slate-500 mt-0.5">Classes, exams, and assignment deadlines</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-blue-700 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open Calendar
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {upcomingEvents.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No upcoming calendar items scheduled.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {upcomingEvents.map((ev) => {
                  const days = diffDaysFromToday(ev.date);
                  const dayLabel = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatShortDate(ev.date);
                  return (
                    <div
                      key={ev.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => onToggleEvent(ev)}
                          aria-label={`Mark ${ev.title} complete`}
                          className="mt-0.5 min-w-[24px] min-h-[24px] flex items-center justify-center rounded border border-slate-300 text-slate-400 hover:border-blue-600 hover:text-blue-700 transition-colors shrink-0"
                        >
                          <CheckCircle2 className="w-4 h-4 opacity-40" />
                        </button>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate">{ev.title}</div>
                          <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                            <span className="capitalize">{ev.eventType}</span>
                            {ev.courseCode && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ev.courseCode}</span>
                              </>
                            )}
                            {ev.location && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{ev.location}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-medium text-slate-900 font-mono tabular-nums">{dayLabel}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {formatTime12(ev.startTime)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Tuition Reminders + Push Notification Controls */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Tuition Due Dates</h2>
                <p className="text-xs text-slate-500 mt-0.5">Installments and campus fees</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tuition')}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-blue-700 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                All Fees
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {unpaidFees.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-600">
                All recorded tuition fees are settled.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {unpaidFees.slice(0, 4).map((fee) => {
                  const status = deriveTuitionStatus(fee);
                  const days = diffDaysFromToday(fee.dueDate);
                  return (
                    <div key={fee.id} className="px-5 py-4 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">{fee.title}</div>
                        <div className="mt-1 flex items-center gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              status === 'overdue'
                                ? 'text-red-700'
                                : status === 'due_soon'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {status === 'overdue' && <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />}
                            {status === 'overdue'
                              ? `Overdue (${Math.abs(days)}d)`
                              : days === 0
                                ? 'Due today'
                                : `Due in ${days}d`}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">·</span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            {formatShortDate(fee.dueDate)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                          {formatCurrency(fee.amount, currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onMarkFeePaid(fee)}
                          className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 rounded-md hover:bg-blue-50 transition-colors"
                        >
                          Mark Paid
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Push Notifications</h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Receive tuition payment and exam reminders directly on your device, even when installed as an app.
                </p>
              </div>
              <Bell className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Browser permission:{' '}
                <span className="font-medium text-slate-900 capitalize">{permissionState}</span>
              </div>
              <div className="flex items-center gap-2">
                {permissionState !== 'granted' || !pushEnabled ? (
                  <button
                    type="button"
                    onClick={onEnablePush}
                    className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors"
                  >
                    Enable Reminders
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onTestPush}
                    className="min-h-[40px] px-4 py-2 text-xs font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    Send Test Alert
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
