import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Copy,
  CreditCard,
  FileSpreadsheet,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  computeCourseStats,
  computeCumulativeGpa,
  deriveTuitionStatus,
  formatCurrency,
  formatShortDate,
  formatTime12,
  getTodayISO,
} from '../lib/academics.ts';
import { copySupabaseSchemaToClipboard, isSchemaMissingError } from '../lib/schemaSetup.ts';
import {
  adminBroadcastCalendarEvent,
  AdminDirectoryData,
  adminUpdateStudentProfile,
  bulkImportCalendarEvents,
  bulkImportGrades,
  fetchAdminDirectoryData,
  markTuitionPaid,
  saveAssessment,
  saveCalendarEvent,
  saveCourse,
  saveTuitionFee,
} from '../lib/store.ts';
import {
  AssessmentCategory,
  AssessmentStatus,
  CalendarEventType,
  CurrencyCode,
  FIELD_LIMITS,
  TuitionCategory,
  UserProfile,
  UserRole,
} from '../types.ts';
import { SheetImportModal } from './SheetImportModal.tsx';

interface AdminDashboardViewProps {
  currentAdminUid: string;
  currency: CurrencyCode;
}

type InspectorTab = 'grades' | 'calendar' | 'tuition' | 'profile';

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  currentAdminUid,
  currency,
}) => {
  const [data, setData] = useState<AdminDirectoryData>({
    profiles: [],
    courses: [],
    assessments: [],
    events: [],
    tuition: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'overdue' | 'unpaid'>('all');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('grades');

  // Broadcast modal state
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastForm, setBroadcastForm] = useState({
    title: '',
    courseCode: '',
    eventType: 'campus' as CalendarEventType,
    date: getTodayISO(),
    startTime: '09:00',
    endTime: '10:00',
    location: 'Main Campus',
    notes: '',
  });

  // Student-scoped quick modals
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseForm, setCourseForm] = useState({
    code: '',
    title: '',
    term: 'Fall 2026',
    credits: '3',
    instructor: '',
    targetGrade: '90',
  });

  const [gradeModalCourseId, setGradeModalCourseId] = useState<string | null>(null);
  const [gradeForm, setGradeForm] = useState({
    title: '',
    category: 'Exam' as AssessmentCategory,
    score: '90',
    maxScore: '100',
    weight: '25',
    dueDate: getTodayISO(),
    status: 'graded' as AssessmentStatus,
  });

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [feeForm, setFeeForm] = useState({
    title: '',
    term: 'Fall 2026',
    category: 'Tuition' as TuitionCategory,
    amount: '2500',
    dueDate: getTodayISO(),
    paymentNote: '',
    reminderDaysBefore: '7',
  });

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    courseCode: '',
    eventType: 'exam' as CalendarEventType,
    date: getTodayISO(),
    startTime: '09:00',
    endTime: '11:00',
    location: '',
    notes: '',
  });

  const [profileForm, setProfileForm] = useState({
    displayName: '',
    studentId: '',
    termName: '',
    role: 'student' as UserRole,
  });

  const [importMode, setImportMode] = useState<'grades' | 'calendar' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [schemaCopied, setSchemaCopied] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminDirectoryData();
      setData(result);
      setSelectedUid((prev) => {
        if (prev && result.profiles.some((p) => p.uid === prev)) return prev;
        const firstStudent = result.profiles.find((p) => p.role === 'student') || result.profiles[0];
        return firstStudent ? firstStudent.uid : null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const studentSummaries = useMemo(() => {
    return data.profiles.map((prof) => {
      const courses = data.courses.filter((c) => c.userId === prof.uid);
      const assessments = data.assessments.filter((a) => a.userId === prof.uid);
      const events = data.events.filter((e) => e.userId === prof.uid);
      const tuition = data.tuition.filter((t) => t.userId === prof.uid);

      const courseStats = courses.map((c) => computeCourseStats(c, assessments));
      const gpaSummary = computeCumulativeGpa(courseStats);

      const unpaidTuition = tuition
        .filter((f) => f.status === 'unpaid')
        .reduce((sum, f) => sum + f.amount, 0);
      const paidTuition = tuition
        .filter((f) => f.status === 'paid')
        .reduce((sum, f) => sum + f.amount, 0);
      const hasOverdue = tuition.some((f) => deriveTuitionStatus(f) === 'overdue');

      return {
        profile: prof,
        courses,
        courseStats,
        assessments,
        events,
        tuition,
        gpaSummary,
        unpaidTuition,
        paidTuition,
        hasOverdue,
      };
    });
  }, [data]);

  const schoolKpis = useMemo(() => {
    const students = studentSummaries.filter((s) => s.profile.role === 'student');
    const gpas = studentSummaries
      .map((s) => s.gpaSummary.gpa)
      .filter((g): g is number => g !== null);
    const avgGpa = gpas.length > 0 ? gpas.reduce((a, b) => a + b, 0) / gpas.length : null;
    const totalCollected = studentSummaries.reduce((sum, s) => sum + s.paidTuition, 0);
    const totalOutstanding = studentSummaries.reduce((sum, s) => sum + s.unpaidTuition, 0);
    const overdueAccounts = studentSummaries.filter((s) => s.hasOverdue).length;

    return {
      totalAccounts: data.profiles.length,
      studentCount: students.length,
      avgGpa,
      totalCollected,
      totalOutstanding,
      overdueAccounts,
    };
  }, [studentSummaries, data.profiles.length]);

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return studentSummaries.filter((item) => {
      if (filter === 'overdue' && !item.hasOverdue) return false;
      if (filter === 'unpaid' && item.unpaidTuition <= 0) return false;
      if (!q) return true;
      return (
        item.profile.displayName.toLowerCase().includes(q) ||
        item.profile.email.toLowerCase().includes(q) ||
        item.profile.studentId.toLowerCase().includes(q)
      );
    });
  }, [studentSummaries, search, filter]);

  const selectedStudent = useMemo(
    () => studentSummaries.find((s) => s.profile.uid === selectedUid) || null,
    [studentSummaries, selectedUid]
  );

  useEffect(() => {
    if (!selectedStudent) return;
    setProfileForm({
      displayName: selectedStudent.profile.displayName,
      studentId: selectedStudent.profile.studentId,
      termName: selectedStudent.profile.termName,
      role: selectedStudent.profile.role,
    });
  }, [selectedStudent]);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastForm.title.trim()) return;
    setSubmitting(true);
    try {
      const targetUids = data.profiles.map((p) => p.uid);
      await adminBroadcastCalendarEvent(targetUids, {
        ...broadcastForm,
        reminderMinutes: 60,
        completed: false,
      });
      setBroadcastOpen(false);
      setStatusMessage(`Broadcasted "${broadcastForm.title}" to ${targetUids.length} accounts.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveStudentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setSubmitting(true);
    try {
      await adminUpdateStudentProfile(selectedStudent.profile.uid, profileForm);
      setStatusMessage(`Updated profile for ${profileForm.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddStudentCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !courseForm.code.trim() || !courseForm.title.trim()) return;
    setSubmitting(true);
    try {
      await saveCourse(selectedStudent.profile.uid, {
        code: courseForm.code,
        title: courseForm.title,
        term: courseForm.term || selectedStudent.profile.termName,
        credits: Number(courseForm.credits) || 3,
        instructor: courseForm.instructor,
        targetGrade: Number(courseForm.targetGrade) || 90,
        accent: 'indigo',
      });
      setCourseModalOpen(false);
      setStatusMessage(`Assigned ${courseForm.code} to ${selectedStudent.profile.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add course.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddStudentGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !gradeModalCourseId || !gradeForm.title.trim()) return;
    setSubmitting(true);
    try {
      await saveAssessment(selectedStudent.profile.uid, {
        courseId: gradeModalCourseId,
        title: gradeForm.title,
        category: gradeForm.category,
        score: gradeForm.status === 'pending' ? 0 : Number(gradeForm.score) || 0,
        maxScore: Number(gradeForm.maxScore) || 100,
        weight: Number(gradeForm.weight) || 0,
        dueDate: gradeForm.dueDate,
        status: gradeForm.status,
      });
      setGradeModalCourseId(null);
      setStatusMessage(`Saved grade "${gradeForm.title}" for ${selectedStudent.profile.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add grade.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueStudentFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !feeForm.title.trim()) return;
    setSubmitting(true);
    try {
      await saveTuitionFee(selectedStudent.profile.uid, {
        title: feeForm.title,
        term: feeForm.term || selectedStudent.profile.termName,
        category: feeForm.category,
        amount: Number(feeForm.amount) || 0,
        dueDate: feeForm.dueDate,
        status: 'unpaid',
        paidDate: '',
        paymentNote: feeForm.paymentNote,
        reminderDaysBefore: Number(feeForm.reminderDaysBefore) || 7,
      });
      setFeeModalOpen(false);
      setStatusMessage(`Issued invoice "${feeForm.title}" to ${selectedStudent.profile.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue tuition fee.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleStudentEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !eventForm.title.trim()) return;
    setSubmitting(true);
    try {
      await saveCalendarEvent(selectedStudent.profile.uid, {
        ...eventForm,
        reminderMinutes: 60,
        completed: false,
      });
      setEventModalOpen(false);
      setStatusMessage(`Scheduled "${eventForm.title}" for ${selectedStudent.profile.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule event.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminMarkPaid = async (student: UserProfile, feeId: string, note: string) => {
    try {
      await markTuitionPaid(student.uid, feeId, note || 'Recorded by Admin');
      setStatusMessage(`Marked tuition invoice paid for ${student.displayName}.`);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark fee paid.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Admin KPI Strip */}
      <section aria-label="Institution Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Student Accounts</span>
            <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {schoolKpis.studentCount}
          </div>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {schoolKpis.totalAccounts} total registered user{schoolKpis.totalAccounts === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Mean Student GPA</span>
            <BookOpen className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {schoolKpis.avgGpa !== null ? schoolKpis.avgGpa.toFixed(2) : '—'}
          </div>
          <p className="mt-1 text-xs text-slate-500">Across graded coursework</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Outstanding Tuition</span>
            <CreditCard className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrency(schoolKpis.totalOutstanding, currency)}
          </div>
          <p className="mt-1 text-xs text-emerald-700 font-mono tabular-nums">
            {formatCurrency(schoolKpis.totalCollected, currency)} collected
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Overdue Accounts</span>
            <AlertTriangle className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-red-700">
            {schoolKpis.overdueAccounts}
          </div>
          <p className="mt-1 text-xs text-slate-500">Require payment follow-up</p>
        </div>
      </section>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, email, or ID..."
              className="w-full min-h-[40px] pl-9 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unpaid', label: 'Unpaid Balance' },
                { id: 'overdue', label: 'Overdue' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadDirectory()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setBroadcastOpen(true)}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 whitespace-nowrap"
          >
            <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
            Broadcast Campus Event
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          {isSchemaMissingError(error) && (
            <button
              type="button"
              onClick={() =>
                void copySupabaseSchemaToClipboard().then((ok) => {
                  if (ok) {
                    setSchemaCopied(true);
                    setTimeout(() => setSchemaCopied(false), 3000);
                  }
                })
              }
              className="inline-flex items-center gap-1.5 min-h-[32px] px-3 text-xs font-medium bg-white text-red-800 border border-red-300 rounded-lg hover:bg-red-100/60 shrink-0"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              {schemaCopied ? 'Copied SQL!' : 'Copy SQL Schema'}
            </button>
          )}
        </div>
      )}

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Master-Detail: Student Directory + Individual Student Record */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Student List */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Student Directory</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredSummaries.length} shown
            </span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredSummaries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No accounts match your filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {filteredSummaries.map((item) => {
                const isSelected = selectedUid === item.profile.uid;
                return (
                  <button
                    key={item.profile.uid}
                    type="button"
                    onClick={() => setSelectedUid(item.profile.uid)}
                    className={`w-full text-left px-5 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-semibold truncate ${isSelected ? 'text-blue-900' : 'text-slate-900'}`}>
                          {item.profile.displayName}
                        </span>
                        {item.profile.role === 'admin' && (
                          <span className="text-[11px] font-medium text-blue-700 inline-flex items-center gap-0.5">
                            <Shield className="w-3 h-3" aria-hidden="true" />
                            Admin
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {item.profile.email}
                        {item.profile.studentId ? ` · ${item.profile.studentId}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="text-xs font-semibold text-slate-900">
                        GPA {item.gpaSummary.gpa !== null ? item.gpaSummary.gpa.toFixed(2) : '—'}
                      </div>
                      <div
                        className={`text-xs mt-0.5 ${
                          item.hasOverdue
                            ? 'text-red-700 font-medium'
                            : item.unpaidTuition > 0
                              ? 'text-amber-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {item.unpaidTuition > 0
                          ? formatCurrency(item.unpaidTuition, item.profile.currency || currency)
                          : 'Paid'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Individual Student Inspector */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!selectedStudent ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Select a student from the directory to view or manage their grades, schedule, and tuition.
            </div>
          ) : (
            <div>
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <span className="capitalize font-medium text-slate-700">{selectedStudent.profile.role}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedStudent.profile.termName}</span>
                    {selectedStudent.profile.studentId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{selectedStudent.profile.studentId}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                    {selectedStudent.profile.displayName}
                  </h3>
                  <div className="text-xs text-slate-500">{selectedStudent.profile.email}</div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'grades', label: 'Grades' },
                      { id: 'calendar', label: 'Calendar' },
                      { id: 'tuition', label: 'Tuition' },
                      { id: 'profile', label: 'Profile' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors ${
                        inspectorTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Inspector Sub-Views */}
              {inspectorTab === 'grades' && (
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="text-xs text-slate-600">
                      Cumulative GPA:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {selectedStudent.gpaSummary.gpa !== null
                          ? selectedStudent.gpaSummary.gpa.toFixed(2)
                          : '—'}
                      </strong>{' '}
                      · {selectedStudent.gpaSummary.totalCredits} credits
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImportMode('grades')}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                        Import Sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCourseForm({
                            code: '',
                            title: '',
                            term: selectedStudent.profile.termName,
                            credits: '3',
                            instructor: '',
                            targetGrade: '90',
                          });
                          setCourseModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Assign Course
                      </button>
                    </div>
                  </div>

                  {selectedStudent.courseStats.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      No courses enrolled for this student yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {selectedStudent.courseStats.map((cs) => (
                        <div key={cs.course.id} className="border border-slate-200 rounded-lg overflow-hidden">
                          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-sm font-semibold text-slate-900">
                                {cs.course.code} — {cs.course.title}
                              </div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums">
                                {cs.course.credits} cr · Current:{' '}
                                {cs.currentPercentage !== null
                                  ? `${cs.currentPercentage.toFixed(1)}% (${cs.letterGrade})`
                                  : 'No grades'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setGradeForm({
                                  title: '',
                                  category: 'Exam',
                                  score: '90',
                                  maxScore: '100',
                                  weight: '25',
                                  dueDate: getTodayISO(),
                                  status: 'graded',
                                });
                                setGradeModalCourseId(cs.course.id);
                              }}
                              className="min-h-[32px] px-2.5 text-xs font-medium text-blue-700 border border-blue-200 bg-white rounded-md hover:bg-blue-50"
                            >
                              + Log Grade
                            </button>
                          </div>
                          {cs.assessments.length > 0 && (
                            <div className="divide-y divide-slate-100 text-xs">
                              {cs.assessments.map((a) => (
                                <div key={a.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                                  <span className="text-slate-800 font-medium">{a.title}</span>
                                  <span className="font-mono tabular-nums text-slate-600">
                                    {a.status === 'graded'
                                      ? `${a.score}/${a.maxScore} (${a.weight}%)`
                                      : `Pending (${a.weight}%)`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'calendar' && (
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600">
                      {selectedStudent.events.length} scheduled item
                      {selectedStudent.events.length === 1 ? '' : 's'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImportMode('calendar')}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                        Import Sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => setEventModalOpen(true)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                      >
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        Schedule Event
                      </button>
                    </div>
                  </div>

                  {selectedStudent.events.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      No events scheduled for this student.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {selectedStudent.events.map((ev) => (
                        <div key={ev.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">{ev.title}</div>
                            <div className="text-xs text-slate-500 capitalize">
                              {ev.eventType}
                              {ev.courseCode ? ` · ${ev.courseCode}` : ''}
                              {ev.location ? ` · ${ev.location}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono tabular-nums text-xs text-slate-600">
                            <div>{formatShortDate(ev.date)}</div>
                            <div className="text-slate-400">{formatTime12(ev.startTime)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'tuition' && (
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="text-xs text-slate-600">
                      Outstanding:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {formatCurrency(selectedStudent.unpaidTuition, selectedStudent.profile.currency || currency)}
                      </strong>{' '}
                      · Paid:{' '}
                      <strong className="font-mono tabular-nums text-emerald-700">
                        {formatCurrency(selectedStudent.paidTuition, selectedStudent.profile.currency || currency)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFeeForm({
                          title: '',
                          term: selectedStudent.profile.termName,
                          category: 'Tuition',
                          amount: '2500',
                          dueDate: getTodayISO(),
                          paymentNote: '',
                          reminderDaysBefore: '7',
                        });
                        setFeeModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Issue Fee
                    </button>
                  </div>

                  {selectedStudent.tuition.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      No tuition invoices recorded for this student.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {selectedStudent.tuition.map((fee) => {
                        const status = deriveTuitionStatus(fee);
                        return (
                          <div key={fee.id} className="px-4 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 truncate">{fee.title}</div>
                              <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                                <span
                                  className={
                                    status === 'paid'
                                      ? 'text-emerald-700 font-medium'
                                      : status === 'overdue'
                                        ? 'text-red-700 font-medium'
                                        : 'text-amber-700 font-medium'
                                  }
                                >
                                  {status === 'paid'
                                    ? `Paid ${fee.paidDate}`
                                    : status === 'overdue'
                                      ? 'Overdue'
                                      : 'Unpaid'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">Due {formatShortDate(fee.dueDate)}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                                {formatCurrency(fee.amount, selectedStudent.profile.currency || currency)}
                              </span>
                              {fee.status === 'unpaid' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleAdminMarkPaid(
                                      selectedStudent.profile,
                                      fee.id,
                                      fee.paymentNote
                                    )
                                  }
                                  className="min-h-[32px] px-2.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
                                >
                                  Mark Paid
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'profile' && (
                <form onSubmit={(e) => void handleSaveStudentProfile(e)} className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                        value={profileForm.displayName}
                        onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })}
                        className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Student ID</label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.STUDENT_ID_MAX}
                        value={profileForm.studentId}
                        onChange={(e) => setProfileForm({ ...profileForm, studentId: e.target.value })}
                        placeholder="STU-2026-01"
                        className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Active Term</label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.TERM_NAME_MAX}
                        value={profileForm.termName}
                        onChange={(e) => setProfileForm({ ...profileForm, termName: e.target.value })}
                        className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                      <select
                        value={profileForm.role}
                        disabled={selectedStudent.profile.uid === currentAdminUid}
                        onChange={(e) => setProfileForm({ ...profileForm, role: e.target.value as UserRole })}
                        className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="student">Student</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-h-[42px] px-4 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
                    >
                      {submitting ? 'Saving...' : 'Save Student Profile'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Broadcast Modal */}
      {broadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleBroadcast(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Broadcast School Event</h3>
              <button
                type="button"
                onClick={() => setBroadcastOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Adds this calendar event to all {data.profiles.length} student accounts simultaneously.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Event Title</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.EVENT_TITLE_MAX}
                value={broadcastForm.title}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                placeholder="Final Exam Week Begins"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={broadcastForm.date}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, date: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start</label>
                <input
                  type="time"
                  required
                  value={broadcastForm.startTime}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, startTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End</label>
                <input
                  type="time"
                  required
                  value={broadcastForm.endTime}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, endTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.EVENT_LOCATION_MAX}
                value={broadcastForm.location}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, location: e.target.value })}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBroadcastOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Sending...' : 'Broadcast'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Course Modal */}
      {courseModalOpen && selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleAddStudentCourse(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Assign Course — {selectedStudent.profile.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                <input
                  type="text"
                  required
                  value={courseForm.code}
                  onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })}
                  placeholder="CS 301"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Credits</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="30"
                  required
                  value={courseForm.credits}
                  onChange={(e) => setCourseForm({ ...courseForm, credits: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Course Title</label>
              <input
                type="text"
                required
                value={courseForm.title}
                onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                placeholder="Data Structures"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Assigning...' : 'Assign Course'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Log Grade Modal */}
      {gradeModalCourseId && selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleAddStudentGrade(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Log Grade — {selectedStudent.profile.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setGradeModalCourseId(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assessment Title</label>
              <input
                type="text"
                required
                value={gradeForm.title}
                onChange={(e) => setGradeForm({ ...gradeForm, title: e.target.value })}
                placeholder="Midterm Exam"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Score</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={gradeForm.score}
                  onChange={(e) => setGradeForm({ ...gradeForm, score: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Max</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={gradeForm.maxScore}
                  onChange={(e) => setGradeForm({ ...gradeForm, maxScore: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Weight %</label>
                <input
                  type="number"
                  step="0.5"
                  required
                  value={gradeForm.weight}
                  onChange={(e) => setGradeForm({ ...gradeForm, weight: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGradeModalCourseId(null)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Saving...' : 'Save Grade'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Issue Tuition Fee Modal */}
      {feeModalOpen && selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleIssueStudentFee(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Issue Tuition Fee — {selectedStudent.profile.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setFeeModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fee Title</label>
              <input
                type="text"
                required
                value={feeForm.title}
                onChange={(e) => setFeeForm({ ...feeForm, title: e.target.value })}
                placeholder="Spring Tuition — Installment 1"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount ({selectedStudent.profile.currency || currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={feeForm.amount}
                  onChange={(e) => setFeeForm({ ...feeForm, amount: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={feeForm.dueDate}
                  onChange={(e) => setFeeForm({ ...feeForm, dueDate: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFeeModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Issuing...' : 'Issue Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Schedule Student Event Modal */}
      {eventModalOpen && selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleScheduleStudentEvent(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Schedule Event — {selectedStudent.profile.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
              <input
                type="text"
                required
                value={eventForm.title}
                onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                placeholder="Academic Advising Session"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={eventForm.date}
                  onChange={(e) => setEventForm({ ...eventForm, date: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start</label>
                <input
                  type="time"
                  required
                  value={eventForm.startTime}
                  onChange={(e) => setEventForm({ ...eventForm, startTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End</label>
                <input
                  type="time"
                  required
                  value={eventForm.endTime}
                  onChange={(e) => setEventForm({ ...eventForm, endTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {submitting ? 'Scheduling...' : 'Save Event'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SheetImportModal
        open={importMode !== null && selectedStudent !== null}
        mode={importMode || 'grades'}
        defaultTerm={selectedStudent?.profile.termName || 'Fall 2026'}
        subtitle={
          selectedStudent
            ? `Importing directly into ${selectedStudent.profile.displayName}'s account.`
            : undefined
        }
        onClose={() => setImportMode(null)}
        onImportGrades={async (rows) => {
          if (!selectedStudent) return;
          const res = await bulkImportGrades(
            selectedStudent.profile.uid,
            rows,
            selectedStudent.courses
          );
          setStatusMessage(
            `Imported ${res.coursesCreated} courses and ${res.assessmentsCreated} grades for ${selectedStudent.profile.displayName}.`
          );
          await loadDirectory();
        }}
        onImportCalendar={async (rows) => {
          if (!selectedStudent) return;
          const count = await bulkImportCalendarEvents(selectedStudent.profile.uid, rows);
          setStatusMessage(
            `Imported ${count} calendar events for ${selectedStudent.profile.displayName}.`
          );
          await loadDirectory();
        }}
      />
    </div>
  );
};
