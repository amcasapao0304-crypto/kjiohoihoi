import type { ActiveAlert, Assessment, CalendarEvent, Course, CurrencyCode, TuitionFee } from '../types.ts';

export interface CourseComputed {
  course: Course;
  assessments: Assessment[];
  currentPercentage: number | null;
  letterGrade: string;
  gpaPoints: number | null;
  gradedWeight: number;
  totalWeight: number;
  requiredOnRemaining: number | null;
}

export function percentageToLetter(pct: number): string {
  if (pct >= 93) return 'A';
  if (pct >= 90) return 'A-';
  if (pct >= 87) return 'B+';
  if (pct >= 83) return 'B';
  if (pct >= 80) return 'B-';
  if (pct >= 77) return 'C+';
  if (pct >= 73) return 'C';
  if (pct >= 70) return 'C-';
  if (pct >= 67) return 'D+';
  if (pct >= 63) return 'D';
  if (pct >= 60) return 'D-';
  return 'F';
}

export function percentageToGpa4(pct: number): number {
  if (pct >= 93) return 4.0;
  if (pct >= 90) return 3.7;
  if (pct >= 87) return 3.3;
  if (pct >= 83) return 3.0;
  if (pct >= 80) return 2.7;
  if (pct >= 77) return 2.3;
  if (pct >= 73) return 2.0;
  if (pct >= 70) return 1.7;
  if (pct >= 67) return 1.3;
  if (pct >= 63) return 1.0;
  if (pct >= 60) return 0.7;
  return 0.0;
}

export function computeCourseStats(course: Course, allAssessments: Assessment[]): CourseComputed {
  const assessments = allAssessments
    .filter((a) => a.courseId === course.id)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const totalWeight = assessments.reduce((sum, a) => sum + a.weight, 0);
  const graded = assessments.filter((a) => a.status === 'graded' && a.maxScore > 0);
  const gradedWeight = graded.reduce((sum, a) => sum + a.weight, 0);

  let currentPercentage: number | null = null;
  if (gradedWeight > 0) {
    const weightedEarned = graded.reduce(
      (sum, a) => sum + (a.score / a.maxScore) * 100 * a.weight,
      0
    );
    currentPercentage = weightedEarned / gradedWeight;
  } else if (graded.length > 0) {
    const avg = graded.reduce((sum, a) => sum + (a.score / a.maxScore) * 100, 0) / graded.length;
    currentPercentage = avg;
  }

  let requiredOnRemaining: number | null = null;
  const remainingWeight = Math.max(0, 100 - gradedWeight);
  if (currentPercentage !== null && remainingWeight > 0) {
    const earnedContribution = (currentPercentage * gradedWeight) / 100;
    const neededContribution = course.targetGrade - earnedContribution;
    requiredOnRemaining = (neededContribution / remainingWeight) * 100;
  }

  return {
    course,
    assessments,
    currentPercentage,
    letterGrade: currentPercentage !== null ? percentageToLetter(currentPercentage) : '—',
    gpaPoints: currentPercentage !== null ? percentageToGpa4(currentPercentage) : null,
    gradedWeight,
    totalWeight,
    requiredOnRemaining,
  };
}

export function computeCumulativeGpa(courseStats: CourseComputed[]): {
  gpa: number | null;
  totalCredits: number;
  gradedCredits: number;
} {
  let totalCredits = 0;
  let gradedCredits = 0;
  let qualityPoints = 0;

  for (const item of courseStats) {
    totalCredits += item.course.credits;
    if (item.gpaPoints !== null && item.course.credits > 0) {
      gradedCredits += item.course.credits;
      qualityPoints += item.gpaPoints * item.course.credits;
    }
  }

  return {
    gpa: gradedCredits > 0 ? qualityPoints / gradedCredits : null,
    totalCredits,
    gradedCredits,
  };
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDaysFromToday(isoDate: string): number {
  const today = new Date(`${getTodayISO()}T00:00:00`);
  const target = new Date(`${isoDate}T00:00:00`);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export type DerivedFeeStatus = 'paid' | 'overdue' | 'due_soon' | 'upcoming';

export function deriveTuitionStatus(fee: TuitionFee): DerivedFeeStatus {
  if (fee.status === 'paid') return 'paid';
  const days = diffDaysFromToday(fee.dueDate);
  if (days < 0) return 'overdue';
  if (days <= Math.max(7, fee.reminderDaysBefore)) return 'due_soon';
  return 'upcoming';
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'PHP'): string {
  const locale = currency === 'PHP' ? 'en-PH' : 'en-US';
  const decimals = currency === 'JPY' ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate || isoDate.length !== 10) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatTime12(hhmm: string): string {
  if (!hhmm || !hhmm.includes(':')) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

export function buildActiveAlerts(
  tuitionFees: TuitionFee[],
  events: CalendarEvent[],
  currency: CurrencyCode = 'PHP'
): ActiveAlert[] {
  const alerts: ActiveAlert[] = [];

  for (const fee of tuitionFees) {
    if (fee.status === 'paid') continue;
    const days = diffDaysFromToday(fee.dueDate);
    if (days < 0) {
      alerts.push({
        id: `tuition-${fee.id}`,
        kind: 'tuition',
        urgency: 'overdue',
        title: fee.title,
        subtitle: `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} · ${formatCurrency(fee.amount, currency)}`,
        dueDate: fee.dueDate,
        amount: fee.amount,
      });
    } else if (days <= fee.reminderDaysBefore || days <= 7) {
      alerts.push({
        id: `tuition-${fee.id}`,
        kind: 'tuition',
        urgency: 'due_soon',
        title: fee.title,
        subtitle:
          days === 0
            ? `Due today · ${formatCurrency(fee.amount, currency)}`
            : `Due in ${days} day${days === 1 ? '' : 's'} · ${formatCurrency(fee.amount, currency)}`,
        dueDate: fee.dueDate,
        amount: fee.amount,
      });
    }
  }

  for (const ev of events) {
    if (ev.completed) continue;
    if (ev.eventType !== 'exam' && ev.eventType !== 'assignment') continue;
    const days = diffDaysFromToday(ev.date);
    if (days >= 0 && days <= 3) {
      alerts.push({
        id: `event-${ev.id}`,
        kind: ev.eventType,
        urgency: days === 0 ? 'due_soon' : 'upcoming',
        title: ev.title,
        subtitle:
          days === 0
            ? `Today at ${formatTime12(ev.startTime)}${ev.courseCode ? ` · ${ev.courseCode}` : ''}`
            : `In ${days} day${days === 1 ? '' : 's'}${ev.courseCode ? ` · ${ev.courseCode}` : ''}`,
        dueDate: ev.date,
      });
    }
  }

  return alerts.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
