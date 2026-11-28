import * as XLSX from 'xlsx';
import {
  AssessmentCategory,
  AssessmentStatus,
  CalendarEventType,
  CourseAccent,
  FIELD_LIMITS,
} from '../types.ts';
import { getTodayISO } from './academics.ts';
import type { ImportedCalendarRow, ImportedGradeRow } from './store.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ROWS = 500;
const ALLOWED_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.tsv', '.ods', '.xlsm', '.xlsb'];
const ACCENTS: CourseAccent[] = ['indigo', 'teal', 'amber', 'rose', 'slate'];

export interface SheetParseResult<T> {
  rows: T[];
  warnings: string[];
  sheetName: string;
}

function normalizeHeader(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cleanString(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

function toSafeNumber(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.min(max, Math.max(min, val));
  }
  const str = String(val ?? '')
    .replace(/[%$,₱\s]/g, '')
    .trim();
  if (!str) return fallback;
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function formatISODateParts(year: number, month: number, day: number): string | null {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseSheetDate(val: unknown, fallbackISO: string): { iso: string; valid: boolean } {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const iso = formatISODateParts(val.getFullYear(), val.getMonth() + 1, val.getDate());
    if (iso) return { iso, valid: true };
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const iso = formatISODateParts(parsed.y, parsed.m, parsed.d);
      if (iso) return { iso, valid: true };
    }
  }

  const raw = String(val ?? '').trim();
  if (!raw) return { iso: fallbackISO, valid: true };

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const iso = formatISODateParts(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (iso) return { iso, valid: true };
  }

  // MM/DD/YYYY or MM-DD-YYYY
  const usMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (usMatch) {
    const p1 = Number(usMatch[1]);
    const p2 = Number(usMatch[2]);
    const yr = Number(usMatch[3]);
    // If first part > 12, treat as DD/MM/YYYY
    const month = p1 > 12 ? p2 : p1;
    const day = p1 > 12 ? p1 : p2;
    const iso = formatISODateParts(yr, month, day);
    if (iso) return { iso, valid: true };
  }

  const dt = new Date(raw);
  if (!Number.isNaN(dt.getTime())) {
    const iso = formatISODateParts(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    if (iso) return { iso, valid: true };
  }

  return { iso: fallbackISO, valid: false };
}

function parseSheetTime(val: unknown, fallbackHHMM: string): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${String(val.getHours()).padStart(2, '0')}:${String(val.getMinutes()).padStart(2, '0')}`;
  }

  if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val < 1) {
    const totalMinutes = Math.round(val * 24 * 60);
    const hrs = Math.floor(totalMinutes / 60) % 24;
    const mins = totalMinutes % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  const raw = String(val ?? '').trim();
  if (!raw) return fallbackHHMM;

  const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)$/i);
  if (ampmMatch) {
    let hrs = Number(ampmMatch[1]);
    const mins = Number(ampmMatch[2]);
    const period = ampmMatch[3].toLowerCase();
    if (period === 'pm' && hrs < 12) hrs += 12;
    if (period === 'am' && hrs === 12) hrs = 0;
    if (hrs >= 0 && hrs <= 23 && mins >= 0 && mins <= 59) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    }
  }

  const hhmmMatch = raw.match(/^(\d{1,2}):(\d{2})/);
  if (hhmmMatch) {
    const hrs = Number(hhmmMatch[1]);
    const mins = Number(hhmmMatch[2]);
    if (hrs >= 0 && hrs <= 23 && mins >= 0 && mins <= 59) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    }
  }

  return fallbackHHMM;
}

function normalizeAssessmentCategory(val: unknown): AssessmentCategory {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('exam') || s.includes('midterm') || s.includes('final')) return 'Exam';
  if (s.includes('quiz')) return 'Quiz';
  if (s.includes('project') || s.includes('lab') || s.includes('capstone')) return 'Project';
  if (s.includes('particip') || s.includes('attend')) return 'Participation';
  return 'Assignment';
}

function normalizeEventType(val: unknown): CalendarEventType {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('exam') || s.includes('quiz') || s.includes('test')) return 'exam';
  if (s.includes('assign') || s.includes('dead') || s.includes('due') || s.includes('project')) {
    return 'assignment';
  }
  if (s.includes('campus') || s.includes('holiday') || s.includes('school') || s.includes('event')) {
    return 'campus';
  }
  return 'class';
}

async function readWorkbookRows(
  file: File,
  expectedTokens: string[]
): Promise<{
  rawRows: { rowNumber: number; data: Record<string, unknown> }[];
  sheetName: string;
  detectedHeaders: string[];
  warnings: string[];
}> {
  const lowerName = file.name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    throw new Error('Please upload an .xlsx, .xls, .csv, .tsv, or .ods spreadsheet file.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Spreadsheet exceeds the 5 MB file size limit.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The uploaded workbook contains no worksheets.');
  }

  const expectedSet = new Set(expectedTokens);
  let bestSheetName = workbook.SheetNames[0];
  let bestRows2D: unknown[][] = [];
  let bestHeaderIdx = 0;
  let bestScore = -1;

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const rows2D = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
    if (rows2D.length === 0) continue;

    const scanLimit = Math.min(rows2D.length, 25);
    for (let r = 0; r < scanLimit; r++) {
      const cells = Array.isArray(rows2D[r]) ? rows2D[r] : [];
      const norms = cells.map((c) => normalizeHeader(String(c ?? ''))).filter(Boolean);
      if (norms.length === 0) continue;
      let score = 0;
      for (const n of norms) {
        if (expectedSet.has(n)) score += 1;
      }
      if (score > bestScore || (bestScore === -1 && norms.length > 0)) {
        bestScore = score;
        bestSheetName = name;
        bestRows2D = rows2D;
        bestHeaderIdx = r;
      }
    }
  }

  if (bestRows2D.length === 0) {
    throw new Error('The uploaded spreadsheet appears to be empty.');
  }

  const headerRow = Array.isArray(bestRows2D[bestHeaderIdx]) ? bestRows2D[bestHeaderIdx] : [];
  const rawHeaders: string[] = [];
  const normalizedHeaders: string[] = [];

  headerRow.forEach((cell) => {
    const raw = String(cell ?? '').trim();
    const norm = normalizeHeader(raw);
    if (raw) rawHeaders.push(raw);
    if (!norm || norm === 'proto' || norm === 'constructor' || norm === 'prototype') {
      normalizedHeaders.push('');
    } else {
      normalizedHeaders.push(norm);
    }
  });

  const nonEmptyDataRows: { rowNumber: number; data: Record<string, unknown> }[] = [];
  for (let i = bestHeaderIdx + 1; i < bestRows2D.length; i++) {
    const rowCells = Array.isArray(bestRows2D[i]) ? bestRows2D[i] : [];
    const hasAnyValue = rowCells.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const cleanRow: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (let c = 0; c < normalizedHeaders.length; c++) {
      const key = normalizedHeaders[c];
      if (!key) continue;
      const val = c < rowCells.length ? rowCells[c] : '';
      if (!(key in cleanRow) || String(cleanRow[key] ?? '').trim() === '') {
        cleanRow[key] = val;
      }
    }
    nonEmptyDataRows.push({ rowNumber: i + 1, data: cleanRow });
  }

  const warnings: string[] = [];
  if (nonEmptyDataRows.length > MAX_ROWS) {
    warnings.push(
      `File has ${nonEmptyDataRows.length} rows; only the first ${MAX_ROWS} rows will be imported.`
    );
  }

  return {
    rawRows: nonEmptyDataRows.slice(0, MAX_ROWS),
    sheetName: bestSheetName,
    detectedHeaders: rawHeaders,
    warnings,
  };
}

function pick(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (k in row && String(row[k] ?? '').trim() !== '') {
      return row[k];
    }
  }
  return '';
}

function letterToPercentage(raw: string): number | null {
  const s = raw.trim().toUpperCase();
  const map: Record<string, number> = {
    'A+': 98,
    A: 95,
    'A-': 91,
    'B+': 88,
    B: 85,
    'B-': 81,
    'C+': 78,
    C: 75,
    'C-': 71,
    'D+': 68,
    D: 65,
    'D-': 61,
    F: 55,
  };
  return s in map ? map[s] : null;
}

const GRADE_HEADER_TOKENS = [
  'session',
  'semester',
  'sem',
  'term',
  'code',
  'coursecode',
  'subjectcode',
  'subjcode',
  'courseno',
  'course',
  'coursetitle',
  'coursename',
  'subject',
  'type',
  'credits',
  'units',
  'grades',
  'grade',
  'score',
  'status',
];

const CALENDAR_HEADER_TOKENS = [
  'title',
  'event',
  'eventtitle',
  'type',
  'eventtype',
  'date',
  'eventdate',
  'startdate',
  'starttime',
  'endtime',
  'location',
  'coursecode',
  'course',
];

function rows2DToRecords(
  rows2D: unknown[][],
  sheetName: string,
  expectedTokens: string[]
): {
  rawRows: { rowNumber: number; data: Record<string, unknown> }[];
  sheetName: string;
  detectedHeaders: string[];
  warnings: string[];
} {
  if (rows2D.length === 0) {
    throw new Error('The spreadsheet appears to be empty.');
  }

  const expectedSet = new Set(expectedTokens);
  let headerIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(rows2D.length, 25);

  for (let r = 0; r < scanLimit; r++) {
    const cells = Array.isArray(rows2D[r]) ? rows2D[r] : [];
    const norms = cells.map((c) => normalizeHeader(String(c ?? ''))).filter(Boolean);
    if (norms.length === 0) continue;
    let score = 0;
    for (const n of norms) {
      if (expectedSet.has(n)) score += 1;
    }
    if (score > bestScore || (bestScore === -1 && norms.length > 0)) {
      bestScore = score;
      headerIdx = r;
    }
  }

  const headerRow = Array.isArray(rows2D[headerIdx]) ? rows2D[headerIdx] : [];
  const rawHeaders: string[] = [];
  const normalizedHeaders: string[] = [];

  headerRow.forEach((cell) => {
    const raw = String(cell ?? '').trim();
    const norm = normalizeHeader(raw);
    if (raw) rawHeaders.push(raw);
    if (!norm || norm === 'proto' || norm === 'constructor' || norm === 'prototype') {
      normalizedHeaders.push('');
    } else {
      normalizedHeaders.push(norm);
    }
  });

  const nonEmptyDataRows: { rowNumber: number; data: Record<string, unknown> }[] = [];
  for (let i = headerIdx + 1; i < rows2D.length; i++) {
    const rowCells = Array.isArray(rows2D[i]) ? rows2D[i] : [];
    const hasAnyValue = rowCells.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const cleanRow: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (let c = 0; c < normalizedHeaders.length; c++) {
      const key = normalizedHeaders[c];
      if (!key) continue;
      const val = c < rowCells.length ? rowCells[c] : '';
      if (!(key in cleanRow) || String(cleanRow[key] ?? '').trim() === '') {
        cleanRow[key] = val;
      }
    }
    nonEmptyDataRows.push({ rowNumber: i + 1, data: cleanRow });
  }

  const warnings: string[] = [];
  if (nonEmptyDataRows.length > MAX_ROWS) {
    warnings.push(
      `Data has ${nonEmptyDataRows.length} rows; only the first ${MAX_ROWS} rows will be imported.`
    );
  }

  return {
    rawRows: nonEmptyDataRows.slice(0, MAX_ROWS),
    sheetName,
    detectedHeaders: rawHeaders,
    warnings,
  };
}

function parseGradesRecords(
  rawRows: { rowNumber: number; data: Record<string, unknown> }[],
  sheetName: string,
  detectedHeaders: string[],
  warnings: string[],
  defaultTerm: string
): SheetParseResult<ImportedGradeRow> {
  const todayISO = getTodayISO();
  const rows: ImportedGradeRow[] = [];
  const courseAccentMap = new Map<string, CourseAccent>();

  rawRows.forEach(({ rowNumber, data: row }) => {
    const rawCode = cleanString(
      pick(row, [
        'coursecode',
        'code',
        'subjectcode',
        'subjcode',
        'courseid',
        'courseno',
        'catalogno',
        'subjectno',
        'classcode',
      ]),
      FIELD_LIMITS.COURSE_CODE_MAX
    );
    const courseTitle = cleanString(
      pick(row, [
        'coursetitle',
        'coursename',
        'course',
        'subjecttitle',
        'subjectname',
        'subject',
        'description',
        'title',
      ]),
      FIELD_LIMITS.COURSE_TITLE_MAX
    );

    const courseCode =
      rawCode || (courseTitle ? courseTitle.slice(0, FIELD_LIMITS.COURSE_CODE_MAX) : '');

    if (!courseCode) {
      warnings.push(`Row ${rowNumber} skipped: missing Code and Course.`);
      return;
    }

    const accentKey = courseCode.toLowerCase();
    if (!courseAccentMap.has(accentKey)) {
      courseAccentMap.set(accentKey, ACCENTS[courseAccentMap.size % ACCENTS.length]);
    }

    const session = cleanString(
      pick(row, ['session', 'schoolyear', 'academicyear', 'sy', 'ay', 'year']),
      30
    );
    const semester = cleanString(pick(row, ['semester', 'sem', 'term']), 30);
    const combinedTerm =
      session && semester
        ? `${session} · ${semester}`.slice(0, FIELD_LIMITS.TERM_NAME_MAX)
        : session || semester || defaultTerm;

    const credits = toSafeNumber(pick(row, ['credits', 'units', 'credit', 'unit']), 3, 0, 30);
    const instructor = cleanString(
      pick(row, ['instructor', 'professor', 'teacher', 'prof', 'faculty']),
      FIELD_LIMITS.INSTRUCTOR_MAX
    );
    const targetGrade = toSafeNumber(pick(row, ['targetgrade', 'target', 'goal']), 90, 0, 100);

    const typeRaw = cleanString(pick(row, ['type', 'category', 'kind', 'coursetype']), 40);
    const explicitAssessment = cleanString(
      pick(row, ['assessment', 'assessmenttitle', 'assessmentname', 'item', 'activity', 'task']),
      FIELD_LIMITS.ASSESSMENT_TITLE_MAX
    );

    const scoreRaw = pick(row, ['grades', 'grade', 'score', 'points', 'earned', 'mark', 'finalgrade']);
    const maxScoreRaw = pick(row, ['maxscore', 'max', 'total', 'outof', 'perfectscore']);
    const weightRaw = pick(row, ['weight', 'weightpct', 'percentage', 'pct']);
    const statusRaw = String(pick(row, ['status', 'state'])).trim().toLowerCase();

    const rawScoreStr = String(scoreRaw ?? '').trim();
    const letterPct = rawScoreStr ? letterToPercentage(rawScoreStr) : null;
    const hasScoreValue = rawScoreStr !== '';

    const isExplicitPending =
      statusRaw === 'pending' ||
      statusRaw === 'ongoing' ||
      statusRaw === 'enrolled' ||
      statusRaw === 'in progress' ||
      statusRaw === 'incomplete' ||
      statusRaw === 'inc' ||
      statusRaw === 'ip';
    const isExplicitGraded =
      statusRaw === 'graded' ||
      statusRaw === 'passed' ||
      statusRaw === 'completed' ||
      statusRaw === 'complete' ||
      statusRaw === 'done';

    const status: AssessmentStatus =
      isExplicitPending || (!hasScoreValue && !isExplicitGraded) ? 'pending' : 'graded';

    const score =
      status === 'pending'
        ? 0
        : letterPct !== null
          ? letterPct
          : toSafeNumber(scoreRaw, 0, 0, 10000);
    const maxScore = toSafeNumber(maxScoreRaw, 100, 1, 10000);
    const weight = toSafeNumber(weightRaw, 100, 0, 100);

    const assessmentTitle =
      explicitAssessment ||
      (hasScoreValue || isExplicitPending || isExplicitGraded
        ? typeRaw
          ? `${typeRaw} Grade`.slice(0, FIELD_LIMITS.ASSESSMENT_TITLE_MAX)
          : 'Course Grade'
        : '');

    const parsedDate = parseSheetDate(pick(row, ['duedate', 'date', 'examdate', 'deadline']), todayISO);
    if (!parsedDate.valid) {
      warnings.push(
        `Row ${rowNumber}: unrecognized date "${String(pick(row, ['duedate', 'date']))}", defaulted to ${todayISO}.`
      );
    }

    rows.push({
      courseCode,
      courseTitle: courseTitle || courseCode,
      term: combinedTerm,
      credits,
      instructor,
      targetGrade,
      accent: courseAccentMap.get(accentKey) || 'indigo',
      assessmentTitle: assessmentTitle || undefined,
      category: normalizeAssessmentCategory(typeRaw),
      score,
      maxScore,
      weight,
      dueDate: parsedDate.iso,
      status,
    });
  });

  if (rows.length === 0) {
    const foundList = detectedHeaders.length > 0 ? detectedHeaders.join(', ') : 'none';
    throw new Error(
      `No valid rows found in "${sheetName}". Detected columns: [${foundList}]. Expected columns: Session, Semester, Code, Course, Type, Credits, Grades, Status.`
    );
  }

  return { rows, warnings, sheetName };
}

function parseCalendarRecords(
  rawRows: { rowNumber: number; data: Record<string, unknown> }[],
  sheetName: string,
  detectedHeaders: string[],
  warnings: string[]
): SheetParseResult<ImportedCalendarRow> {
  const todayISO = getTodayISO();
  const rows: ImportedCalendarRow[] = [];

  rawRows.forEach(({ rowNumber, data: row }) => {
    const title = cleanString(
      pick(row, ['title', 'event', 'eventtitle', 'name', 'activity', 'subject', 'description']),
      FIELD_LIMITS.EVENT_TITLE_MAX
    );

    if (!title) {
      warnings.push(`Row ${rowNumber} skipped: missing Event Title.`);
      return;
    }

    const courseCode = cleanString(
      pick(row, ['coursecode', 'course', 'subjectcode', 'code']),
      FIELD_LIMITS.COURSE_CODE_MAX
    );
    const eventType = normalizeEventType(pick(row, ['eventtype', 'type', 'category', 'kind']));
    const parsedDate = parseSheetDate(pick(row, ['date', 'eventdate', 'startdate', 'duedate', 'day']), todayISO);
    if (!parsedDate.valid) {
      warnings.push(`Row ${rowNumber}: unrecognized date, defaulted to ${todayISO}.`);
    }

    const startTime = parseSheetTime(pick(row, ['starttime', 'start', 'from', 'time']), '09:00');
    const endTime = parseSheetTime(pick(row, ['endtime', 'end', 'to']), '10:30');
    const location = cleanString(
      pick(row, ['location', 'room', 'venue', 'place', 'building']),
      FIELD_LIMITS.EVENT_LOCATION_MAX
    );
    const notes = cleanString(
      pick(row, ['notes', 'note', 'details', 'remarks', 'memo']),
      FIELD_LIMITS.EVENT_NOTES_MAX
    );
    const reminderMinutes = Math.round(
      toSafeNumber(pick(row, ['reminderminutes', 'reminder', 'alert']), 30, 0, 10080)
    );

    rows.push({
      title,
      courseCode,
      eventType,
      date: parsedDate.iso,
      startTime,
      endTime,
      location,
      notes,
      reminderMinutes,
    });
  });

  if (rows.length === 0) {
    const foundList = detectedHeaders.length > 0 ? detectedHeaders.join(', ') : 'none';
    throw new Error(
      `No valid calendar rows found in "${sheetName}". Detected columns: [${foundList}]. Expected columns: Title, Type, Course Code, Date, Start Time, End Time, Location.`
    );
  }

  return { rows, warnings, sheetName };
}

export async function parseGradesSheet(
  file: File,
  defaultTerm: string
): Promise<SheetParseResult<ImportedGradeRow>> {
  const { rawRows, sheetName, detectedHeaders, warnings } = await readWorkbookRows(
    file,
    GRADE_HEADER_TOKENS
  );
  return parseGradesRecords(rawRows, sheetName, detectedHeaders, warnings, defaultTerm);
}

export function parseGradesText(
  text: string,
  defaultTerm: string
): SheetParseResult<ImportedGradeRow> {
  const wb = XLSX.read(text, { type: 'string', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Paste table rows including the header row (Session, Semester, Code, Course, Type, Credits, Grades, Status).');
  }
  const rows2D = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: true,
  });
  const parsed = rows2DToRecords(rows2D, 'Pasted Table', GRADE_HEADER_TOKENS);
  return parseGradesRecords(
    parsed.rawRows,
    parsed.sheetName,
    parsed.detectedHeaders,
    parsed.warnings,
    defaultTerm
  );
}

export async function parseCalendarSheet(file: File): Promise<SheetParseResult<ImportedCalendarRow>> {
  const { rawRows, sheetName, detectedHeaders, warnings } = await readWorkbookRows(
    file,
    CALENDAR_HEADER_TOKENS
  );
  return parseCalendarRecords(rawRows, sheetName, detectedHeaders, warnings);
}

export function parseCalendarText(text: string): SheetParseResult<ImportedCalendarRow> {
  const wb = XLSX.read(text, { type: 'string', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Paste calendar table rows including the header row (Title, Type, Course Code, Date, Start Time, End Time, Location).');
  }
  const rows2D = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: true,
  });
  const parsed = rows2DToRecords(rows2D, 'Pasted Table', CALENDAR_HEADER_TOKENS);
  return parseCalendarRecords(
    parsed.rawRows,
    parsed.sheetName,
    parsed.detectedHeaders,
    parsed.warnings
  );
}

export function downloadGradesTemplate(defaultTerm = 'Fall 2026'): void {
  const sample = [
    {
      Session: '2026-2027',
      Semester: defaultTerm || '1st Sem',
      Code: 'CS 301',
      Course: 'Data Structures & Algorithms',
      Type: 'Major',
      Credits: 4,
      Grades: 92,
      Status: 'Graded',
    },
    {
      Session: '2026-2027',
      Semester: defaultTerm || '1st Sem',
      Code: 'MATH 240',
      Course: 'Linear Algebra',
      Type: 'Core',
      Credits: 3,
      Grades: 88,
      Status: 'Graded',
    },
    {
      Session: '2026-2027',
      Semester: defaultTerm || '1st Sem',
      Code: 'ECON 205',
      Course: 'Macroeconomic Policy',
      Type: 'Elective',
      Credits: 3,
      Grades: '',
      Status: 'Pending',
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sample, {
    header: ['Session', 'Semester', 'Code', 'Course', 'Type', 'Credits', 'Grades', 'Status'],
  });
  XLSX.utils.book_append_sheet(wb, ws, 'Grades');
  XLSX.writeFile(wb, 'scholarledger_grades_template.xlsx');
}

export function downloadCalendarTemplate(): void {
  const today = getTodayISO();
  const sample = [
    {
      Title: 'CS 301 Algorithms Lecture',
      Type: 'class',
      'Course Code': 'CS 301',
      Date: today,
      'Start Time': '10:00',
      'End Time': '11:30',
      Location: 'Gates Hall 214',
      Notes: 'Bring laptop for lab walkthrough',
      'Reminder Minutes': 30,
    },
    {
      Title: 'MATH 240 Midterm Exam',
      Type: 'exam',
      'Course Code': 'MATH 240',
      Date: today,
      'Start Time': '14:00',
      'End Time': '16:00',
      Location: 'Science Auditorium B',
      Notes: 'Scientific calculator allowed',
      'Reminder Minutes': 1440,
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sample);
  XLSX.utils.book_append_sheet(wb, ws, 'Calendar');
  XLSX.writeFile(wb, 'scholarledger_calendar_template.xlsx');
}
