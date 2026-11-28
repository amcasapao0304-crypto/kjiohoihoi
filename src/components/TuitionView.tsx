import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  deriveTuitionStatus,
  diffDaysFromToday,
  formatCurrency,
  formatShortDate,
  getTodayISO,
} from '../lib/academics.ts';
import type { NotificationPermissionState } from '../lib/notifications.ts';
import { deleteTuitionFee, markTuitionPaid, saveTuitionFee } from '../lib/store.ts';
import {
  CurrencyCode,
  FIELD_LIMITS,
  SUPPORTED_CURRENCIES,
  TuitionCategory,
  TuitionFee,
} from '../types.ts';

interface TuitionViewProps {
  uid: string;
  termName: string;
  currency: CurrencyCode;
  tuitionFees: TuitionFee[];
  pushEnabled: boolean;
  permissionState: NotificationPermissionState;
  onEnablePush: () => void;
  onChangeCurrency: (currency: CurrencyCode) => void;
}

const PAYMENT_METHODS = [
  'In-Person (Cash / Cashier)',
  'Bank Transfer',
  'Online Portal',
  'Card',
  'Scholarship / Aid',
] as const;

const FEE_CATEGORIES: TuitionCategory[] = ['Tuition', 'Housing', 'Lab & Library', 'Enrollment', 'Other'];
const REMINDER_DAYS = [
  { value: 0, label: 'On due date' },
  { value: 1, label: '1 day before' },
  { value: 3, label: '3 days before' },
  { value: 7, label: '7 days before' },
  { value: 14, label: '14 days before' },
];

export const TuitionView: React.FC<TuitionViewProps> = ({
  uid,
  termName,
  currency,
  tuitionFees,
  pushEnabled,
  permissionState,
  onEnablePush,
  onChangeCurrency,
}) => {
  const [filter, setFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingFee, setEditingFee] = useState<TuitionFee | null>(null);
  const [payModalFee, setPayModalFee] = useState<TuitionFee | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>('In-Person (Cash / Cashier)');
  const [paymentNoteInput, setPaymentNoteInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    term: termName,
    category: 'Tuition' as TuitionCategory,
    amount: '',
    dueDate: getTodayISO(),
    paymentNote: 'In-Person (Cash / Cashier)',
    reminderDaysBefore: 7,
  });

  const totals = useMemo(() => {
    let totalBilled = 0;
    let totalPaid = 0;
    let outstanding = 0;
    for (const fee of tuitionFees) {
      totalBilled += fee.amount;
      if (fee.status === 'paid') {
        totalPaid += fee.amount;
      } else {
        outstanding += fee.amount;
      }
    }
    const nextUnpaid = tuitionFees.find((f) => f.status === 'unpaid') || null;
    return { totalBilled, totalPaid, outstanding, nextUnpaid };
  }, [tuitionFees]);

  const filteredFees = useMemo(() => {
    if (filter === 'all') return tuitionFees;
    return tuitionFees.filter((f) => f.status === filter);
  }, [tuitionFees, filter]);

  const openNewFee = () => {
    setEditingFee(null);
    setForm({
      title: '',
      term: termName,
      category: 'Tuition',
      amount: '',
      dueDate: getTodayISO(),
      paymentNote: 'In-Person (Cash / Cashier)',
      reminderDaysBefore: 7,
    });
    setModalOpen(true);
  };

  const openEditFee = (fee: TuitionFee) => {
    setEditingFee(fee);
    setForm({
      title: fee.title,
      term: fee.term,
      category: fee.category,
      amount: String(fee.amount),
      dueDate: fee.dueDate,
      paymentNote: fee.paymentNote,
      reminderDaysBefore: fee.reminderDaysBefore,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      await saveTuitionFee(
        uid,
        {
          title: form.title,
          term: form.term || termName,
          category: form.category,
          amount: Number(form.amount) || 0,
          dueDate: form.dueDate,
          status: 'unpaid',
          paidDate: '',
          paymentNote: form.paymentNote,
          reminderDaysBefore: Number(form.reminderDaysBefore) || 0,
        },
        editingFee?.id
      );
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalFee) return;
    setSaving(true);
    try {
      const combinedNote = paymentNoteInput.trim()
        ? paymentNoteInput.trim().toLowerCase().includes(paymentMethod.toLowerCase())
          ? paymentNoteInput.trim()
          : `${paymentMethod} · ${paymentNoteInput.trim()}`
        : paymentMethod;
      await markTuitionPaid(uid, payModalFee.id, combinedNote);
      setPayModalFee(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Financial Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Outstanding Balance</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrency(totals.outstanding, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {totals.nextUnpaid
              ? `Next due ${formatShortDate(totals.nextUnpaid.dueDate)}`
              : 'Zero balance remaining'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Paid</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {formatCurrency(totals.totalPaid, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {tuitionFees.filter((f) => f.status === 'paid').length} settled installment
            {tuitionFees.filter((f) => f.status === 'paid').length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Billed</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrency(totals.totalBilled, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {tuitionFees.length} total fee{tuitionFees.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">Due-Date Push Alerts</div>
            <div className="mt-2 text-sm font-semibold text-slate-900">
              {permissionState === 'granted' && pushEnabled ? 'Active on this device' : 'Not enabled'}
            </div>
          </div>
          {permissionState !== 'granted' || !pushEnabled ? (
            <button
              type="button"
              onClick={onEnablePush}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              Enable payment alerts
            </button>
          ) : (
            <p className="mt-3 text-xs text-emerald-700 font-medium">
              Automatic reminders armed
            </p>
          )}
        </div>
      </section>

      {/* Filter & Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'unpaid', 'paid'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {key === 'all' ? 'All Fees' : key}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <span>Currency</span>
            <select
              aria-label="Personal tuition currency"
              value={currency}
              onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
              className="min-h-[38px] px-2.5 text-xs font-mono font-medium text-slate-900 border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={openNewFee}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add Tuition Fee
        </button>
      </div>

      {/* Tuition Ledger Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredFees.length === 0 ? (
          <div className="p-10 text-center">
            <CreditCard className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-900">No tuition fees in this view</h3>
            <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
              Add your semester tuition installments, housing charges, or lab fees to track due dates and receive alerts.
            </p>
            <button
              type="button"
              onClick={openNewFee}
              className="mt-5 min-h-[44px] px-5 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors"
            >
              Add Tuition Installment
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-5">Installment / Fee</th>
                  <th className="py-3 px-3">Due Date</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredFees.map((fee) => {
                  const status = deriveTuitionStatus(fee);
                  const days = diffDaysFromToday(fee.dueDate);
                  return (
                    <tr key={fee.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-slate-900">{fee.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{fee.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{fee.term}</span>
                          {fee.paymentNote && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{fee.paymentNote}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{formatShortDate(fee.dueDate)}</div>
                        {fee.status === 'unpaid' && (
                          <div className="text-slate-400 mt-0.5">
                            Alert {fee.reminderDaysBefore}d before
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {status === 'paid' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Paid {fee.paidDate ? formatShortDate(fee.paidDate) : ''}
                          </span>
                        )}
                        {status === 'overdue' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            Overdue by {Math.abs(days)}d
                          </span>
                        )}
                        {status === 'due_soon' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            {days === 0 ? 'Due today' : `Due in ${days}d`}
                          </span>
                        )}
                        {status === 'upcoming' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Upcoming ({days}d)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCurrency(fee.amount, currency)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {fee.status === 'unpaid' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setPayModalFee(fee);
                                  setPaymentMethod('In-Person (Cash / Cashier)');
                                  setPaymentNoteInput(fee.paymentNote || '');
                                }}
                                className="min-h-[36px] px-2.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 rounded-md hover:bg-blue-50"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditFee(fee)}
                                aria-label={`Edit ${fee.title}`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void deleteTuitionFee(uid, fee.id)}
                            aria-label={`Delete ${fee.title}`}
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
      </section>

      {/* Add/Edit Tuition Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingFee ? 'Edit Tuition Fee' : 'Add Tuition Fee'}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Fee Title</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.FEE_TITLE_MAX}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Fall Tuition — Installment 2"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as TuitionCategory })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {FEE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Term</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.TERM_NAME_MAX}
                  value={form.term}
                  onChange={(e) => setForm({ ...form, term: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="1000000"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder="2850.00"
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  className="w-full min-h-[42px] px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Push Reminder Window</label>
              <select
                value={form.reminderDaysBefore}
                onChange={(e) => setForm({ ...form, reminderDaysBefore: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {REMINDER_DAYS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method / Reference Note</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.FEE_NOTE_MAX}
                value={form.paymentNote}
                onChange={(e) => setForm({ ...form, paymentNote: e.target.value })}
                placeholder="In-Person (Cash / Cashier) / Bank Transfer..."
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                {saving ? 'Saving...' : 'Save Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Paid Confirmation Modal */}
      {payModalFee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={(e) => void handleConfirmPaid(e)}
            className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Record Tuition Payment</h3>
              <button
                type="button"
                onClick={() => setPayModalFee(null)}
                aria-label="Close modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-sm text-slate-600">
              Confirm payment of{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatCurrency(payModalFee.amount, currency)}
              </strong>{' '}
              for <span className="font-medium text-slate-900">{payModalFee.title}</span>.
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Official Receipt / Reference Note (Optional)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.FEE_NOTE_MAX}
                value={paymentNoteInput}
                onChange={(e) => setPaymentNoteInput(e.target.value)}
                placeholder="e.g. OR #2026-1042"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayModalFee(null)}
                className="min-h-[42px] px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? 'Recording...' : 'Confirm Paid'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
