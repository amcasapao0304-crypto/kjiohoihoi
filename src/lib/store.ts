import type { User } from '@supabase/supabase-js';
import {
  Assessment,
  AssessmentCategory,
  AssessmentStatus,
  CalendarEvent,
  CalendarEventType,
  Course,
  CourseAccent,
  CurrencyCode,
  FIELD_LIMITS,
  SUPPORTED_CURRENCIES,
  TuitionFee,
  UserProfile,
  UserRole,
} from '../types.ts';
import { getTodayISO } from './academics.ts';
import {
  CachedSnapshot,
  enqueueOutboxMutation,
  listOutboxMutations,
  OutboxTable,
  readCachedSnapshot,
  removeOutboxMutation,
  writeCachedSnapshot,
} from './offlineCache.ts';
import { isSchemaMissingError } from './schemaSetup.ts';
import { supabase } from './supabase.ts';

function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const VALID_CURRENCY_SET = new Set<string>(SUPPORTED_CURRENCIES.map((c) => c.code));

function normalizeCurrency(val: unknown): CurrencyCode {
  const code = String(val || 'PHP').toUpperCase();
  return (VALID_CURRENCY_SET.has(code) ? code : 'PHP') as CurrencyCode;
}

// --- Row Mappers ---
function mapProfile(row: Record<string, unknown>): UserProfile {
  return {
    uid: String(row.id),
    email: String(row.email || ''),
    displayName: String(row.display_name || 'Student'),
    role: (row.role === 'admin' ? 'admin' : 'student') as UserRole,
    studentId: String(row.student_id || ''),
    termName: String(row.term_name || 'Fall 2026'),
    gpaScale: Number(row.gpa_scale ?? 4.0),
    currency: normalizeCurrency(row.currency),
    pushEnabled: Boolean(row.push_enabled),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapCourse(row: Record<string, unknown>): Course {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    code: String(row.code),
    title: String(row.title),
    term: String(row.term),
    credits: Number(row.credits),
    instructor: String(row.instructor || ''),
    targetGrade: Number(row.target_grade ?? 90),
    accent: (row.accent as Course['accent']) || 'indigo',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapAssessment(row: Record<string, unknown>): Assessment {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    courseId: String(row.course_id),
    title: String(row.title),
    category: row.category as Assessment['category'],
    score: Number(row.score ?? 0),
    maxScore: Number(row.max_score ?? 100),
    weight: Number(row.weight ?? 0),
    dueDate: String(row.due_date),
    status: row.status as Assessment['status'],
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapEvent(row: Record<string, unknown>): CalendarEvent {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    courseCode: String(row.course_code || ''),
    title: String(row.title),
    eventType: row.event_type as CalendarEvent['eventType'],
    date: String(row.date),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    location: String(row.location || ''),
    notes: String(row.notes || ''),
    reminderMinutes: Number(row.reminder_minutes ?? 30),
    completed: Boolean(row.completed),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapTuition(row: Record<string, unknown>): TuitionFee {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    term: String(row.term),
    category: row.category as TuitionFee['category'],
    amount: Number(row.amount ?? 0),
    dueDate: String(row.due_date),
    status: row.status as TuitionFee['status'],
    paidDate: String(row.paid_date || ''),
    paymentNote: String(row.payment_note || ''),
    reminderDaysBefore: Number(row.reminder_days_before ?? 7),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

// --- In-memory Snapshot & Sync Engine ---
export interface SubscriptionCallbacks {
  onProfile: (profile: UserProfile | null) => void;
  onCourses: (courses: Course[]) => void;
  onAssessments: (assessments: Assessment[]) => void;
  onEvents: (events: CalendarEvent[]) => void;
  onTuition: (tuition: TuitionFee[]) => void;
  onSyncMeta: (hasPendingWrites: boolean, fromCache: boolean) => void;
  onSchemaMissing?: (message: string | null) => void;
  onError?: (message: string) => void;
}

const activeSnapshots = new Map<string, CachedSnapshot>();
const activeCallbacks = new Map<string, SubscriptionCallbacks>();
const pendingSchemaWarningByUid = new Map<string, string>();

function emitSnapshot(uid: string, pendingWrites: boolean, fromCache: boolean): void {
  const snap = activeSnapshots.get(uid);
  const cb = activeCallbacks.get(uid);
  if (!snap || !cb) return;
  cb.onProfile(snap.profile);
  cb.onCourses([...snap.courses].sort((a, b) => a.code.localeCompare(b.code)));
  cb.onAssessments([...snap.assessments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
  cb.onEvents(
    [...snap.events].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
  );
  cb.onTuition([...snap.tuition].sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
  cb.onSyncMeta(pendingWrites, fromCache);
}

function getOrInitSnapshot(uid: string): CachedSnapshot {
  let snap = activeSnapshots.get(uid);
  if (!snap) {
    snap = {
      uid,
      profile: null,
      courses: [],
      assessments: [],
      events: [],
      tuition: [],
      updatedAt: Date.now(),
    };
    activeSnapshots.set(uid, snap);
  }
  return snap;
}

async function persistSnapshot(uid: string, pendingWrites: boolean): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  snap.updatedAt = Date.now();
  emitSnapshot(uid, pendingWrites, !navigator.onLine);
  await writeCachedSnapshot(snap);
}

function isNetworkFailure(err: unknown): boolean {
  if (!navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message || err);
  return /network|fetch|failed to fetch|load failed|timeout/i.test(msg);
}

function notifySchemaMissing(uid: string, message: string | null): void {
  if (message) {
    pendingSchemaWarningByUid.set(uid, message);
  } else {
    pendingSchemaWarningByUid.delete(uid);
  }
  activeCallbacks.get(uid)?.onSchemaMissing?.(message);
}

async function applyRemoteOrQueue(
  uid: string,
  table: OutboxTable,
  op: 'upsert' | 'delete',
  recordId: string,
  payload?: Record<string, unknown>
): Promise<void> {
  if (!supabase || !navigator.onLine) {
    await enqueueOutboxMutation({ uid, table, op, recordId, payload });
    await persistSnapshot(uid, true);
    return;
  }

  try {
    if (op === 'upsert' && payload) {
      const { error } = await supabase.from(table).upsert(payload, { onConflict: 'id' });
      if (error) {
        if (isNetworkFailure(error)) {
          await enqueueOutboxMutation({ uid, table, op, recordId, payload });
          await persistSnapshot(uid, true);
          return;
        }
        if (isSchemaMissingError(error)) {
          await enqueueOutboxMutation({ uid, table, op, recordId, payload });
          await persistSnapshot(uid, true);
          notifySchemaMissing(uid, error.message);
          return;
        }
        throw new Error(error.message);
      }
    } else if (op === 'delete') {
      const { error } = await supabase.from(table).delete().eq('id', recordId);
      if (error) {
        if (isNetworkFailure(error)) {
          await enqueueOutboxMutation({ uid, table, op, recordId });
          await persistSnapshot(uid, true);
          return;
        }
        if (isSchemaMissingError(error)) {
          await enqueueOutboxMutation({ uid, table, op, recordId });
          await persistSnapshot(uid, true);
          notifySchemaMissing(uid, error.message);
          return;
        }
        throw new Error(error.message);
      }
    }
    const remaining = await listOutboxMutations(uid);
    await persistSnapshot(uid, remaining.length > 0);
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueOutboxMutation({ uid, table, op, recordId, payload });
      await persistSnapshot(uid, true);
      return;
    }
    if (isSchemaMissingError(err)) {
      const msg = err instanceof Error ? err.message : String(err);
      await enqueueOutboxMutation({ uid, table, op, recordId, payload });
      await persistSnapshot(uid, true);
      notifySchemaMissing(uid, msg);
      return;
    }
    throw err;
  }
}

export async function flushOutbox(uid: string): Promise<{ schemaError?: string }> {
  if (!supabase || !navigator.onLine) return {};
  const pending = await listOutboxMutations(uid);
  if (pending.length === 0) return {};

  for (const item of pending) {
    try {
      if (item.op === 'upsert' && item.payload) {
        const { error } = await supabase.from(item.table).upsert(item.payload, { onConflict: 'id' });
        if (error) {
          if (isNetworkFailure(error)) return {};
          if (isSchemaMissingError(error)) {
            notifySchemaMissing(uid, error.message);
            return { schemaError: error.message };
          }
          throw new Error(error.message);
        }
      } else if (item.op === 'delete') {
        const { error } = await supabase.from(item.table).delete().eq('id', item.recordId);
        if (error) {
          if (isNetworkFailure(error)) return {};
          if (isSchemaMissingError(error)) {
            notifySchemaMissing(uid, error.message);
            return { schemaError: error.message };
          }
          throw new Error(error.message);
        }
      }
      if (item.id !== undefined) {
        await removeOutboxMutation(item.id);
      }
    } catch (err) {
      if (isNetworkFailure(err)) return {};
      if (isSchemaMissingError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        notifySchemaMissing(uid, msg);
        return { schemaError: msg };
      }
      throw err;
    }
  }
  return {};
}

export async function fetchFromSupabase(uid: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !navigator.onLine) return { ok: false };

  const flushRes = await flushOutbox(uid);

  const [profRes, coursesRes, assessRes, eventsRes, tuitionRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
    supabase.from('courses').select('*').eq('user_id', uid),
    supabase.from('assessments').select('*').eq('user_id', uid),
    supabase.from('calendar_events').select('*').eq('user_id', uid),
    supabase.from('tuition_fees').select('*').eq('user_id', uid),
  ]);

  const errors = [
    profRes.error,
    coursesRes.error,
    assessRes.error,
    eventsRes.error,
    tuitionRes.error,
  ].filter((e): e is NonNullable<typeof e> => Boolean(e));

  if (errors.some((e) => isNetworkFailure(e))) {
    return { ok: false };
  }

  const remaining = await listOutboxMutations(uid);
  const pendingTables = new Set<OutboxTable>(remaining.map((m) => m.table));
  const snap = getOrInitSnapshot(uid);

  if (!profRes.error && profRes.data && !pendingTables.has('profiles')) {
    snap.profile = mapProfile(profRes.data as Record<string, unknown>);
  }
  if (!coursesRes.error && !pendingTables.has('courses')) {
    snap.courses = (coursesRes.data || []).map((r) => mapCourse(r as Record<string, unknown>));
  }
  if (!assessRes.error && !pendingTables.has('assessments')) {
    snap.assessments = (assessRes.data || []).map((r) => mapAssessment(r as Record<string, unknown>));
  }
  if (!eventsRes.error && !pendingTables.has('calendar_events')) {
    snap.events = (eventsRes.data || []).map((r) => mapEvent(r as Record<string, unknown>));
  }
  if (!tuitionRes.error && !pendingTables.has('tuition_fees')) {
    snap.tuition = (tuitionRes.data || []).map((r) => mapTuition(r as Record<string, unknown>));
  }

  await writeCachedSnapshot(snap);
  emitSnapshot(uid, remaining.length > 0, false);

  const schemaErr = errors.find((e) => isSchemaMissingError(e));
  if (schemaErr) {
    notifySchemaMissing(uid, schemaErr.message);
    return { ok: false, error: schemaErr.message };
  }
  if (flushRes.schemaError) {
    notifySchemaMissing(uid, flushRes.schemaError);
    return { ok: false, error: flushRes.schemaError };
  }

  const otherErr = errors[0];
  if (otherErr) {
    activeCallbacks.get(uid)?.onError?.(otherErr.message);
    return { ok: false, error: otherErr.message };
  }

  notifySchemaMissing(uid, null);
  return { ok: true };
}

export async function retryCloudSync(uid: string): Promise<{ ok: boolean; error?: string }> {
  return fetchFromSupabase(uid);
}

function buildFallbackProfile(user: User, inferredRole: UserRole, now: string): UserProfile {
  return {
    uid: user.id,
    email: clampString(user.email || 'student@school.edu', 200),
    displayName: clampString(
      (user.user_metadata?.full_name as string) ||
        (user.user_metadata?.name as string) ||
        user.email?.split('@')[0] ||
        'Student',
      FIELD_LIMITS.DISPLAY_NAME_MAX
    ),
    role: inferredRole,
    studentId: '',
    termName: 'Fall 2026',
    gpaScale: 4.0,
    currency: 'PHP',
    pushEnabled: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = user.id;
  const snap = getOrInitSnapshot(uid);
  const now = new Date().toISOString();
  const inferredRole: UserRole =
    user.email?.toLowerCase() === 'phlmtodispatch@gmail.com' ? 'admin' : 'student';

  if (!supabase) return;

  if (!navigator.onLine) {
    if (!snap.profile) {
      snap.profile = buildFallbackProfile(user, inferredRole, now);
      await writeCachedSnapshot(snap);
    }
    return;
  }

  const { data: existing, error: selErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  if (selErr) {
    if (isNetworkFailure(selErr)) return;
    if (isSchemaMissingError(selErr)) {
      if (!snap.profile) {
        snap.profile = buildFallbackProfile(user, inferredRole, now);
        await writeCachedSnapshot(snap);
      }
      notifySchemaMissing(uid, selErr.message);
      return;
    }
    throw new Error(selErr.message);
  }

  if (existing) {
    snap.profile = mapProfile(existing as Record<string, unknown>);
    await writeCachedSnapshot(snap);
    return;
  }

  const displayName = clampString(
    (user.user_metadata?.full_name as string) ||
      (user.user_metadata?.name as string) ||
      user.email?.split('@')[0] ||
      'Student',
    FIELD_LIMITS.DISPLAY_NAME_MAX
  );

  const row = {
    id: uid,
    email: clampString(user.email || 'student@school.edu', 200),
    display_name: displayName,
    role: inferredRole,
    student_id: '',
    term_name: 'Fall 2026',
    gpa_scale: 4.0,
    currency: 'PHP',
    push_enabled: false,
    created_at: now,
    updated_at: now,
  };

  const { data: inserted, error: insErr } = await supabase
    .from('profiles')
    .upsert(row, { onConflict: 'id' })
    .select('*')
    .single();
  if (insErr) {
    if (isNetworkFailure(insErr)) return;
    if (isSchemaMissingError(insErr)) {
      if (!snap.profile) {
        snap.profile = buildFallbackProfile(user, inferredRole, now);
        await writeCachedSnapshot(snap);
      }
      await enqueueOutboxMutation({ uid, table: 'profiles', op: 'upsert', recordId: uid, payload: row });
      notifySchemaMissing(uid, insErr.message);
      return;
    }
    throw new Error(insErr.message);
  }
  snap.profile = mapProfile((inserted as Record<string, unknown>) || row);
  await writeCachedSnapshot(snap);
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<
    Pick<UserProfile, 'displayName' | 'studentId' | 'termName' | 'gpaScale' | 'currency' | 'pushEnabled'>
  >
): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  const now = new Date().toISOString();
  const current = snap.profile || {
    uid,
    email: 'student@school.edu',
    displayName: 'Student',
    role: 'student' as UserRole,
    studentId: '',
    termName: 'Fall 2026',
    gpaScale: 4.0,
    currency: 'PHP' as CurrencyCode,
    pushEnabled: false,
  };

  const nextProfile: UserProfile = {
    ...current,
    displayName:
      updates.displayName !== undefined
        ? clampString(updates.displayName || 'Student', FIELD_LIMITS.DISPLAY_NAME_MAX)
        : current.displayName,
    studentId:
      updates.studentId !== undefined
        ? clampString(updates.studentId, FIELD_LIMITS.STUDENT_ID_MAX)
        : current.studentId,
    termName:
      updates.termName !== undefined
        ? clampString(updates.termName || 'Fall 2026', FIELD_LIMITS.TERM_NAME_MAX)
        : current.termName,
    gpaScale: updates.gpaScale !== undefined ? updates.gpaScale : current.gpaScale,
    currency: updates.currency !== undefined ? normalizeCurrency(updates.currency) : current.currency,
    pushEnabled: updates.pushEnabled !== undefined ? updates.pushEnabled : current.pushEnabled,
    updatedAt: now,
  };

  snap.profile = nextProfile;

  await applyRemoteOrQueue(uid, 'profiles', 'upsert', uid, {
    id: uid,
    email: nextProfile.email,
    display_name: nextProfile.displayName,
    student_id: nextProfile.studentId,
    term_name: nextProfile.termName,
    gpa_scale: nextProfile.gpaScale,
    currency: nextProfile.currency,
    push_enabled: nextProfile.pushEnabled,
    updated_at: now,
  });
}

export function subscribeUserData(uid: string, cb: SubscriptionCallbacks): () => void {
  activeCallbacks.set(uid, cb);

  const pendingWarn = pendingSchemaWarningByUid.get(uid);
  if (pendingWarn) {
    cb.onSchemaMissing?.(pendingWarn);
  }

  let disposed = false;

  void readCachedSnapshot(uid).then(async (cached) => {
    if (disposed) return;
    if (cached) {
      activeSnapshots.set(uid, cached);
      const pending = await listOutboxMutations(uid);
      emitSnapshot(uid, pending.length > 0, true);
    }
    await fetchFromSupabase(uid);
  });

  const handleOnline = () => {
    void fetchFromSupabase(uid);
  };
  window.addEventListener('online', handleOnline);

  const channel = supabase
    ? supabase
        .channel(`scholarledger-${uid}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
          () => void fetchFromSupabase(uid)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'courses', filter: `user_id=eq.${uid}` },
          () => void fetchFromSupabase(uid)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'assessments', filter: `user_id=eq.${uid}` },
          () => void fetchFromSupabase(uid)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'calendar_events', filter: `user_id=eq.${uid}` },
          () => void fetchFromSupabase(uid)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tuition_fees', filter: `user_id=eq.${uid}` },
          () => void fetchFromSupabase(uid)
        )
        .subscribe()
    : null;

  return () => {
    disposed = true;
    activeCallbacks.delete(uid);
    window.removeEventListener('online', handleOnline);
    if (channel && supabase) {
      void supabase.removeChannel(channel);
    }
  };
}

// --- Admin Directory Queries & Actions ---
export interface AdminDirectoryData {
  profiles: UserProfile[];
  courses: Course[];
  assessments: Assessment[];
  events: CalendarEvent[];
  tuition: TuitionFee[];
}

export async function fetchAdminDirectoryData(): Promise<AdminDirectoryData> {
  if (!supabase) {
    return { profiles: [], courses: [], assessments: [], events: [], tuition: [] };
  }

  const [profRes, coursesRes, assessRes, eventsRes, tuitionRes] = await Promise.all([
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    supabase.from('courses').select('*').order('code', { ascending: true }),
    supabase.from('assessments').select('*').order('due_date', { ascending: true }),
    supabase.from('calendar_events').select('*').order('date', { ascending: true }),
    supabase.from('tuition_fees').select('*').order('due_date', { ascending: true }),
  ]);

  const err =
    profRes.error || coursesRes.error || assessRes.error || eventsRes.error || tuitionRes.error;
  if (err) {
    throw new Error(err.message);
  }

  return {
    profiles: (profRes.data || []).map((r) => mapProfile(r as Record<string, unknown>)),
    courses: (coursesRes.data || []).map((r) => mapCourse(r as Record<string, unknown>)),
    assessments: (assessRes.data || []).map((r) => mapAssessment(r as Record<string, unknown>)),
    events: (eventsRes.data || []).map((r) => mapEvent(r as Record<string, unknown>)),
    tuition: (tuitionRes.data || []).map((r) => mapTuition(r as Record<string, unknown>)),
  };
}

export async function adminUpdateStudentProfile(
  targetUid: string,
  updates: { displayName?: string; studentId?: string; termName?: string; role?: UserRole }
): Promise<void> {
  if (!supabase) return;
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (updates.displayName !== undefined) {
    payload.display_name = clampString(updates.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX);
  }
  if (updates.studentId !== undefined) {
    payload.student_id = clampString(updates.studentId, FIELD_LIMITS.STUDENT_ID_MAX);
  }
  if (updates.termName !== undefined) {
    payload.term_name = clampString(updates.termName, FIELD_LIMITS.TERM_NAME_MAX);
  }
  if (updates.role !== undefined) {
    payload.role = updates.role;
  }

  const { error } = await supabase.from('profiles').update(payload).eq('id', targetUid);
  if (error) throw new Error(error.message);
}

export async function adminBroadcastCalendarEvent(
  studentUids: string[],
  input: Omit<CalendarEvent, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  if (!supabase || studentUids.length === 0) return;
  const now = new Date().toISOString();
  const rows = studentUids.map((uid) => ({
    id: generateUUID(),
    user_id: uid,
    course_code: clampString(input.courseCode, FIELD_LIMITS.COURSE_CODE_MAX),
    title: clampString(input.title, FIELD_LIMITS.EVENT_TITLE_MAX),
    event_type: input.eventType,
    date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    location: clampString(input.location, FIELD_LIMITS.EVENT_LOCATION_MAX),
    notes: clampString(input.notes, FIELD_LIMITS.EVENT_NOTES_MAX),
    reminder_minutes: Math.min(10080, Math.max(0, Number(input.reminderMinutes) || 0)),
    completed: false,
    created_at: now,
    updated_at: now,
  }));

  const { error } = await supabase.from('calendar_events').insert(rows);
  if (error) throw new Error(error.message);
}

// --- Course CRUD ---
export async function saveCourse(
  uid: string,
  input: Omit<Course, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const snap = getOrInitSnapshot(uid);
  const id = existingId || generateUUID();
  const now = new Date().toISOString();

  const course: Course = {
    id,
    userId: uid,
    code: clampString(input.code, FIELD_LIMITS.COURSE_CODE_MAX),
    title: clampString(input.title, FIELD_LIMITS.COURSE_TITLE_MAX),
    term: clampString(input.term, FIELD_LIMITS.TERM_NAME_MAX),
    credits: Math.min(30, Math.max(0, Number(input.credits) || 0)),
    instructor: clampString(input.instructor, FIELD_LIMITS.INSTRUCTOR_MAX),
    targetGrade: Math.min(100, Math.max(0, Number(input.targetGrade) || 90)),
    accent: input.accent,
    createdAt: existingId ? snap.courses.find((c) => c.id === existingId)?.createdAt || now : now,
    updatedAt: now,
  };

  snap.courses = existingId
    ? snap.courses.map((c) => (c.id === id ? course : c))
    : [...snap.courses, course];

  await applyRemoteOrQueue(uid, 'courses', 'upsert', id, {
    id,
    user_id: uid,
    code: course.code,
    title: course.title,
    term: course.term,
    credits: course.credits,
    instructor: course.instructor,
    target_grade: course.targetGrade,
    accent: course.accent,
    updated_at: now,
  });

  return id;
}

export async function deleteCourseWithAssessments(
  uid: string,
  courseId: string,
  assessments: Assessment[]
): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  const childIds = assessments.filter((a) => a.courseId === courseId).map((a) => a.id);

  snap.assessments = snap.assessments.filter((a) => a.courseId !== courseId);
  snap.courses = snap.courses.filter((c) => c.id !== courseId);

  for (const childId of childIds) {
    await applyRemoteOrQueue(uid, 'assessments', 'delete', childId);
  }
  await applyRemoteOrQueue(uid, 'courses', 'delete', courseId);
}

// --- Assessment CRUD ---
export async function saveAssessment(
  uid: string,
  input: Omit<Assessment, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const snap = getOrInitSnapshot(uid);
  const id = existingId || generateUUID();
  const now = new Date().toISOString();
  const maxScore = Math.min(10000, Math.max(1, Number(input.maxScore) || 100));
  const score = Math.min(10000, Math.max(0, Number(input.score) || 0));
  const weight = Math.min(100, Math.max(0, Number(input.weight) || 0));

  const assessment: Assessment = {
    id,
    userId: uid,
    courseId: input.courseId,
    title: clampString(input.title, FIELD_LIMITS.ASSESSMENT_TITLE_MAX),
    category: input.category,
    score,
    maxScore,
    weight,
    dueDate: input.dueDate,
    status: input.status,
    createdAt: existingId
      ? snap.assessments.find((a) => a.id === existingId)?.createdAt || now
      : now,
    updatedAt: now,
  };

  snap.assessments = existingId
    ? snap.assessments.map((a) => (a.id === id ? assessment : a))
    : [...snap.assessments, assessment];

  await applyRemoteOrQueue(uid, 'assessments', 'upsert', id, {
    id,
    user_id: uid,
    course_id: assessment.courseId,
    title: assessment.title,
    category: assessment.category,
    score: assessment.score,
    max_score: assessment.maxScore,
    weight: assessment.weight,
    due_date: assessment.dueDate,
    status: assessment.status,
    updated_at: now,
  });

  return id;
}

export async function deleteAssessment(uid: string, assessmentId: string): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  snap.assessments = snap.assessments.filter((a) => a.id !== assessmentId);
  await applyRemoteOrQueue(uid, 'assessments', 'delete', assessmentId);
}

// --- Calendar Event CRUD ---
export async function saveCalendarEvent(
  uid: string,
  input: Omit<CalendarEvent, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const snap = getOrInitSnapshot(uid);
  const id = existingId || generateUUID();
  const now = new Date().toISOString();

  const ev: CalendarEvent = {
    id,
    userId: uid,
    courseCode: clampString(input.courseCode, FIELD_LIMITS.COURSE_CODE_MAX),
    title: clampString(input.title, FIELD_LIMITS.EVENT_TITLE_MAX),
    eventType: input.eventType,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    location: clampString(input.location, FIELD_LIMITS.EVENT_LOCATION_MAX),
    notes: clampString(input.notes, FIELD_LIMITS.EVENT_NOTES_MAX),
    reminderMinutes: Math.min(10080, Math.max(0, Number(input.reminderMinutes) || 0)),
    completed: Boolean(input.completed),
    createdAt: existingId ? snap.events.find((e) => e.id === existingId)?.createdAt || now : now,
    updatedAt: now,
  };

  snap.events = existingId
    ? snap.events.map((e) => (e.id === id ? ev : e))
    : [...snap.events, ev];

  await applyRemoteOrQueue(uid, 'calendar_events', 'upsert', id, {
    id,
    user_id: uid,
    course_code: ev.courseCode,
    title: ev.title,
    event_type: ev.eventType,
    date: ev.date,
    start_time: ev.startTime,
    end_time: ev.endTime,
    location: ev.location,
    notes: ev.notes,
    reminder_minutes: ev.reminderMinutes,
    completed: ev.completed,
    updated_at: now,
  });

  return id;
}

export async function toggleEventCompleted(
  uid: string,
  eventId: string,
  completed: boolean
): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  const existing = snap.events.find((e) => e.id === eventId);
  if (!existing) return;
  const now = new Date().toISOString();
  const updated: CalendarEvent = { ...existing, completed, updatedAt: now };
  snap.events = snap.events.map((e) => (e.id === eventId ? updated : e));

  await applyRemoteOrQueue(uid, 'calendar_events', 'upsert', eventId, {
    id: eventId,
    user_id: uid,
    course_code: updated.courseCode,
    title: updated.title,
    event_type: updated.eventType,
    date: updated.date,
    start_time: updated.startTime,
    end_time: updated.endTime,
    location: updated.location,
    notes: updated.notes,
    reminder_minutes: updated.reminderMinutes,
    completed: updated.completed,
    updated_at: now,
  });
}

export async function deleteCalendarEvent(uid: string, eventId: string): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  snap.events = snap.events.filter((e) => e.id !== eventId);
  await applyRemoteOrQueue(uid, 'calendar_events', 'delete', eventId);
}

// --- Tuition Fee CRUD ---
export async function saveTuitionFee(
  uid: string,
  input: Omit<TuitionFee, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const snap = getOrInitSnapshot(uid);
  const id = existingId || generateUUID();
  const now = new Date().toISOString();
  const amount = Math.min(1000000, Math.max(0, Number(input.amount) || 0));
  const reminderDaysBefore = Math.min(60, Math.max(0, Number(input.reminderDaysBefore) || 0));

  const existing = existingId ? snap.tuition.find((f) => f.id === existingId) : undefined;
  const fee: TuitionFee = {
    id,
    userId: uid,
    title: clampString(input.title, FIELD_LIMITS.FEE_TITLE_MAX),
    term: clampString(input.term, FIELD_LIMITS.TERM_NAME_MAX),
    category: input.category,
    amount,
    dueDate: input.dueDate,
    status: existing ? existing.status : 'unpaid',
    paidDate: existing ? existing.paidDate : '',
    paymentNote: clampString(input.paymentNote, FIELD_LIMITS.FEE_NOTE_MAX),
    reminderDaysBefore,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  snap.tuition = existingId
    ? snap.tuition.map((f) => (f.id === id ? fee : f))
    : [...snap.tuition, fee];

  await applyRemoteOrQueue(uid, 'tuition_fees', 'upsert', id, {
    id,
    user_id: uid,
    title: fee.title,
    term: fee.term,
    category: fee.category,
    amount: fee.amount,
    due_date: fee.dueDate,
    status: fee.status,
    paid_date: fee.paidDate,
    payment_note: fee.paymentNote,
    reminder_days_before: fee.reminderDaysBefore,
    updated_at: now,
  });

  return id;
}

export async function markTuitionPaid(
  uid: string,
  feeId: string,
  paymentNote: string
): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  const existing = snap.tuition.find((f) => f.id === feeId);
  if (!existing) return;
  const now = new Date().toISOString();
  const paidDate = getTodayISO();
  const note = clampString(paymentNote, FIELD_LIMITS.FEE_NOTE_MAX);

  const updated: TuitionFee = {
    ...existing,
    status: 'paid',
    paidDate,
    paymentNote: note,
    updatedAt: now,
  };

  snap.tuition = snap.tuition.map((f) => (f.id === feeId ? updated : f));

  await applyRemoteOrQueue(uid, 'tuition_fees', 'upsert', feeId, {
    id: feeId,
    user_id: uid,
    title: updated.title,
    term: updated.term,
    category: updated.category,
    amount: updated.amount,
    due_date: updated.dueDate,
    status: 'paid',
    paid_date: paidDate,
    payment_note: note,
    reminder_days_before: updated.reminderDaysBefore,
    updated_at: now,
  });
}

export async function deleteTuitionFee(uid: string, feeId: string): Promise<void> {
  const snap = getOrInitSnapshot(uid);
  snap.tuition = snap.tuition.filter((f) => f.id !== feeId);
  await applyRemoteOrQueue(uid, 'tuition_fees', 'delete', feeId);
}

// --- Bulk Spreadsheet Imports ---
export interface ImportedGradeRow {
  courseCode: string;
  courseTitle: string;
  term: string;
  credits: number;
  instructor: string;
  targetGrade: number;
  accent: CourseAccent;
  assessmentTitle?: string;
  category: AssessmentCategory;
  score: number;
  maxScore: number;
  weight: number;
  dueDate: string;
  status: AssessmentStatus;
}

export interface ImportedCalendarRow {
  title: string;
  courseCode: string;
  eventType: CalendarEventType;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  notes: string;
  reminderMinutes: number;
}

export async function bulkImportGrades(
  uid: string,
  rows: ImportedGradeRow[],
  knownCourses?: Course[]
): Promise<{ coursesCreated: number; assessmentsCreated: number }> {
  const snap = getOrInitSnapshot(uid);
  const existingPool = knownCourses && knownCourses.length > 0 ? knownCourses : snap.courses;
  const courseMap = new Map<string, Course>();

  for (const c of existingPool) {
    courseMap.set(`${c.code.trim().toLowerCase()}::${c.term.trim().toLowerCase()}`, c);
  }

  let coursesCreated = 0;
  let assessmentsCreated = 0;

  for (const row of rows) {
    const codeKey = row.courseCode.trim().toLowerCase();
    const termKey = row.term.trim().toLowerCase();
    const key = `${codeKey}::${termKey}`;
    if (!codeKey) continue;
    let course = courseMap.get(key);
    if (!course) {
      const id = await saveCourse(uid, {
        code: row.courseCode,
        title: row.courseTitle || row.courseCode,
        term: row.term,
        credits: row.credits,
        instructor: row.instructor,
        targetGrade: row.targetGrade,
        accent: row.accent,
      });
      course = {
        id,
        userId: uid,
        code: clampString(row.courseCode, FIELD_LIMITS.COURSE_CODE_MAX),
        title: clampString(row.courseTitle || row.courseCode, FIELD_LIMITS.COURSE_TITLE_MAX),
        term: clampString(row.term, FIELD_LIMITS.TERM_NAME_MAX),
        credits: row.credits,
        instructor: clampString(row.instructor, FIELD_LIMITS.INSTRUCTOR_MAX),
        targetGrade: row.targetGrade,
        accent: row.accent,
      };
      courseMap.set(key, course);
      coursesCreated += 1;
    }

    if (row.assessmentTitle && row.assessmentTitle.trim().length > 0) {
      await saveAssessment(uid, {
        courseId: course.id,
        title: row.assessmentTitle,
        category: row.category,
        score: row.status === 'pending' ? 0 : row.score,
        maxScore: row.maxScore,
        weight: row.weight,
        dueDate: row.dueDate,
        status: row.status,
      });
      assessmentsCreated += 1;
    }
  }

  return { coursesCreated, assessmentsCreated };
}

export async function bulkImportCalendarEvents(
  uid: string,
  rows: ImportedCalendarRow[]
): Promise<number> {
  let created = 0;
  for (const row of rows) {
    if (!row.title.trim()) continue;
    await saveCalendarEvent(uid, {
      title: row.title,
      courseCode: row.courseCode,
      eventType: row.eventType,
      date: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
      location: row.location,
      notes: row.notes,
      reminderMinutes: row.reminderMinutes,
      completed: false,
    });
    created += 1;
  }
  return created;
}

// --- Sample Data Seeder ---
export async function seedSampleSemester(uid: string, termName = 'Fall 2026'): Promise<void> {
  const today = getTodayISO();
  const csId = generateUUID();
  const mathId = generateUUID();
  const econId = generateUUID();

  await saveCourse(
    uid,
    {
      code: 'CS 301',
      title: 'Data Structures & Algorithms',
      term: termName,
      credits: 4,
      instructor: 'Dr. Elena Alvarez',
      targetGrade: 92,
      accent: 'indigo',
    },
    csId
  );
  await saveCourse(
    uid,
    {
      code: 'MATH 240',
      title: 'Linear Algebra & Differential Eq.',
      term: termName,
      credits: 3,
      instructor: 'Prof. Marcus Chen',
      targetGrade: 88,
      accent: 'teal',
    },
    mathId
  );
  await saveCourse(
    uid,
    {
      code: 'ECON 205',
      title: 'Macroeconomic Policy',
      term: termName,
      credits: 3,
      instructor: 'Dr. Hannah Brooks',
      targetGrade: 90,
      accent: 'amber',
    },
    econId
  );

  const sampleAssessments: Omit<Assessment, 'id' | 'userId' | 'createdAt' | 'updatedAt'>[] = [
    { courseId: csId, title: 'Midterm Examination', category: 'Exam', score: 91, maxScore: 100, weight: 30, dueDate: addDaysISO(today, -14), status: 'graded' },
    { courseId: csId, title: 'Graph Traversal Lab 3', category: 'Assignment', score: 96, maxScore: 100, weight: 20, dueDate: addDaysISO(today, -5), status: 'graded' },
    { courseId: csId, title: 'Final Systems Project', category: 'Project', score: 0, maxScore: 100, weight: 35, dueDate: addDaysISO(today, 12), status: 'pending' },
    { courseId: mathId, title: 'Eigenvalues Quiz 2', category: 'Quiz', score: 44, maxScore: 50, weight: 20, dueDate: addDaysISO(today, -8), status: 'graded' },
    { courseId: mathId, title: 'Midterm Exam', category: 'Exam', score: 86, maxScore: 100, weight: 35, dueDate: addDaysISO(today, -18), status: 'graded' },
    { courseId: mathId, title: 'Final Comprehensive Exam', category: 'Exam', score: 0, maxScore: 100, weight: 45, dueDate: addDaysISO(today, 9), status: 'pending' },
    { courseId: econId, title: 'Monetary Policy Brief', category: 'Assignment', score: 94, maxScore: 100, weight: 25, dueDate: addDaysISO(today, -6), status: 'graded' },
    { courseId: econId, title: 'Fiscal Case Study', category: 'Project', score: 0, maxScore: 100, weight: 30, dueDate: addDaysISO(today, 3), status: 'pending' },
  ];

  for (const item of sampleAssessments) {
    await saveAssessment(uid, item);
  }

  const sampleEvents: Omit<CalendarEvent, 'id' | 'userId' | 'createdAt' | 'updatedAt'>[] = [
    {
      courseCode: 'CS 301',
      title: 'Algorithms Lecture — Dynamic Programming',
      eventType: 'class',
      date: today,
      startTime: '10:00',
      endTime: '11:30',
      location: 'Gates Hall 214',
      notes: 'Review memoization recurrence trees before lecture.',
      reminderMinutes: 30,
      completed: false,
    },
    {
      courseCode: 'ECON 205',
      title: 'Fiscal Case Study Submission',
      eventType: 'assignment',
      date: addDaysISO(today, 3),
      startTime: '23:59',
      endTime: '23:59',
      location: 'Canvas Portal',
      notes: 'Upload PDF brief with regression appendix.',
      reminderMinutes: 1440,
      completed: false,
    },
    {
      courseCode: 'MATH 240',
      title: 'Linear Algebra Final Review Exam',
      eventType: 'exam',
      date: addDaysISO(today, 9),
      startTime: '09:00',
      endTime: '11:00',
      location: 'Science Auditorium B',
      notes: 'Bring non-programmable scientific calculator and ID.',
      reminderMinutes: 1440,
      completed: false,
    },
    {
      courseCode: '',
      title: 'Winter Term Course Registration Opens',
      eventType: 'campus',
      date: addDaysISO(today, 5),
      startTime: '08:00',
      endTime: '17:00',
      location: 'Student Portal',
      notes: 'Priority registration window for upper-division electives.',
      reminderMinutes: 60,
      completed: false,
    },
  ];

  for (const ev of sampleEvents) {
    await saveCalendarEvent(uid, ev);
  }

  const fee1Id = await saveTuitionFee(uid, {
    title: 'Fall Tuition — Installment 1',
    term: termName,
    category: 'Tuition',
    amount: 2850,
    dueDate: addDaysISO(today, -45),
    status: 'unpaid',
    paidDate: '',
    paymentNote: 'ACH Bank Transfer #49210',
    reminderDaysBefore: 7,
  });
  await markTuitionPaid(uid, fee1Id, 'ACH Bank Transfer #49210');

  await saveTuitionFee(uid, {
    title: 'Fall Tuition — Installment 2',
    term: termName,
    category: 'Tuition',
    amount: 2850,
    dueDate: addDaysISO(today, 4),
    status: 'unpaid',
    paidDate: '',
    paymentNote: 'Bursar Office Portal',
    reminderDaysBefore: 7,
  });

  await saveTuitionFee(uid, {
    title: 'Engineering Lab & Library Fee',
    term: termName,
    category: 'Lab & Library',
    amount: 340,
    dueDate: addDaysISO(today, 18),
    status: 'unpaid',
    paidDate: '',
    paymentNote: '',
    reminderDaysBefore: 5,
  });
}
