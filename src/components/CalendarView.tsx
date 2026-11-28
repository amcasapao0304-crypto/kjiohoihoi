import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileSpreadsheet,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { formatShortDate, formatTime12, getTodayISO } from '../lib/academics.ts';
import {
  bulkImportCalendarEvents,
  deleteCalendarEvent,
  saveCalendarEvent,
  toggleEventCompleted,
} from '../lib/store.ts';
import { CalendarEvent, CalendarEventType, Course, FIELD_LIMITS } from '../types.ts';
import { SheetImportModal } from './SheetImportModal.tsx';

interface CalendarViewProps {
  uid: string;
  events: CalendarEvent[];
  courses: Course[];
  onNotify?: (message: string) => void;
}

const TYPE_FILTERS: { id: 'all' | CalendarEventType; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'exam', label: 'Exams' },
  { id: 'assignment', label: 'Deadlines' },
  { id: 'class', label: 'Classes' },
  { id: 'campus', label: 'Campus' },
];

const REMINDER_OPTIONS = [
  { value: 0, label: 'No reminder' },
  { value: 15, label: '15 min before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
];

export const CalendarView: React.FC<CalendarViewProps> = ({ uid, events, courses, onNotify }) => {
  const todayISO = getTodayISO();
  const [selectedDate, setSelectedDate] = useState(todayISO);
  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = todayISO.split('-').map(Number);
    return { year: y, month: m - 1 };
  });
  const [typeFilter, setTypeFilter] = useState<'all' | CalendarEventType>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: '',
    courseCode: '',
    eventType: 'class' as CalendarEventType,
    date: todayISO,
    startTime: '09:00',
    endTime: '10:00',
    location: '',
    notes: '',
    reminderMinutes: 30,
  });

  const filteredEvents = useMemo(() => {
    if (typeFilter === 'all') return events;
    return events.filter((ev) => ev.eventType === typeFilter);
  }, [events, typeFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [filteredEvents]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewMonth.year, viewMonth.month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate();

    const cells: { iso: string; day: number; inMonth: boolean }[] = [];
    // Leading days from previous month
    const prevDays = new Date(viewMonth.year, viewMonth.month, 0).getDate();
    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = prevDays - i;
      const dt = new Date(viewMonth.year, viewMonth.month - 1, d);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      cells.push({ iso, day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const nextDay = cells.length - (startWeekday + daysInMonth) + 1;
      const dt = new Date(viewMonth.year, viewMonth.month + 1, nextDay);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      cells.push({ iso, day: dt.getDate(), inMonth: false });
    }
    return cells;
  }, [viewMonth]);

  const monthLabel = new Date(viewMonth.year, viewMonth.month, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const selectedDayEvents = eventsByDate.get(selectedDate) || [];
  const upcomingAgenda = useMemo(
    () => filteredEvents.filter((ev) => ev.date >= todayISO).slice(0, 8),
    [filteredEvents, todayISO]
  );

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewMonth.year, viewMonth.month + delta, 1);
    setViewMonth({ year: dt.getFullYear(), month: dt.getMonth() });
  };

  const openNewEvent = (dateOverride?: string) => {
    setEditingEvent(null);
    setForm({
      title: '',
      courseCode: courses[0]?.code || '',
      eventType: 'class',
      date: dateOverride || selectedDate,
      startTime: '09:00',
      endTime: '10:30',
      location: '',
      notes: '',
      reminderMinutes: 30,
    });
    setModalOpen(true);
  };

  const openEditEvent = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setForm({
      title: ev.title,
      courseCode: ev.courseCode,
      eventType: ev.eventType,
      date: ev.date,
      startTime: ev.startTime,
      endTime: ev.endTime,
      location: ev.location,
      notes: ev.notes,
      reminderMinutes: ev.reminderMinutes,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      await saveCalendarEvent(
        uid,
        {
          title: form.title,
          courseCode: form.courseCode,
          eventType: form.eventType,
          date: form.date,
          startTime: form.startTime,
          endTime: form.endTime,
          location: form.location,
          notes: form.notes,
          reminderMinutes: Number(form.reminderMinutes) || 0,
          completed: editingEvent ? editingEvent.completed : false,
        },
        editingEvent?.id
      );
      setSelectedDate(form.date);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {TYPE_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-white text-slate-700 border border-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Import Sheet
          </button>
          <button
            type="button"
            onClick={() => openNewEvent()}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Schedule Event
          </button>
        </div>
      </div>

      {/* Calendar + Agenda Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Month Grid */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">{monthLabel}</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const [y, m] = todayISO.split('-').map(Number);
                  setViewMonth({ year: y, month: m - 1 });
                  setSelectedDate(todayISO);
                }}
                className="min-h-[36px] px-3 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70 text-center text-xs font-medium text-slate-500 py-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {calendarDays.map((cell) => {
              const dayEvents = eventsByDate.get(cell.iso) || [];
              const isSelected = selectedDate === cell.iso;
              const isToday = todayISO === cell.iso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso)}
                  className={`min-h-[76px] sm:min-h-[88px] p-1.5 sm:p-2 text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'bg-blue-50/80 ring-1 ring-inset ring-blue-600'
                      : cell.inMonth
                        ? 'bg-white hover:bg-slate-50'
                        : 'bg-slate-50/50 text-slate-400 hover:bg-slate-100/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-mono tabular-nums w-6 h-6 flex items-center justify-center rounded-md ${
                        isToday
                          ? 'bg-blue-700 text-white font-semibold'
                          : cell.inMonth
                            ? 'text-slate-900 font-medium'
                            : 'text-slate-400'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5 mt-1 overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        className={`text-[11px] truncate leading-tight ${
                          ev.completed
                            ? 'line-through text-slate-400'
                            : ev.eventType === 'exam'
                              ? 'text-red-700 font-medium'
                              : ev.eventType === 'assignment'
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-700'
                        }`}
                      >
                        {ev.title}
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right Panel: Selected Day + Upcoming Agenda */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {formatShortDate(selectedDate)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedDayEvents.length} scheduled item{selectedDayEvents.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewEvent(selectedDate)}
                className="min-h-[36px] px-3 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 rounded-lg hover:bg-blue-50"
              >
                + Add to Day
              </button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No classes, exams, or deadlines on this date.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {selectedDayEvents.map((ev) => (
                  <div key={ev.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => void toggleEventCompleted(uid, ev.id, !ev.completed)}
                        aria-label={`Toggle ${ev.title} completion`}
                        className={`mt-0.5 min-w-[24px] min-h-[24px] flex items-center justify-center rounded border transition-colors shrink-0 ${
                          ev.completed
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 text-slate-400 hover:border-blue-600'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${ev.completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {ev.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="capitalize font-medium text-slate-700">{ev.eventType}</span>
                          {ev.courseCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ev.courseCode}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatTime12(ev.startTime)}–{formatTime12(ev.endTime)}
                          </span>
                        </div>
                        {ev.location && (
                          <div className="mt-1 text-xs text-slate-500 inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" aria-hidden="true" />
                            {ev.location}
                          </div>
                        )}
                        {ev.notes && (
                          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{ev.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditEvent(ev)}
                        aria-label={`Edit ${ev.title}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteCalendarEvent(uid, ev.id)}
                        aria-label={`Delete ${ev.title}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Upcoming Agenda</h3>
            </div>
            {upcomingAgenda.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No upcoming scheduled items.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {upcomingAgenda.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedDate(ev.date)}
                    className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{ev.title}</div>
                      <div className="text-xs text-slate-500 capitalize">
                        {ev.eventType}
                        {ev.courseCode ? ` · ${ev.courseCode}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums text-xs text-slate-600">
                      <div>{formatShortDate(ev.date)}</div>
                      <div className="text-slate-400">{formatTime12(ev.startTime)}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Event Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingEvent ? 'Edit Event' : 'Schedule Event'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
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
                maxLength={FIELD_LIMITS.EVENT_TITLE_MAX}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="CS 301 Midterm Exam"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={form.eventType}
                  onChange={(e) => setForm({ ...form, eventType: e.target.value as CalendarEventType })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="class">Class</option>
                  <option value="exam">Exam</option>
                  <option value="assignment">Deadline</option>
                  <option value="campus">Campus Event</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Course Code</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.COURSE_CODE_MAX}
                  value={form.courseCode}
                  onChange={(e) => setForm({ ...form, courseCode: e.target.value })}
                  placeholder="Optional"
                  list="course-code-options"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <datalist id="course-code-options">
                  {courses.map((c) => (
                    <option key={c.id} value={c.code} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start</label>
                <input
                  type="time"
                  required
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End</label>
                <input
                  type="time"
                  required
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="w-full min-h-[42px] px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.EVENT_LOCATION_MAX}
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Hall 204 / Online"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reminder</label>
                <select
                  value={form.reminderMinutes}
                  onChange={(e) => setForm({ ...form, reminderMinutes: Number(e.target.value) })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {REMINDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.EVENT_NOTES_MAX}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Syllabus topics, materials to bring..."
                className="w-full p-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 text-sm font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Event'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SheetImportModal
        open={importModalOpen}
        mode="calendar"
        onClose={() => setImportModalOpen(false)}
        onImportCalendar={async (rows) => {
          const count = await bulkImportCalendarEvents(uid, rows);
          if (rows[0]?.date) {
            setSelectedDate(rows[0].date);
            const [y, m] = rows[0].date.split('-').map(Number);
            if (y && m) setViewMonth({ year: y, month: m - 1 });
          }
          onNotify?.(`Imported ${count} calendar event${count === 1 ? '' : 's'}.`);
        }}
      />
    </div>
  );
};
