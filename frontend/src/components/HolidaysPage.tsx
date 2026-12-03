import { useState, useMemo } from 'react';
import { CalendarDays, Plus, Trash2, X, Flag, Building2, MapPin, Sun, RotateCcw, Calendar } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useSettings } from '../context/SettingsContext';
import type { Holiday } from '../context/DataContext';
import { formatDate } from '../utils/dateFormatter';
import { ConfirmModal } from './ConfirmModal';

const TYPE_CONFIG: Record<Holiday['type'], { label: string; bg: string; text: string; iconName: string }> = {
  National: { label: 'National', bg: 'bg-blue-50', text: 'text-blue-700', iconName: 'flag' },
  Regional: { label: 'Regional', bg: 'bg-amber-50', text: 'text-amber-700', iconName: 'map-pin' },
  Company:  { label: 'Company',  bg: 'bg-violet-50', text: 'text-violet-700', iconName: 'building' },
};

const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December'
];

function TypeIcon({ type }: { type: Holiday['type'] }) {
  if (type === 'National') return <Flag className="w-3 h-3" />;
  if (type === 'Regional') return <MapPin className="w-3 h-3" />;
  return <Building2 className="w-3 h-3" />;
}

const emptyForm = () => ({ date: '', name: '', type: 'National' as Holiday['type'] });

export function HolidaysPage() {
  const { dateFormat } = useSettings();
  const { 
    holidays, 
    addHoliday, 
    deleteHoliday, 
    currentUserRole, 
    hasPermission, 
    deletedSundayDates, 
    restoreAllSundays 
  } = useData();
  const canManageHolidays = hasPermission(currentUserRole, 'Manage Holidays');

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [filterCategory, setFilterCategory] = useState<'all' | 'festivals' | 'sundays'>('all');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isSundayHoliday = (h: Holiday) => {
    const dateObj = new Date(h.date + 'T00:00:00');
    return dateObj.getDay() === 0 || h.id.startsWith('sun-') || h.name.toLowerCase().includes('sunday');
  };

  const yearHolidays = useMemo(
    () => holidays
      .filter(h => h.date.startsWith(String(selectedYear)))
      .sort((a, b) => a.date.localeCompare(b.date)),
    [holidays, selectedYear]
  );

  const sundaysCount = useMemo(() => yearHolidays.filter(isSundayHoliday).length, [yearHolidays]);
  const festivalCount = useMemo(() => yearHolidays.filter(h => !isSundayHoliday(h)).length, [yearHolidays]);

  const deletedThisYear = useMemo(() => {
    return (deletedSundayDates || []).filter(d => d.startsWith(String(selectedYear)));
  }, [deletedSundayDates, selectedYear]);

  const filteredHolidays = useMemo(() => {
    return yearHolidays.filter(h => {
      const isSun = isSundayHoliday(h);
      if (filterCategory === 'sundays') return isSun;
      if (filterCategory === 'festivals') return !isSun;
      return true;
    });
  }, [yearHolidays, filterCategory]);

  const grouped = useMemo(() => {
    const map: Record<number, Holiday[]> = {};
    filteredHolidays.forEach(h => {
      const month = parseInt(h.date.split('-')[1], 10);
      if (!map[month]) map[month] = [];
      map[month].push(h);
    });
    return map;
  }, [filteredHolidays]);

  const handleAdd = async () => {
    if (!form.date || !form.name.trim() || isSaving) return;
    setActionError(null);
    setIsSaving(true);
    try {
      await addHoliday({
        date: form.date,
        name: form.name.trim(),
        type: form.type,
      });
      setForm(emptyForm());
      setShowModal(false);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save holiday. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (isSaving) return;
    setActionError(null);
    setIsSaving(true);
    try {
      await deleteHoliday(id);
      setDeleteConfirm(null);
    } catch (err: any) {
      setDeleteConfirm(null);
      setActionError(err?.message || 'Failed to update holiday. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreSundays = async () => {
    if (isRestoring) return;
    setActionError(null);
    setIsRestoring(true);
    try {
      await restoreAllSundays(selectedYear);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to restore Sundays. Please try again.');
    } finally {
      setIsRestoring(false);
    }
  };

  const deleteTarget = useMemo(() => {
    return holidays.find(h => h.id === deleteConfirm);
  }, [holidays, deleteConfirm]);

  const yearOptions = Array.from({ length: 5 }, (_, i) => currentYear - 1 + i);

  return (
    <div className="w-full relative">
      {/* Header */}
      {actionError && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700 text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Company Holidays & Sundays</h1>
          <p className="text-sm text-gray-500">
            Sundays and declared company holidays are automatically counted as paid days off and excluded from required payroll working days.
          </p>
        </div>
        <div className="flex items-center flex-wrap gap-3">
          <div className="flex items-center gap-2 bg-white/60 px-3 py-1.5 rounded-xl border border-white/60 shadow-sm">
            <CalendarDays className="w-4 h-4 text-gray-500" />
            <select
              value={selectedYear}
              onChange={e => setSelectedYear(parseInt(e.target.value))}
              className="bg-transparent text-sm font-bold focus:outline-none text-gray-700 cursor-pointer"
            >
              {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          {canManageHolidays && deletedThisYear.length > 0 && (
            <button
              onClick={handleRestoreSundays}
              disabled={isRestoring}
              className="px-3.5 py-2 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              title="Restore all deleted Sundays for this year"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
              {isRestoring
                ? 'Restoring...'
                : `Restore ${deletedThisYear.length} Deleted Sunday${deletedThisYear.length > 1 ? 's' : ''}`}
            </button>
          )}

          {canManageHolidays && (
            <button
              onClick={() => { setForm(emptyForm()); setShowModal(true); }}
              className="px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30 transition-all hover:-translate-y-0.5 flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Holiday
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="glass-panel border border-white/60 rounded-2xl p-4 bg-white/40 backdrop-blur-md flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-50 text-blue-700">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Paid Off</p>
            <p className="text-2xl font-black text-gray-800">{yearHolidays.length} <span className="text-xs font-normal text-gray-400">days</span></p>
          </div>
        </div>

        <div className="glass-panel border border-white/60 rounded-2xl p-4 bg-white/40 backdrop-blur-md flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-50 text-emerald-700">
            <Sun className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Sundays (Weekly Off)</p>
            <p className="text-2xl font-black text-emerald-700">{sundaysCount} <span className="text-xs font-normal text-gray-400">active</span></p>
          </div>
        </div>

        <div className="glass-panel border border-white/60 rounded-2xl p-4 bg-white/40 backdrop-blur-md flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-50 text-amber-700">
            <Flag className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Festivals & Public</p>
            <p className="text-2xl font-black text-gray-800">{festivalCount} <span className="text-xs font-normal text-gray-400">days</span></p>
          </div>
        </div>

        <div className="glass-panel border border-white/60 rounded-2xl p-4 bg-white/40 backdrop-blur-md flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-violet-50 text-violet-700">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Deleted / Working</p>
            <p className="text-2xl font-black text-violet-700">{deletedThisYear.length} <span className="text-xs font-normal text-gray-400">converted</span></p>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 mb-6 bg-white/50 p-1.5 rounded-2xl border border-white/60 w-fit backdrop-blur-sm">
        <button
          onClick={() => setFilterCategory('all')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${filterCategory === 'all' ? 'bg-primary text-white shadow-xs' : 'text-gray-600 hover:bg-white/60'}`}
        >
          All Days ({yearHolidays.length})
        </button>
        <button
          onClick={() => setFilterCategory('festivals')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${filterCategory === 'festivals' ? 'bg-primary text-white shadow-xs' : 'text-gray-600 hover:bg-white/60'}`}
        >
          Festivals & Declared ({festivalCount})
        </button>
        <button
          onClick={() => setFilterCategory('sundays')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${filterCategory === 'sundays' ? 'bg-primary text-white shadow-xs' : 'text-gray-600 hover:bg-white/60'}`}
        >
          Sundays Only ({sundaysCount})
        </button>
      </div>

      {/* Holiday list */}
      {filteredHolidays.length === 0 ? (
        <div className="glass-panel border border-white/60 rounded-[2rem] bg-white/40 backdrop-blur-md p-16 flex flex-col items-center justify-center text-center">
          <CalendarDays className="w-14 h-14 text-gray-300 mb-4" />
          <p className="text-gray-500 font-semibold">No holidays found for {selectedYear} in this category.</p>
          {canManageHolidays && (
            <p className="text-gray-400 text-sm mt-1">Click "Add Holiday" or "Restore Deleted Sundays" to manage dates.</p>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {Object.keys(grouped).map(Number).sort((a, b) => a - b).map(month => (
            <div key={month} className="glass-panel border border-white/60 rounded-[1.5rem] bg-white/40 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-3 border-b border-white/60 bg-white/20 flex items-center justify-between">
                <h3 className="font-bold text-gray-700 text-sm uppercase tracking-wider">{MONTH_NAMES[month - 1]}</h3>
                <span className="text-xs font-bold text-gray-400">{grouped[month].length} holiday{grouped[month].length > 1 ? 's' : ''}</span>
              </div>
              <div className="divide-y divide-gray-100/80">
                {grouped[month].map(holiday => {
                  const isSun = isSundayHoliday(holiday);
                  const cfg = TYPE_CONFIG[holiday.type];
                  const dateObj = new Date(holiday.date + 'T00:00:00');
                  const dayName = dateObj.toLocaleDateString('en-IN', { weekday: 'short' });
                  const dayNum = dateObj.getDate();

                  return (
                    <div key={holiday.id} className="flex items-center px-6 py-3.5 hover:bg-white/40 transition-colors group">
                      <div className={`flex-shrink-0 w-12 h-12 rounded-xl flex flex-col items-center justify-center mr-4 border ${
                        isSun 
                          ? 'bg-emerald-50/80 border-emerald-200/80 text-emerald-700' 
                          : 'bg-primary/5 border-primary/10 text-primary'
                      }`}>
                        <span className="font-black text-lg leading-none">{dayNum}</span>
                        <span className="font-bold text-[10px] uppercase opacity-75">{dayName}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-gray-800 text-sm truncate">{holiday.name}</p>
                          {isSun && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 border border-emerald-200">
                              Sunday Off
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mt-0.5">{formatDate(holiday.date, dateFormat)}</p>
                      </div>
                      <span className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${isSun ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : `${cfg.bg} ${cfg.text}`} mr-4`}>
                        {isSun ? <Sun className="w-3 h-3 text-emerald-600" /> : <TypeIcon type={holiday.type} />}
                        {isSun ? 'Weekly Off' : cfg.label}
                      </span>
                      {canManageHolidays && (
                        <button
                          onClick={() => setDeleteConfirm(holiday.id)}
                          className="w-8 h-8 rounded-lg bg-gray-50 text-gray-400 flex items-center justify-center hover:bg-rose-50 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                          title={isSun ? "Remove Sunday from holidays (converts into a normal working day)" : "Remove holiday"}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Holiday Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setShowModal(false)} />
          <div className="relative bg-white/80 backdrop-blur-xl border border-white/60 rounded-3xl shadow-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-gray-200/50 flex-shrink-0">
              <h2 className="text-xl font-bold text-gray-800">Add Holiday</h2>
              <button onClick={() => setShowModal(false)} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Date</label>
                <input
                  type="date"
                  value={form.date}
                  onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                  className="w-full px-3 py-2 bg-white/60 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Holiday Name</label>
                <input
                  type="text"
                  placeholder="e.g. Diwali, Eid, Founder's Day..."
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 bg-white/60 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Type</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(['National', 'Regional', 'Company'] as const).map(t => {
                    const cfg = TYPE_CONFIG[t];
                    const isSelected = form.type === t;
                    return (
                      <button
                        key={t}
                        onClick={() => setForm(f => ({ ...f, type: t }))}
                        className={`flex flex-col items-center gap-1.5 py-3 rounded-xl border-2 text-xs font-bold transition-all ${
                          isSelected
                            ? `${cfg.bg} ${cfg.text} border-current shadow-sm`
                            : 'border-gray-100 text-gray-500 hover:border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <TypeIcon type={t} />
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="p-4 sm:p-6 border-t border-gray-200/50 bg-gray-50/50 flex justify-end gap-3 flex-shrink-0">
              <button onClick={() => setShowModal(false)} className="px-5 py-2.5 text-sm font-bold text-gray-600 hover:text-gray-800 hover:bg-gray-200 rounded-xl transition-all">
                Cancel
              </button>
              <button
                onClick={handleAdd}
                disabled={!form.date || !form.name.trim() || isSaving}
                className="px-5 py-2.5 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all hover:-translate-y-0.5 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                {isSaving ? 'Saving...' : 'Add Holiday'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteConfirm}
        title={deleteTarget && isSundayHoliday(deleteTarget) ? "Remove Sunday From Holidays" : "Delete Holiday"}
        message={
          deleteTarget && isSundayHoliday(deleteTarget)
            ? `Are you sure you want to remove Sunday (${formatDate(deleteTarget.date, dateFormat)}) from company holidays? This Sunday will become a standard working day for attendance and payroll.`
            : "Are you sure you want to delete this holiday record? This action cannot be undone."
        }
        confirmText={deleteTarget && isSundayHoliday(deleteTarget) ? "Make Working Day" : "Delete Holiday"}
        variant={deleteTarget && isSundayHoliday(deleteTarget) ? "primary" : "danger"}
        icon={deleteTarget && isSundayHoliday(deleteTarget) ? <Sun className="w-6 h-6 text-primary" /> : undefined}
        onConfirm={() => deleteConfirm && handleDelete(deleteConfirm)}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
