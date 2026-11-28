import { AlertCircle, CheckCircle2, ClipboardPaste, Copy, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { copySupabaseSchemaToClipboard, isSchemaMissingError } from '../lib/schemaSetup.ts';
import {
  downloadCalendarTemplate,
  downloadGradesTemplate,
  parseCalendarSheet,
  parseCalendarText,
  parseGradesSheet,
  parseGradesText,
  SheetParseResult,
} from '../lib/sheetImport.ts';
import type { ImportedCalendarRow, ImportedGradeRow } from '../lib/store.ts';

interface SheetImportModalProps {
  open: boolean;
  mode: 'grades' | 'calendar';
  defaultTerm?: string;
  subtitle?: string;
  onClose: () => void;
  onImportGrades?: (rows: ImportedGradeRow[]) => Promise<void>;
  onImportCalendar?: (rows: ImportedCalendarRow[]) => Promise<void>;
}

export const SheetImportModal: React.FC<SheetImportModalProps> = ({
  open,
  mode,
  defaultTerm = 'Fall 2026',
  subtitle,
  onClose,
  onImportGrades,
  onImportCalendar,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [schemaCopied, setSchemaCopied] = useState(false);

  const [gradesPreview, setGradesPreview] = useState<SheetParseResult<ImportedGradeRow> | null>(null);
  const [calendarPreview, setCalendarPreview] = useState<SheetParseResult<ImportedCalendarRow> | null>(null);

  if (!open) return null;

  const resetState = () => {
    setFileName(null);
    setPasteText('');
    setError(null);
    setGradesPreview(null);
    setCalendarPreview(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    if (importing) return;
    resetState();
    onClose();
  };

  const processFile = async (file: File) => {
    setError(null);
    setFileName(file.name);
    setGradesPreview(null);
    setCalendarPreview(null);
    try {
      if (mode === 'grades') {
        const res = await parseGradesSheet(file, defaultTerm);
        setGradesPreview(res);
      } else {
        const res = await parseCalendarSheet(file);
        setCalendarPreview(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse spreadsheet file.');
    }
  };

  const processPastedText = (text: string) => {
    setPasteText(text);
    setError(null);
    setGradesPreview(null);
    setCalendarPreview(null);
    if (!text.trim()) return;
    try {
      if (mode === 'grades') {
        setGradesPreview(parseGradesText(text, defaultTerm));
      } else {
        setCalendarPreview(parseCalendarText(text));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse pasted cells.');
    }
  };

  const handleConfirm = async () => {
    setImporting(true);
    setError(null);
    try {
      if (mode === 'grades' && gradesPreview && onImportGrades) {
        await onImportGrades(gradesPreview.rows);
      } else if (mode === 'calendar' && calendarPreview && onImportCalendar) {
        await onImportCalendar(calendarPreview.rows);
      }
      resetState();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const previewCount =
    mode === 'grades' ? gradesPreview?.rows.length || 0 : calendarPreview?.rows.length || 0;
  const warnings =
    mode === 'grades' ? gradesPreview?.warnings || [] : calendarPreview?.warnings || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              {mode === 'grades'
                ? 'Import Courses & Grades from Spreadsheet'
                : 'Import Calendar Schedule from Spreadsheet'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {subtitle ||
                'Supports Excel (.xlsx, .xls) and CSV (.csv) files up to 500 rows.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Template Download Strip */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <FileSpreadsheet className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-slate-600 leading-relaxed">
                <div className="font-semibold text-slate-900">Need a formatted sheet?</div>
                <div>
                  {mode === 'grades'
                    ? 'Columns: Session, Semester, Code, Course, Type, Credits, Grades, Status.'
                    : 'Columns: Title, Type (class/exam/assignment/campus), Course Code, Date, Start Time, End Time, Location, Notes.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                mode === 'grades' ? downloadGradesTemplate(defaultTerm) : downloadCalendarTemplate()
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download .xlsx Template
            </button>
          </div>

          {/* Input Mode Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => {
                setInputMode('file');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors ${
                inputMode === 'file' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload File
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors ${
                inputMode === 'paste' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
              Paste from Excel
            </button>
          </div>

          {inputMode === 'file' ? (
            <div
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void processFile(file);
              }}
              className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors cursor-pointer ${
                dragging ? 'border-blue-600 bg-blue-50/50' : 'border-slate-300 hover:border-slate-400'
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.ods,.xlsm,.xlsb"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void processFile(file);
                }}
              />
              <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" aria-hidden="true" />
              <div className="text-sm font-medium text-slate-900">
                {fileName ? fileName : 'Drop your Excel or CSV file here'}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                or click anywhere here to browse (.xlsx, .xls, .csv, .ods)
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
                className="mt-4 min-h-[40px] px-4 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                {fileName ? 'Choose Another File' : 'Select Spreadsheet File'}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Copy rows directly from Excel or Google Sheets (including the header row) and paste below:
              </label>
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => processPastedText(e.target.value)}
                placeholder={
                  mode === 'grades'
                    ? 'Session\tSemester\tCode\tCourse\tType\tCredits\tGrades\tStatus\n2026-2027\t1st Sem\tCS 301\tData Structures\tMajor\t4\t92\tGraded'
                    : 'Title\tType\tCourse Code\tDate\tStart Time\tEnd Time\tLocation\nMidterm Exam\texam\tCS 301\t2026-11-30\t09:00\t11:00\tHall 214'
                }
                className="w-full p-3 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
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
                  className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 text-xs font-medium bg-white text-red-800 border border-red-300 rounded-md hover:bg-red-100/60 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {schemaCopied ? 'Copied SQL!' : 'Copy SQL Schema'}
                </button>
              )}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
              <div className="font-semibold">Import Notes ({warnings.length})</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {warnings.slice(0, 5).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
                {warnings.length > 5 && <li>…and {warnings.length - 5} more notes</li>}
              </ul>
            </div>
          )}

          {/* Preview Table */}
          {previewCount > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  Ready to import {previewCount} row{previewCount === 1 ? '' : 's'}
                </span>
                <span className="text-slate-500">
                  Sheet: {mode === 'grades' ? gradesPreview?.sheetName : calendarPreview?.sheetName}
                </span>
              </div>

              <div className="overflow-x-auto max-h-56">
                {mode === 'grades' && gradesPreview && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 bg-white">
                        <th className="py-2 px-3">Session / Semester</th>
                        <th className="py-2 px-3">Code &amp; Course</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3 text-right">Credits</th>
                        <th className="py-2 px-3 text-right">Grades</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {gradesPreview.rows.slice(0, 12).map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{r.term}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {r.courseCode}
                            {r.courseTitle && r.courseTitle !== r.courseCode ? ` · ${r.courseTitle}` : ''}
                          </td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {r.assessmentTitle || r.category}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.credits}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {r.assessmentTitle
                              ? r.status === 'pending'
                                ? '—'
                                : r.maxScore === 100
                                  ? `${r.score}%`
                                  : `${r.score}/${r.maxScore}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 capitalize text-slate-600 whitespace-nowrap">
                            {r.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {mode === 'calendar' && calendarPreview && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 bg-white">
                        <th className="py-2 px-3">Event</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Course</th>
                        <th className="py-2 px-3">Date & Time</th>
                        <th className="py-2 px-3">Location</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {calendarPreview.rows.slice(0, 12).map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.title}</td>
                          <td className="py-2 px-3 capitalize text-slate-600">{r.eventType}</td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {r.courseCode || '—'}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {r.date} {r.startTime}–{r.endTime}
                          </td>
                          <td className="py-2 px-3 text-slate-500">{r.location || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {previewCount > 12 && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                  Showing 12 of {previewCount} rows
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[42px] px-4 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={previewCount === 0 || importing}
            onClick={() => void handleConfirm()}
            className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-50"
          >
            {importing
              ? 'Importing & Syncing...'
              : `Import ${previewCount > 0 ? previewCount : ''} Row${previewCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
