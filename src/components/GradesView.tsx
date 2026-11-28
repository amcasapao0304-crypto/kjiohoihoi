import { BookOpen, Check, Edit3, FileSpreadsheet, Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { CourseComputed, formatShortDate, getTodayISO } from '../lib/academics.ts';
import {
  bulkImportGrades,
  deleteAssessment,
  deleteCourseWithAssessments,
  saveAssessment,
  saveCourse,
} from '../lib/store.ts';
import { SheetImportModal } from './SheetImportModal.tsx';
import {
  Assessment,
  AssessmentCategory,
  AssessmentStatus,
  Course,
  CourseAccent,
  FIELD_LIMITS,
} from '../types.ts';

interface GradesViewProps {
  uid: string;
  termName: string;
  courseStats: CourseComputed[];
  assessments: Assessment[];
  gpaSummary: { gpa: number | null; totalCredits: number; gradedCredits: number };
  selectedCourseId: string | null;
  onSelectCourse: (id: string | null) => void;
  onNotify?: (message: string) => void;
}

const ACCENT_OPTIONS: { value: CourseAccent; label: string }[] = [
  { value: 'indigo', label: 'Cobalt' },
  { value: 'teal', label: 'Teal' },
  { value: 'amber', label: 'Amber' },
  { value: 'rose', label: 'Crimson' },
  { value: 'slate', label: 'Slate' },
];

const CATEGORIES: AssessmentCategory[] = ['Exam', 'Assignment', 'Quiz', 'Project', 'Participation'];

export const GradesView: React.FC<GradesViewProps> = ({
  uid,
  termName,
  courseStats,
  assessments,
  gpaSummary,
  selectedCourseId,
  onSelectCourse,
  onNotify,
}) => {
  const activeCourse = useMemo(() => {
    if (selectedCourseId) {
      return courseStats.find((c) => c.course.id === selectedCourseId) || courseStats[0] || null;
    }
    return courseStats[0] || null;
  }, [courseStats, selectedCourseId]);

  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [courseForm, setCourseForm] = useState({
    code: '',
    title: '',
    term: termName,
    credits: '3',
    instructor: '',
    targetGrade: '90',
    accent: 'indigo' as CourseAccent,
  });

  const [assessmentModalOpen, setAssessmentModalOpen] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState<Assessment | null>(null);
  const [assessmentForm, setAssessmentForm] = useState({
    title: '',
    category: 'Assignment' as AssessmentCategory,
    score: '0',
    maxScore: '100',
    weight: '15',
    dueDate: getTodayISO(),
    status: 'graded' as AssessmentStatus,
  });

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('90');
  const [inlineAssessmentId, setInlineAssessmentId] = useState<string | null>(null);
  const [inlineScore, setInlineScore] = useState('0');
  const [inlineMax, setInlineMax] = useState('100');
  const [inlineStatus, setInlineStatus] = useState<AssessmentStatus>('graded');

  useEffect(() => {
    setEditingTarget(false);
    setInlineAssessmentId(null);
  }, [activeCourse?.course.id]);

  const openNewCourse = () => {
    setEditingCourse(null);
    setCourseForm({
      code: '',
      title: '',
      term: termName,
      credits: '3',
      instructor: '',
      targetGrade: '90',
      accent: 'indigo',
    });
    setCourseModalOpen(true);
  };

  const openEditCourse = (course: Course) => {
    setEditingCourse(course);
    setCourseForm({
      code: course.code,
      title: course.title,
      term: course.term,
      credits: String(course.credits),
      instructor: course.instructor,
      targetGrade: String(course.targetGrade),
      accent: course.accent,
    });
    setCourseModalOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseForm.code.trim() || !courseForm.title.trim()) return;
    setSaving(true);
    try {
      const id = await saveCourse(
        uid,
        {
          code: courseForm.code,
          title: courseForm.title,
          term: courseForm.term || termName,
          credits: Number(courseForm.credits) || 0,
          instructor: courseForm.instructor,
          targetGrade: Number(courseForm.targetGrade) || 90,
          accent: courseForm.accent,
        },
        editingCourse?.id
      );
      onSelectCourse(id);
      setCourseModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourse = async (course: Course) => {
    await deleteCourseWithAssessments(uid, course.id, assessments);
    if (selectedCourseId === course.id) {
      onSelectCourse(null);
    }
  };

  const openNewAssessment = () => {
    setEditingAssessment(null);
    setAssessmentForm({
      title: '',
      category: 'Assignment',
      score: '90',
      maxScore: '100',
      weight: '15',
      dueDate: getTodayISO(),
      status: 'graded',
    });
    setAssessmentModalOpen(true);
  };

  const openEditAssessment = (item: Assessment) => {
    setEditingAssessment(item);
    setAssessmentForm({
      title: item.title,
      category: item.category,
      score: String(item.score),
      maxScore: String(item.maxScore),
      weight: String(item.weight),
      dueDate: item.dueDate,
      status: item.status,
    });
    setAssessmentModalOpen(true);
  };

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCourse || !assessmentForm.title.trim()) return;
    setSaving(true);
    try {
      await saveAssessment(
        uid,
        {
          courseId: activeCourse.course.id,
          title: assessmentForm.title,
          category: assessmentForm.category,
          score: assessmentForm.status === 'pending' ? 0 : Number(assessmentForm.score) || 0,
          maxScore: Number(assessmentForm.maxScore) || 100,
          weight: Number(assessmentForm.weight) || 0,
          dueDate: assessmentForm.dueDate,
          status: assessmentForm.status,
        },
        editingAssessment?.id
      );
      setAssessmentModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTargetInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCourse) return;
    setSaving(true);
    try {
      const nextTarget = Math.min(100, Math.max(0, Number(targetInput) || 0));
      await saveCourse(
        uid,
        {
          code: activeCourse.course.code,
          title: activeCourse.course.title,
          term: activeCourse.course.term,
          credits: activeCourse.course.credits,
          instructor: activeCourse.course.instructor,
          targetGrade: nextTarget,
          accent: activeCourse.course.accent,
        },
        activeCourse.course.id
      );
      setEditingTarget(false);
      onNotify?.(`Target grade updated to ${nextTarget}%.`);
    } finally {
      setSaving(false);
    }
  };

  const startInlineScoreEdit = (a: Assessment) => {
    setInlineAssessmentId(a.id);
    setInlineScore(String(a.score));
    setInlineMax(String(a.maxScore));
    setInlineStatus(a.status);
  };

  const handleSaveInlineScore = async (e: React.FormEvent, a: Assessment) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextMax = Math.min(10000, Math.max(1, Number(inlineMax) || 100));
      const nextScore = inlineStatus === 'pending' ? 0 : Math.min(10000, Math.max(0, Number(inlineScore) || 0));
      await saveAssessment(
        uid,
        {
          courseId: a.courseId,
          title: a.title,
          category: a.category,
          score: nextScore,
          maxScore: nextMax,
          weight: a.weight,
          dueDate: a.dueDate,
          status: inlineStatus,
        },
        a.id
      );
      setInlineAssessmentId(null);
      onNotify?.(`Updated score for ${a.title}.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs font-medium text-slate-500">Term GPA</div>
            <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
              {gpaSummary.gpa !== null ? gpaSummary.gpa.toFixed(2) : '—'}
              <span className="text-xs font-normal text-slate-500 ml-1">/ 4.00</span>
            </div>
          </div>
          <div className="h-9 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
          <div>
            <div className="text-xs font-medium text-slate-500">Enrolled Credits</div>
            <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
              {gpaSummary.totalCredits}
            </div>
          </div>
          <div className="h-9 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
          <div>
            <div className="text-xs font-medium text-slate-500">Courses Tracked</div>
            <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
              {courseStats.length}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-white text-slate-700 border border-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={openNewCourse}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Course
          </button>
        </div>
      </div>

      {courseStats.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900">No courses tracked yet</h3>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            Create your first course manually or upload an Excel (.xlsx / .csv) grade sheet to populate courses and assessments in seconds.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={openNewCourse}
              className="min-h-[44px] px-5 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors"
            >
              Add First Course
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 bg-white text-slate-700 border border-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Upload Excel Sheet
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Course Selector List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Courses</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {courseStats.map((item) => {
                const isSelected = activeCourse?.course.id === item.course.id;
                return (
                  <button
                    key={item.course.id}
                    type="button"
                    onClick={() => onSelectCourse(item.course.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-center justify-between gap-3 min-h-[64px] ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`text-sm font-semibold truncate ${isSelected ? 'text-blue-900' : 'text-slate-900'}`}>
                        {item.course.code}
                      </div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">{item.course.title}</div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                        {item.course.credits} cr · {item.assessments.length} item{item.assessments.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                        {item.currentPercentage !== null ? `${item.currentPercentage.toFixed(1)}%` : '—'}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500">
                        {item.letterGrade}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Course Details & Assessments Table */}
          {activeCourse && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-blue-700">{activeCourse.course.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeCourse.course.term}</span>
                    {activeCourse.course.instructor && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeCourse.course.instructor}</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 mt-1">
                    {activeCourse.course.title}
                  </h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditCourse(activeCourse.course)}
                    aria-label="Edit course"
                    className="min-h-[40px] min-w-[40px] px-3 flex items-center gap-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCourse(activeCourse.course)}
                    aria-label="Delete course"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 border border-slate-200 rounded-lg hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={openNewAssessment}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Grade
                  </button>
                </div>
              </div>

              {/* Course Performance & Target Projection Row */}
              <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-center gap-4 text-slate-600">
                  <span>
                    Current Grade:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {activeCourse.currentPercentage !== null
                        ? `${activeCourse.currentPercentage.toFixed(1)}% (${activeCourse.letterGrade})`
                        : 'No graded items'}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Graded Weight:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {activeCourse.gradedWeight}% / {activeCourse.totalWeight}%
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  {editingTarget ? (
                    <form
                      onSubmit={(e) => void handleSaveTargetInline(e)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingTarget(false);
                      }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span>Target:</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        autoFocus
                        value={targetInput}
                        onChange={(e) => setTargetInput(e.target.value)}
                        className="w-16 min-h-[28px] px-2 text-xs font-mono tabular-nums border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <span>%</span>
                      <button
                        type="submit"
                        disabled={saving}
                        aria-label="Save target grade"
                        className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded bg-blue-700 text-white hover:bg-blue-800"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTarget(false)}
                        aria-label="Cancel target edit"
                        className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTargetInput(String(activeCourse.course.targetGrade));
                        setEditingTarget(true);
                      }}
                      title="Click to edit target grade"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-blue-50 text-slate-600 hover:text-blue-800 transition-colors"
                    >
                      <span>Target:</span>
                      <strong className="font-mono tabular-nums text-slate-900">
                        {activeCourse.course.targetGrade}%
                      </strong>
                      <Edit3 className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {activeCourse.requiredOnRemaining !== null && (
                  <div className="text-xs font-medium text-slate-700 font-mono tabular-nums">
                    {activeCourse.requiredOnRemaining <= 100
                      ? `Need ${Math.max(0, activeCourse.requiredOnRemaining).toFixed(1)}% on remaining ${100 - activeCourse.gradedWeight}% to hit target`
                      : `Target requires ${activeCourse.requiredOnRemaining.toFixed(1)}% on remaining weight`}
                  </div>
                )}
              </div>

              {/* Assessments Table */}
              {activeCourse.assessments.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No exams or assignments logged for {activeCourse.course.code} yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-5">Assessment</th>
                        <th className="py-3 px-3">Date</th>
                        <th className="py-3 px-3 text-right">Weight</th>
                        <th className="py-3 px-3 text-right">Score</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {activeCourse.assessments.map((a) => {
                        const pct = a.status === 'graded' && a.maxScore > 0 ? (a.score / a.maxScore) * 100 : null;
                        return (
                          <tr key={a.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-5">
                              <div className="font-medium text-slate-900">{a.title}</div>
                              <div className="text-xs text-slate-500 mt-0.5">
                                {a.category} · {a.status === 'graded' ? 'Graded' : 'Pending'}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                              {formatShortDate(a.dueDate)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                              {a.weight}%
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {inlineAssessmentId === a.id ? (
                                <form
                                  onSubmit={(e) => void handleSaveInlineScore(e, a)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') setInlineAssessmentId(null);
                                  }}
                                  className="inline-flex items-center justify-end gap-1.5"
                                >
                                  <select
                                    value={inlineStatus}
                                    onChange={(e) => setInlineStatus(e.target.value as AssessmentStatus)}
                                    className="min-h-[30px] px-1.5 text-xs font-sans border border-slate-300 rounded bg-white"
                                  >
                                    <option value="graded">Graded</option>
                                    <option value="pending">Pending</option>
                                  </select>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="10000"
                                    autoFocus
                                    disabled={inlineStatus === 'pending'}
                                    value={inlineScore}
                                    onChange={(e) => setInlineScore(e.target.value)}
                                    className="w-16 min-h-[30px] px-1.5 text-xs text-right border border-slate-300 rounded bg-white disabled:bg-slate-100"
                                  />
                                  <span className="text-slate-400">/</span>
                                  <input
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="10000"
                                    disabled={inlineStatus === 'pending'}
                                    value={inlineMax}
                                    onChange={(e) => setInlineMax(e.target.value)}
                                    className="w-16 min-h-[30px] px-1.5 text-xs text-right border border-slate-300 rounded bg-white disabled:bg-slate-100"
                                  />
                                  <button
                                    type="submit"
                                    disabled={saving}
                                    aria-label="Save score"
                                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded bg-blue-700 text-white hover:bg-blue-800"
                                  >
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInlineAssessmentId(null)}
                                    aria-label="Cancel score edit"
                                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startInlineScoreEdit(a)}
                                  title="Click to edit score inline"
                                  className="inline-flex items-center justify-end gap-1.5 px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                                >
                                  {a.status === 'graded' ? (
                                    <span className="font-semibold text-slate-900">
                                      {a.score}/{a.maxScore}{' '}
                                      <span className="text-xs font-normal text-slate-500">
                                        ({pct !== null ? pct.toFixed(1) : '0'}%)
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="text-xs text-amber-700 font-medium">Pending</span>
                                  )}
                                  <Edit3 className="w-3 h-3 text-slate-400" aria-hidden="true" />
                                </button>
                              )}
                            </td>
                            <td className="py-3 px-5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditAssessment(a)}
                                  aria-label={`Edit ${a.title}`}
                                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteAssessment(uid, a.id)}
                                  aria-label={`Delete ${a.title}`}
                                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Course Add/Edit Modal */}
      {courseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleSaveCourse(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingCourse ? 'Edit Course' : 'Add Course'}
              </h3>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                aria-label="Close modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Course Code</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.COURSE_CODE_MAX}
                  value={courseForm.code}
                  onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })}
                  placeholder="CS 301"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Course Title</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.COURSE_TITLE_MAX}
                value={courseForm.title}
                onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                placeholder="Data Structures & Algorithms"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Term</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.TERM_NAME_MAX}
                  value={courseForm.term}
                  onChange={(e) => setCourseForm({ ...courseForm, term: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Grade (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  required
                  value={courseForm.targetGrade}
                  onChange={(e) => setCourseForm({ ...courseForm, targetGrade: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Instructor</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.INSTRUCTOR_MAX}
                  value={courseForm.instructor}
                  onChange={(e) => setCourseForm({ ...courseForm, instructor: e.target.value })}
                  placeholder="Optional"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Color Label</label>
                <select
                  value={courseForm.accent}
                  onChange={(e) => setCourseForm({ ...courseForm, accent: e.target.value as CourseAccent })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {ACCENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Course'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assessment Add/Edit Modal */}
      {assessmentModalOpen && activeCourse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleSaveAssessment(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingAssessment ? 'Edit Assessment' : `Add Grade — ${activeCourse.course.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setAssessmentModalOpen(false)}
                aria-label="Close modal"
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
                maxLength={FIELD_LIMITS.ASSESSMENT_TITLE_MAX}
                value={assessmentForm.title}
                onChange={(e) => setAssessmentForm({ ...assessmentForm, title: e.target.value })}
                placeholder="Midterm Exam"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={assessmentForm.category}
                  onChange={(e) =>
                    setAssessmentForm({ ...assessmentForm, category: e.target.value as AssessmentCategory })
                  }
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={assessmentForm.status}
                  onChange={(e) =>
                    setAssessmentForm({ ...assessmentForm, status: e.target.value as AssessmentStatus })
                  }
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="graded">Graded</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Score</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="10000"
                  disabled={assessmentForm.status === 'pending'}
                  value={assessmentForm.score}
                  onChange={(e) => setAssessmentForm({ ...assessmentForm, score: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Max Score</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="10000"
                  required
                  value={assessmentForm.maxScore}
                  onChange={(e) => setAssessmentForm({ ...assessmentForm, maxScore: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Weight (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={assessmentForm.weight}
                  onChange={(e) => setAssessmentForm({ ...assessmentForm, weight: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={assessmentForm.dueDate}
                onChange={(e) => setAssessmentForm({ ...assessmentForm, dueDate: e.target.value })}
                className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssessmentModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Assessment'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SheetImportModal
        open={importModalOpen}
        mode="grades"
        defaultTerm={termName}
        onClose={() => setImportModalOpen(false)}
        onImportGrades={async (rows) => {
          const result = await bulkImportGrades(
            uid,
            rows,
            courseStats.map((c) => c.course)
          );
          onNotify?.(
            `Imported ${result.coursesCreated} course${result.coursesCreated === 1 ? '' : 's'} and ${result.assessmentsCreated} grade item${result.assessmentsCreated === 1 ? '' : 's'}.`
          );
        }}
      />
    </div>
  );
};
