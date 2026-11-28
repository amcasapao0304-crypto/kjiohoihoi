export type UserRole = 'student' | 'admin';
export type CourseAccent = 'indigo' | 'teal' | 'amber' | 'rose' | 'slate';
export type AssessmentCategory = 'Exam' | 'Assignment' | 'Quiz' | 'Project' | 'Participation';
export type AssessmentStatus = 'pending' | 'graded';
export type CalendarEventType = 'class' | 'exam' | 'assignment' | 'campus';
export type TuitionCategory = 'Tuition' | 'Housing' | 'Lab & Library' | 'Enrollment' | 'Other';
export type TuitionStatus = 'unpaid' | 'paid';
export type CurrencyCode = 'PHP' | 'USD' | 'EUR' | 'GBP' | 'SGD' | 'AUD' | 'CAD' | 'JPY';

export const SUPPORTED_CURRENCIES: { code: CurrencyCode; label: string; symbol: string }[] = [
  { code: 'PHP', label: 'PHP (₱)', symbol: '₱' },
  { code: 'USD', label: 'USD ($)', symbol: '$' },
  { code: 'EUR', label: 'EUR (€)', symbol: '€' },
  { code: 'GBP', label: 'GBP (£)', symbol: '£' },
  { code: 'SGD', label: 'SGD (S$)', symbol: 'S$' },
  { code: 'AUD', label: 'AUD (A$)', symbol: 'A$' },
  { code: 'CAD', label: 'CAD (C$)', symbol: 'C$' },
  { code: 'JPY', label: 'JPY (¥)', symbol: '¥' },
];

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  studentId: string;
  termName: string;
  gpaScale: number;
  currency: CurrencyCode;
  pushEnabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Course {
  id: string;
  userId: string;
  code: string;
  title: string;
  term: string;
  credits: number;
  instructor: string;
  targetGrade: number;
  accent: CourseAccent;
  createdAt?: string;
  updatedAt?: string;
}

export interface Assessment {
  id: string;
  userId: string;
  courseId: string;
  title: string;
  category: AssessmentCategory;
  score: number;
  maxScore: number;
  weight: number;
  dueDate: string; // YYYY-MM-DD
  status: AssessmentStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface CalendarEvent {
  id: string;
  userId: string;
  courseCode: string;
  title: string;
  eventType: CalendarEventType;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  location: string;
  notes: string;
  reminderMinutes: number;
  completed: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TuitionFee {
  id: string;
  userId: string;
  title: string;
  term: string;
  category: TuitionCategory;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  status: TuitionStatus;
  paidDate: string; // YYYY-MM-DD or ''
  paymentNote: string;
  reminderDaysBefore: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ActiveAlert {
  id: string;
  kind: 'tuition' | 'exam' | 'assignment';
  urgency: 'overdue' | 'due_soon' | 'upcoming';
  title: string;
  subtitle: string;
  dueDate: string;
  amount?: number;
}

export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 100,
  STUDENT_ID_MAX: 32,
  TERM_NAME_MAX: 60,
  COURSE_CODE_MAX: 24,
  COURSE_TITLE_MAX: 120,
  INSTRUCTOR_MAX: 80,
  ASSESSMENT_TITLE_MAX: 120,
  EVENT_TITLE_MAX: 140,
  EVENT_LOCATION_MAX: 100,
  EVENT_NOTES_MAX: 400,
  FEE_TITLE_MAX: 140,
  FEE_NOTE_MAX: 200,
} as const;
