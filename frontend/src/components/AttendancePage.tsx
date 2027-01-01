import { useState, useMemo, useRef, useEffect } from 'react';
import { Calendar, Search, CheckCircle, Check, X, User, Clock, History, AlertTriangle, Edit2, Plus, Trash2, Download, Loader2 } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useSettings } from '../context/SettingsContext';
import { formatDate } from '../utils/dateFormatter';
import { expandLeaveDates } from '../utils/leavePayrollUtils';
import { downloadHtmlAsPdf, downloadHtmlPagesAsPdf } from '../utils/printHtml';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';

function parseHHMMToMinutes(raw?: string | null): number | null {
  if (!raw) return null;
  const text = String(raw).trim();
  const match = text.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const ampm = match[3]?.toUpperCase();
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function formatDurationHM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

function computePresentDuration(
  punches: any[],
  checkIn: string,
  checkOut: string,
  workHours: any,
  recordDate: string,
  todayIso: string,
  nowMinutes: number
): { totalMinutes: number; hasLiveSession: boolean } | null {
  let totalMinutes = 0;
  let hasLiveSession = false;
  let hasAnyValidPunch = false;

  if (Array.isArray(punches) && punches.length > 0) {
    for (const p of punches) {
      if (!p || typeof p !== 'object') continue;
      const inMin = parseHHMMToMinutes(p.in);
      if (inMin === null) continue;
      if (p.out) {
        const outMin = parseHHMMToMinutes(p.out);
        if (outMin !== null && outMin >= inMin) {
          totalMinutes += outMin - inMin;
          hasAnyValidPunch = true;
        }
      } else if (recordDate === todayIso) {
        totalMinutes += Math.max(0, nowMinutes - inMin);
        hasLiveSession = true;
        hasAnyValidPunch = true;
      }
    }
  }

  if (!hasAnyValidPunch) {
    const inMin = parseHHMMToMinutes(checkIn);
    const outMin = parseHHMMToMinutes(checkOut);
    if (inMin !== null && outMin !== null && outMin >= inMin) {
      totalMinutes = outMin - inMin;
      hasAnyValidPunch = true;
    } else if (inMin !== null && !checkOut && recordDate === todayIso) {
      totalMinutes = Math.max(0, nowMinutes - inMin);
      hasLiveSession = true;
      hasAnyValidPunch = true;
    } else {
      const numericHours = Number(workHours);
      if (Number.isFinite(numericHours) && numericHours > 0) {
        totalMinutes = Math.round(numericHours * 60);
        hasAnyValidPunch = true;
      }
    }
  }

  if (!hasAnyValidPunch) return null;
  return { totalMinutes, hasLiveSession };
}

const MONTH_NAMES: Record<string, string> = {
  '01': 'January',
  '02': 'February',
  '03': 'March',
  '04': 'April',
  '05': 'May',
  '06': 'June',
  '07': 'July',
  '08': 'August',
  '09': 'September',
  '10': 'October',
  '11': 'November',
  '12': 'December',
};

function toIsoDateLocal(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function AttendancePage() {
  const { dateFormat } = useSettings();
  const { staff, attendance, updateAttendance, addAttendance, currentUserRole, currentUser, holidays, deletedSundayDates, leaveRequests, hasPermission } = useData();
  const canManageAttendance =
    currentUserRole === 'Admin' ||
    currentUserRole === 'Manager' ||
    hasPermission(currentUserRole, 'Manage Payroll') ||
    hasPermission(currentUserRole, 'Approve/Reject Leaves');
  const [activeTab, setActiveTab] = useState<'daily' | 'employee' | 'history'>('daily');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isDownloadingAllPdf, setIsDownloadingAllPdf] = useState(false);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const { todayIso, yesterdayIso, nowMinutes } = useMemo(() => {
    const d = new Date(nowTick);
    const prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    return {
      todayIso: toIsoDateLocal(d),
      yesterdayIso: toIsoDateLocal(prev),
      nowMinutes: d.getHours() * 60 + d.getMinutes(),
    };
  }, [nowTick]);

  const holidayDatesSet = useMemo(() => {
    const set = new Set<string>();
    (holidays || []).forEach(h => {
      const ds = String(h?.date || '').trim().slice(0, 10);
      if (ds) set.add(ds);
    });
    return set;
  }, [holidays]);

  const workingSundaysSet = useMemo(() => {
    const set = new Set<string>();
    (deletedSundayDates || []).forEach(d => {
      const ds = String(d || '').trim().slice(0, 10);
      if (ds) set.add(ds);
    });
    return set;
  }, [deletedSundayDates]);

  const isNonWorkingDay = (dStr: string): boolean => {
    if (holidayDatesSet.has(dStr)) return true;
    const parts = dStr.split('-').map(Number);
    if (parts.length === 3) {
      const dt = new Date(parts[0], parts[1] - 1, parts[2]);
      if (dt.getDay() === 0 && !workingSundaysSet.has(dStr)) return true;
    }
    return false;
  };

  const approvedLeaveDatesByStaff = useMemo(() => {
    const map = new Map<string, Set<string>>();
    (leaveRequests || []).forEach((req: any) => {
      if (req?.status !== 'Approved') return;
      const sid = String(req.staffId || req.staff_id || '').trim();
      const from = String(req.fromDate || req.from_date || '').trim().slice(0, 10);
      const to = String(req.toDate || req.to_date || from).trim().slice(0, 10);
      if (!sid || !from) return;
      let set = map.get(sid);
      if (!set) {
        set = new Set<string>();
        map.set(sid, set);
      }
      expandLeaveDates(from, to).forEach(d => set!.add(d));
    });
    return map;
  }, [leaveRequests]);

  const renderPresentTimeBadge = (
    punches: any[],
    checkIn: string,
    checkOut: string,
    workHours: any,
    recordDate: string
  ) => {
    const dur = computePresentDuration(
      punches,
      checkIn,
      checkOut,
      workHours,
      recordDate,
      todayIso,
      nowMinutes
    );
    if (!dur) {
      return <span className="text-gray-400 font-semibold">—</span>;
    }
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${
          dur.hasLiveSession
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-slate-100 text-slate-700 border-slate-200'
        }`}
        title={dur.hasLiveSession ? 'Includes active session up to now' : 'Total time present'}
      >
        <Clock className="w-3 h-3 shrink-0" />
        {formatDurationHM(dur.totalMinutes)}
        {dur.hasLiveSession && (
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        )}
      </span>
    );
  };

  const holidayOnSelectedDate = useMemo(() => holidays?.find(h => h.date === selectedDate), [holidays, selectedDate]);

  // Filter staff list according to role
  // Filter staff list according to role
  const displayStaff = useMemo(() => {
    if (canManageAttendance) return staff;
    const userStaff = staff.filter(s => s.id === currentUser?.id || (s.email && s.email.toLowerCase() === currentUser?.email?.toLowerCase()) || (s.name && currentUser?.name && s.name.toLowerCase() === currentUser.name.toLowerCase()));
    if (userStaff.length === 0 && currentUser) {
      return [{ id: currentUser.id || 'current-user', name: currentUser.name || 'Employee', role: currentUser.role || 'Employee', email: currentUser.email || '' }];
    }
    return userStaff;
  }, [staff, canManageAttendance, currentUser]);

  // Employee-wise view state
  const [selectedStaffId, setSelectedStaffId] = useState<string>(displayStaff[0]?.id || currentUser?.id || '');
  const [yearFilter, setYearFilter] = useState<string>(new Date().getFullYear().toString());
  const [monthFilter, setMonthFilter] = useState<string>((new Date().getMonth() + 1).toString().padStart(2, '0')); // "01" to "12"

  // History view state
  const [historyDateFrom, setHistoryDateFrom] = useState<string>('');
  const [historyDateTo, setHistoryDateTo] = useState<string>('');
  const [historyStaffId, setHistoryStaffId] = useState<string>('All');

  // Compute list of available years dynamically
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    const currentYr = new Date().getFullYear();
    for (let y = currentYr - 3; y <= currentYr; y++) {
      years.add(y.toString());
    }

    attendance.forEach(a => {
      if (a.date) {
        const y = parseInt(a.date.split('-')[0], 10);
        if (y && y <= currentYr) years.add(y.toString());
      }
    });

    return Array.from(years).filter(y => parseInt(y, 10) <= currentYr).sort((a, b) => b.localeCompare(a));
  }, [attendance]);

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setHistoryDateFrom('');
    setHistoryDateTo('');
    setHistoryStaffId('All');
  };

  // Merge staff with attendance for the selected date (Daily Entry View)
  const dailyAttendance = useMemo(() => {
    const selectedIsHoliday = Boolean(holidayOnSelectedDate) || isNonWorkingDay(selectedDate);
    return displayStaff.map(emp => {
      const record = attendance.find(a => (a.staffId || a.staff_id) === emp.id && a.date === selectedDate);
      const empJoin = String(emp.joinDate || (emp as any).join_date || '').trim().slice(0, 10);
      const empRoleLower = String(emp.role || '').trim().toLowerCase();
      const isLeaveToday = Boolean(approvedLeaveDatesByStaff.get(emp.id)?.has(selectedDate));
      const shiftEndMins = parseHHMMToMinutes(emp.officeEndTime || (emp as any).office_end_time || '18:00') ?? (18 * 60);
      const isPastShiftEndToday = selectedDate === todayIso && nowMinutes >= shiftEndMins;
      const shouldShowAutoAbsent =
        !record &&
        !selectedIsHoliday &&
        !isLeaveToday &&
        empRoleLower !== 'admin' &&
        (!empJoin || selectedDate >= empJoin) &&
        (selectedDate < todayIso || isPastShiftEndToday);

      const fallbackStatus = selectedIsHoliday
        ? 'Holiday'
        : isLeaveToday
        ? 'Leave'
        : shouldShowAutoAbsent
        ? 'Absent'
        : 'Unmarked';

      return {
        ...emp,
        attendanceId: record?.id || null,
        status: record?.status || fallbackStatus,
        checkIn: record?.checkIn || record?.check_in || '',
        checkOut: record?.checkOut || record?.check_out || '',
        workHours: record?.workHours ?? record?.work_hours ?? 0,
        punches: record?.punches || ((record?.checkIn || record?.check_in) ? [{ in: record.checkIn || record.check_in, out: record.checkOut || record.check_out || '' }] : []),
        isLate: record?.isLate || record?.is_late || false,
        lateMinutes: record?.lateMinutes || record?.late_minutes || 0,
        penaltyAmount: record?.penaltyAmount || record?.penalty_amount || 0,
        warningNote: record?.warningNote || record?.warning_note || (shouldShowAutoAbsent ? 'No punch or leave recorded' : '')
      };
    }).filter(emp => {
      const matchSearch = emp.name.toLowerCase().includes(searchTerm.toLowerCase()) || (emp.role || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = filterStatus === 'All' || emp.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [displayStaff, attendance, selectedDate, searchTerm, filterStatus, holidayOnSelectedDate, approvedLeaveDatesByStaff, todayIso, nowMinutes, holidayDatesSet, workingSundaysSet]);

  // Compute employee-wise attendance history (including missing working days as Absent / Approved Leaves)
  const computeEmployeeHistory = (emp: any) => {
    const emptySummary = { Present: 0, Absent: 0, 'Half Day': 0, Leave: 0, LateCount: 0, TotalPenalties: 0, TotalPresentMinutes: 0 };
    if (!emp) return { emp: null, records: [], summary: emptySummary };

    const allEmpRecords = attendance.filter(a => (a.staffId || a.staff_id) === emp.id);
    const recordsByDate = new Map<string, any>();
    allEmpRecords.forEach(a => {
      const d = String(a.date || '').trim().slice(0, 10);
      if (d) recordsByDate.set(d, a);
    });

    const periodStart = monthFilter && monthFilter !== 'All'
      ? `${yearFilter}-${monthFilter}-01`
      : `${yearFilter}-01-01`;
    const yrNum = parseInt(yearFilter, 10);
    const periodEnd = monthFilter && monthFilter !== 'All'
      ? toIsoDateLocal(new Date(yrNum, parseInt(monthFilter, 10), 0))
      : `${yearFilter}-12-31`;

    const empJoin = String(emp.joinDate || (emp as any).join_date || '').trim().slice(0, 10);
    const empLeaveDates = approvedLeaveDatesByStaff.get(emp.id) || new Set<string>();
    const knownDates = [
      ...allEmpRecords.map(a => String(a.date || '').trim().slice(0, 10)).filter(Boolean),
      ...Array.from(empLeaveDates),
    ].sort();
    const effectiveJoin = empJoin || knownDates[0] || todayIso;

    const shiftEndMins = parseHHMMToMinutes(emp.officeEndTime || (emp as any).office_end_time || '18:00') ?? (18 * 60);
    const maxPastDate = nowMinutes >= shiftEndMins ? todayIso : yesterdayIso;
    const rangeStart = effectiveJoin > periodStart ? effectiveJoin : periodStart;
    const rangeEnd = maxPastDate < periodEnd ? maxPastDate : periodEnd;

    const combinedPeriodRecords: any[] = allEmpRecords.filter(a => {
      if (yearFilter && !a.date.startsWith(yearFilter)) return false;
      if (monthFilter && monthFilter !== 'All') {
        const parts = a.date.split('-');
        if (parts.length >= 2 && parts[1] !== monthFilter) return false;
      }
      return true;
    });

    const empRoleLower = String(emp.role || '').trim().toLowerCase();
    if (rangeStart && rangeEnd && rangeStart <= rangeEnd && empRoleLower !== 'admin') {
      const sParts = rangeStart.split('-').map(Number);
      const eParts = rangeEnd.split('-').map(Number);
      if (sParts.length === 3 && eParts.length === 3) {
        let cur = new Date(sParts[0], sParts[1] - 1, sParts[2]);
        const endDt = new Date(eParts[0], eParts[1] - 1, eParts[2]);
        while (cur <= endDt) {
          const dStr = toIsoDateLocal(cur);
          if (!recordsByDate.has(dStr) && !isNonWorkingDay(dStr)) {
            if (empLeaveDates.has(dStr)) {
              combinedPeriodRecords.push({
                id: `virtual-leave-${emp.id}-${dStr}`,
                staffId: emp.id,
                staffName: emp.name,
                date: dStr,
                status: 'Leave',
                checkIn: '',
                checkOut: '',
                workHours: 0,
                punches: [],
                isLate: false,
                lateMinutes: 0,
                penaltyAmount: 0,
                warningNote: 'Approved Leave',
                isVirtual: true,
              });
            } else {
              combinedPeriodRecords.push({
                id: `virtual-absent-${emp.id}-${dStr}`,
                staffId: emp.id,
                staffName: emp.name,
                date: dStr,
                status: 'Absent',
                checkIn: '',
                checkOut: '',
                workHours: 0,
                punches: [],
                isLate: false,
                lateMinutes: 0,
                penaltyAmount: 0,
                warningNote: 'No punch or leave recorded',
                isVirtual: true,
              });
            }
          }
          cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
        }
      }
    }

    combinedPeriodRecords.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const summary = { ...emptySummary };
    combinedPeriodRecords.forEach(a => {
      if (a.status === 'Present') summary.Present++;
      else if (a.status === 'Absent') summary.Absent++;
      else if (a.status === 'Half Day') summary['Half Day']++;
      else if (a.status === 'Leave') summary.Leave++;
      if (a.isLate || a.is_late || (a.lateMinutes && a.lateMinutes > 0)) {
        summary.LateCount++;
      }
      if (a.penaltyAmount || a.penalty_amount) {
        summary.TotalPenalties += (a.penaltyAmount || a.penalty_amount || 0);
      }
      const cIn = a.checkIn ?? a.check_in ?? '';
      const cOut = a.checkOut ?? a.check_out ?? '';
      const wHrs = a.workHours ?? a.work_hours ?? 0;
      const pList = a.punches || (cIn ? [{ in: cIn, out: cOut }] : []);
      const dur = computePresentDuration(pList, cIn, cOut, wHrs, String(a.date || '').trim().slice(0, 10), todayIso, nowMinutes);
      if (dur) {
        summary.TotalPresentMinutes += dur.totalMinutes;
      }
    });

    const filteredRecords = filterStatus === 'All'
      ? combinedPeriodRecords
      : combinedPeriodRecords.filter(a => a.status === filterStatus);

    return { emp, records: filteredRecords, summary };
  };

  const employeeHistory = useMemo(() => {
    const emptySummary = { Present: 0, Absent: 0, 'Half Day': 0, Leave: 0, LateCount: 0, TotalPenalties: 0, TotalPresentMinutes: 0 };
    if (!selectedStaffId) return { emp: null, records: [], summary: emptySummary };
    const emp = displayStaff.find(s => s.id === selectedStaffId) || staff.find(s => s.id === selectedStaffId);
    return computeEmployeeHistory(emp);
  }, [selectedStaffId, yearFilter, monthFilter, attendance, displayStaff, staff, filterStatus, approvedLeaveDatesByStaff, todayIso, yesterdayIso, nowMinutes, holidayDatesSet, workingSundaysSet]);

  const getAttendancePeriodLabel = () =>
    monthFilter === 'All'
      ? `All Months ${yearFilter}`
      : `${MONTH_NAMES[monthFilter] || monthFilter} ${yearFilter}`;

  const buildEmployeeAttendanceHtml = (history: { emp: any; records: any[]; summary: any }) => {
    const emp = history.emp;
    const esc = (v: any) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const periodLabel = getAttendancePeriodLabel();
    const totalTimeStr = formatDurationHM(history.summary.TotalPresentMinutes || 0);
    const statusColors = (st: string) => {
      if (st === 'Present') return 'background:#dcfce7;color:#15803d;border:1px solid #bbf7d0;';
      if (st === 'Absent') return 'background:#ffe4e6;color:#be123c;border:1px solid #fecdd3;';
      if (st === 'Half Day') return 'background:#fef3c7;color:#b45309;border:1px solid #fde68a;';
      if (st === 'Leave') return 'background:#e0f2fe;color:#0369a1;border:1px solid #bae6fd;';
      if (st === 'Holiday') return 'background:#ede9fe;color:#6d28d9;border:1px solid #ddd6fe;';
      return 'background:#f3f4f6;color:#4b5563;border:1px solid #e5e7eb;';
    };

    const rowsHtml = history.records.map(rec => {
      const rawDate = String(rec.date || '').trim();
      const dateObj = new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T00:00:00` : rawDate);
      const dayName = isNaN(dateObj.getTime()) ? '-' : dateObj.toLocaleDateString('en-US', { weekday: 'short' });
      const cIn = rec.checkIn ?? rec.check_in ?? '';
      const cOut = rec.checkOut ?? rec.check_out ?? '';
      const wHrs = rec.workHours ?? rec.work_hours ?? 0;
      const punches = rec.punches || (cIn ? [{ in: cIn, out: cOut }] : []);
      const sessionsText = punches.length > 0
        ? punches.map((p: any) => `${p.in || '--:--'} - ${p.out || 'Active'}`).join(', ')
        : 'No punches';
      const dur = computePresentDuration(punches, cIn, cOut, wHrs, rawDate, todayIso, nowMinutes);
      const presentStr = dur ? formatDurationHM(dur.totalMinutes) : '—';
      const lateMins = rec.lateMinutes || rec.late_minutes || 0;
      const rowBg = rec.status === 'Absent' ? 'background:#fff1f2;' : '';

      return `<tr style="${rowBg}">
        <td style="white-space:nowrap;"><b>${esc(formatDate(rec.date, dateFormat))}</b></td>
        <td style="white-space:nowrap;">${esc(dayName)}</td>
        <td class="c">${esc(cIn || '--:--')}</td>
        <td class="c">${esc(cOut || '--:--')}</td>
        <td style="font-family:monospace;font-size:11px;">${esc(sessionsText)}</td>
        <td class="c"><b>${esc(presentStr)}</b></td>
        <td class="c">
          <span class="badge" style="${statusColors(rec.status)}">${esc(rec.status)}</span>
          ${(rec.isLate || rec.is_late || lateMins > 0) ? `<div class="late">Late (${esc(lateMins)}m)</div>` : ''}
        </td>
      </tr>`;
    }).join('');

    return `<!doctype html><html><head><meta charset="utf-8" /><title>Attendance Report - ${esc(emp.name)} (${esc(periodLabel)})</title>
      <style>
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 28px; color: #111827; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #ffffff; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e5e7eb; padding-bottom: 14px; margin-bottom: 16px; }
        h1 { font-size: 20px; margin: 0 0 4px; }
        .sub { color: #6b7280; font-size: 12px; font-weight: 600; }
        .meta { text-align: right; font-size: 11px; color: #6b7280; }
        .stats { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 18px; }
        .stat { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 6px; text-align: center; }
        .stat b { display: block; font-size: 16px; margin-bottom: 2px; }
        .stat span { font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; font-weight: 700; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { padding: 8px 9px; border-bottom: 1px solid #e5e7eb; text-align: left; }
        th { background: #f3f4f6; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #4b5563; }
        .c { text-align: center; white-space: nowrap; }
        .badge { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 10px; font-weight: 700; text-transform: uppercase; }
        .late { font-size: 9px; color: #b45309; font-weight: 700; margin-top: 2px; }
      </style></head><body>
      <div class="header">
        <div>
          <h1>${esc(emp.name)} — Attendance Report</h1>
          <div class="sub">${esc(emp.role || 'Staff')}${emp.department ? ` • ${esc(emp.department)}` : ''} • ${esc(periodLabel)}${filterStatus !== 'All' ? ` • Filter: ${esc(filterStatus)}` : ''}</div>
        </div>
        <div class="meta">
          <div>Generated: ${esc(formatDate(todayIso, dateFormat))}</div>
          <div>Total Logs: ${history.records.length}</div>
        </div>
      </div>
      <div class="stats">
        <div class="stat"><b style="color:#047857">${history.summary.Present}</b><span>Present</span></div>
        <div class="stat"><b style="color:#be123c">${history.summary.Absent}</b><span>Absent</span></div>
        <div class="stat"><b style="color:#b45309">${history.summary['Half Day']}</b><span>Half Day</span></div>
        <div class="stat"><b style="color:#0369a1">${history.summary.Leave}</b><span>Leave</span></div>
        <div class="stat"><b style="color:#d97706">${history.summary.LateCount}</b><span>Late Ins</span></div>
        <div class="stat"><b style="color:#111827">${esc(totalTimeStr)}</b><span>Present Time</span></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Day</th>
            <th class="c">First In</th>
            <th class="c">Last Out</th>
            <th>Punch Sessions</th>
            <th class="c">Present Time</th>
            <th class="c">Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="7" class="c" style="padding:20px;color:#6b7280;">No attendance records found.</td></tr>'}
        </tbody>
      </table>
      </body></html>`;
  };

  // General History View records
  const allHistoryRecords = useMemo(() => {
    return attendance
      .filter(record => {
        const recStaffId = record.staffId || record.staff_id;
        const emp = displayStaff.find(s => s.id === recStaffId || (s.name && s.name.toLowerCase() === (record.staffName || record.staff_name || '').toLowerCase()));
        if (!emp) return false;
        const empName = emp.name.toLowerCase();
        const empRole = (emp.role || '').toLowerCase();
        const matchSearch = empName.includes(searchTerm.toLowerCase()) || empRole.includes(searchTerm.toLowerCase());

        const matchStaff = historyStaffId === 'All' || recStaffId === historyStaffId;
        const matchStatus = filterStatus === 'All' || record.status === filterStatus;
        const matchDateFrom = !historyDateFrom || record.date >= historyDateFrom;
        const matchDateTo = !historyDateTo || record.date <= historyDateTo;

        return matchSearch && matchStaff && matchStatus && matchDateFrom && matchDateTo;
      })
      .map(record => {
        const recStaffId = record.staffId || record.staff_id;
        const emp = displayStaff.find(s => s.id === recStaffId || (s.name && s.name.toLowerCase() === (record.staffName || record.staff_name || '').toLowerCase()));
        return {
          ...record,
          staffName: emp?.name || record.staffName || record.staff_name || 'Staff Member',
          staffRole: emp?.role || '-'
        };
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [attendance, displayStaff, searchTerm, historyStaffId, filterStatus, historyDateFrom, historyDateTo]);

  const rowUpdateQueueRef = useRef<Record<string, Promise<void>>>({});
  const createdRecordIdRef = useRef<Record<string, string>>({});

  const handleUpdateAttendance = (staffId: string, updates: any) => {
    const targetDate = selectedDate;
    const key = `${staffId}:${targetDate}`;
    const prevQueue = rowUpdateQueueRef.current[key] || Promise.resolve();
    const nextQueue = prevQueue
      .catch(() => {})
      .then(async () => {
        const existing = attendance.find(a => (a.staffId || a.staff_id) === staffId && a.date === targetDate);
        const knownId = existing?.id || createdRecordIdRef.current[key];
        const staffMember = displayStaff.find(s => s.id === staffId) || staff.find(s => s.id === staffId);
        if (knownId) {
          await updateAttendance(knownId, updates);
        } else {
          const created = await addAttendance({
            staffId,
            staff_id: staffId,
            staffName: staffMember?.name || 'Employee',
            staff_name: staffMember?.name || 'Employee',
            date: targetDate,
            status: 'Present',
            checkIn: '',
            checkOut: '',
            punches: [],
            ...updates
          });
          if (created?.id) {
            createdRecordIdRef.current[key] = created.id;
          }
        }
      });
    rowUpdateQueueRef.current[key] = nextQueue;
    return nextQueue;
  };

  const [editingRecord, setEditingRecord] = useState<{
    id?: string;
    staffId: string;
    staffName: string;
    date: string;
    status: string;
    checkIn: string;
    checkOut: string;
    punches: { in: string; out: string }[];
    isLate: boolean;
    lateMinutes: number;
    penaltyAmount: number;
    warningNote: string;
    allowSelectEmployeeAndDate?: boolean;
  } | null>(null);

  const buildEditingState = (rec: any, defaultStaffId?: string, defaultStaffName?: string, defaultDate?: string, allowSelectEmployeeAndDate = false) => {
    const staffId = rec?.staffId || rec?.staff_id || defaultStaffId || '';
    const staffMember = staff.find(s => s.id === staffId) || displayStaff.find(s => s.id === staffId);
    const staffName = rec?.staffName || rec?.staff_name || defaultStaffName || staffMember?.name || 'Employee';
    const dateVal = rec?.date || defaultDate || selectedDate;
    const checkInVal = rec?.checkIn ?? rec?.check_in ?? '';
    const checkOutVal = rec?.checkOut ?? rec?.check_out ?? '';
    const rawPunches = Array.isArray(rec?.punches) && rec.punches.length > 0
      ? rec.punches
      : (checkInVal ? [{ in: checkInVal, out: checkOutVal }] : []);
    const resolvedStatus = rec?.status && rec.status !== 'Unmarked' ? rec.status : 'Present';

    return {
      id: rec?.isVirtual ? undefined : rec?.id,
      staffId,
      staffName,
      date: dateVal,
      status: resolvedStatus,
      checkIn: checkInVal,
      checkOut: checkOutVal,
      punches: JSON.parse(JSON.stringify(rawPunches)),
      isLate: Boolean(rec?.isLate ?? rec?.is_late ?? false),
      lateMinutes: Number(rec?.lateMinutes ?? rec?.late_minutes ?? 0) || 0,
      penaltyAmount: Number(rec?.penaltyAmount ?? rec?.penalty_amount ?? 0) || 0,
      warningNote: rec?.warningNote ?? rec?.warning_note ?? '',
      allowSelectEmployeeAndDate,
    };
  };

  const handleOpenEditModal = (rec: any, defaultStaffId?: string, defaultStaffName?: string, defaultDate?: string) => {
    setEditingRecord(buildEditingState(rec, defaultStaffId, defaultStaffName, defaultDate, false));
  };

  const handleOpenOverrideNewModal = (presetStaffId?: string, presetDate?: string) => {
    const targetStaffId = presetStaffId || (activeTab === 'employee' && selectedStaffId ? selectedStaffId : displayStaff[0]?.id || '');
    const targetDate = presetDate || selectedDate;
    const existing = attendance.find(a => (a.staffId || a.staff_id) === targetStaffId && a.date === targetDate);
    setEditingRecord(buildEditingState(existing || null, targetStaffId, undefined, targetDate, true));
  };

  const handleOverrideTargetChange = (nextStaffId: string, nextDate: string) => {
    if (!editingRecord) return;
    const existing = attendance.find(a => (a.staffId || a.staff_id) === nextStaffId && a.date === nextDate);
    setEditingRecord(buildEditingState(existing || null, nextStaffId, undefined, nextDate, true));
  };

  const handleSessionChange = (index: number, field: 'in' | 'out', value: string) => {
    if (!editingRecord) return;
    const newPunches = [...editingRecord.punches];
    newPunches[index] = { ...newPunches[index], [field]: value };
    const firstIn = newPunches[0]?.in ?? '';
    const lastOut = newPunches[newPunches.length - 1]?.out ?? '';
    setEditingRecord({
      ...editingRecord,
      punches: newPunches,
      checkIn: firstIn,
      checkOut: lastOut
    });
  };

  const handleAddSession = () => {
    if (!editingRecord) return;
    const lastPunch = editingRecord.punches[editingRecord.punches.length - 1];
    const defaultIn = lastPunch ? (lastPunch.out || '09:00') : (editingRecord.checkIn || '09:00');
    const defaultOut = lastPunch ? '18:00' : (editingRecord.checkOut || '18:00');
    const newPunches = [...editingRecord.punches, { in: defaultIn, out: defaultOut }];
    setEditingRecord({
      ...editingRecord,
      punches: newPunches,
      checkIn: newPunches[0]?.in ?? '',
      checkOut: newPunches[newPunches.length - 1]?.out ?? ''
    });
  };

  const handleDeleteSession = (index: number) => {
    if (!editingRecord) return;
    const newPunches = editingRecord.punches.filter((_, i) => i !== index);
    const firstIn = newPunches[0]?.in ?? '';
    const lastOut = newPunches[newPunches.length - 1]?.out ?? '';
    setEditingRecord({
      ...editingRecord,
      punches: newPunches,
      checkIn: firstIn,
      checkOut: lastOut
    });
  };

  const handleSaveEditModal = async () => {
    if (!editingRecord || !editingRecord.staffId || !editingRecord.date) return;

    const clearsWorkTimes = editingRecord.status === 'Absent' || editingRecord.status === 'Leave' || editingRecord.status === 'Holiday' || editingRecord.status === 'Unmarked';
    const rawPunches = clearsWorkTimes
      ? []
      : (editingRecord.punches.length > 0
          ? editingRecord.punches
          : ((editingRecord.checkIn || editingRecord.checkOut)
              ? [{ in: editingRecord.checkIn || '', out: editingRecord.checkOut || '' }]
              : []));
    const updatedPunches = rawPunches;
    const firstIn = clearsWorkTimes
      ? ''
      : (updatedPunches.length > 0 ? (updatedPunches[0]?.in ?? '') : editingRecord.checkIn);
    const lastOut = clearsWorkTimes
      ? ''
      : (updatedPunches.length > 0 ? (updatedPunches[updatedPunches.length - 1]?.out ?? '') : editingRecord.checkOut);
    const isLateFlag = clearsWorkTimes ? false : Boolean(editingRecord.isLate);
    const lateMins = isLateFlag ? Math.max(0, Number(editingRecord.lateMinutes) || 0) : 0;
    const penaltyAmt = isLateFlag ? Math.max(0, Number(editingRecord.penaltyAmount) || 0) : 0;

    const payload = {
      status: editingRecord.status,
      check_in: firstIn,
      check_out: lastOut,
      checkIn: firstIn,
      checkOut: lastOut,
      punches: updatedPunches,
      isLate: isLateFlag,
      is_late: isLateFlag,
      lateMinutes: lateMins,
      late_minutes: lateMins,
      penaltyAmount: penaltyAmt,
      penalty_amount: penaltyAmt,
      warningNote: editingRecord.warningNote.trim(),
      warning_note: editingRecord.warningNote.trim(),
    };

    const targetKey = `${editingRecord.staffId}:${editingRecord.date}`;
    const existingMatch = editingRecord.id
      ? { id: editingRecord.id }
      : attendance.find(a => (a.staffId || a.staff_id) === editingRecord.staffId && a.date === editingRecord.date) ||
        (createdRecordIdRef.current[targetKey] ? { id: createdRecordIdRef.current[targetKey] } : undefined);

    if (existingMatch?.id) {
      await updateAttendance(existingMatch.id, payload);
    } else {
      const created = await addAttendance({
        staffId: editingRecord.staffId,
        staff_id: editingRecord.staffId,
        staffName: editingRecord.staffName,
        staff_name: editingRecord.staffName,
        date: editingRecord.date,
        ...payload
      });
      if (created?.id) {
        createdRecordIdRef.current[targetKey] = created.id;
      }
    }
    setEditingRecord(null);
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      case 'Present': return 'bg-emerald-100 text-emerald-700 border-emerald-200';
      case 'Absent': return 'bg-rose-100 text-rose-700 border-rose-200';
      case 'Half Day': return 'bg-amber-100 text-amber-700 border-amber-200';
      case 'Leave': return 'bg-primary/10 text-primary border-primary';
      case 'Holiday': return 'bg-violet-100 text-violet-700 border-violet-200';
      default: return 'bg-gray-100 text-gray-500 border-gray-200 border-dashed';
    }
  };

  const markAllPresent = async () => {
    const missing = dailyAttendance.filter(a => a.status === 'Unmarked');
    if (missing.length === 0) return;

    for (const m of missing) {
      await handleUpdateAttendance(m.id, {
        status: 'Present',
        checkIn: '09:00',
        checkOut: '18:00',
        punches: [{ in: '09:00', out: '18:00' }],
        isLate: false,
        lateMinutes: 0,
        penaltyAmount: 0,
        warningNote: ''
      });
    }
  };

  return (
    <div className="w-full relative space-y-6">
      {/* Header & Main Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Attendance</h1>
          <p className="text-xs text-gray-500 font-medium">
            Manage daily attendance & view historical employee records
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          {canManageAttendance && (
            <button
              type="button"
              onClick={() => handleOpenOverrideNewModal()}
              className="px-3.5 py-2 bg-primary hover:bg-primary/90 text-white rounded-xl text-xs font-bold shadow-md shadow-primary/20 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Override / Add Attendance
            </button>
          )}

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 bg-white/50 p-1.5 rounded-2xl border border-white/60 shadow-sm backdrop-blur-md">
          <button
            onClick={() => setActiveTab('daily')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'daily'
                ? 'bg-primary text-white shadow-md shadow-primary/20'
                : 'text-gray-600 hover:bg-white/50'
            }`}
          >
            <Calendar className="w-4 h-4" />
            Daily Entry
          </button>
          {canManageAttendance && (
            <button
              onClick={() => setActiveTab('employee')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === 'employee'
                  ? 'bg-primary text-white shadow-md shadow-primary/20'
                  : 'text-gray-600 hover:bg-white/50'
              }`}
            >
              <User className="w-4 h-4" />
              Employee Wise
            </button>
          )}
          <button
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'history'
                ? 'bg-primary text-white shadow-md shadow-primary/20'
                : 'text-gray-600 hover:bg-white/50'
            }`}
          >
            <History className="w-4 h-4" />
            Date-Wise Log
          </button>
        </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="glass-panel border border-white/60 rounded-2xl shadow-sm mb-6 p-3 sm:p-4 bg-white/40 backdrop-blur-md flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input 
            type="text" 
            placeholder="Search staff by name or role..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white/70 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-400"
          />
        </div>

        <div className="w-full sm:w-44 shrink-0">
          <SearchableSelect
            value={filterStatus}
            onChange={setFilterStatus}
            options={[
              { value: 'All', label: 'All Status' },
              { value: 'Unmarked', label: 'Unmarked' },
              { value: 'Present', label: 'Present' },
              { value: 'Absent', label: 'Absent' },
              { value: 'Half Day', label: 'Half Day' },
              { value: 'Leave', label: 'Leave' },
              { value: 'Holiday', label: 'Holiday' }
            ]}
          />
        </div>

        {activeTab === 'history' && canManageAttendance && (
          <>
            <div className="w-full sm:w-48 shrink-0">
              <SearchableSelect
                value={historyStaffId}
                onChange={setHistoryStaffId}
                options={sortSelectOptions([
                  { value: 'All', label: 'All Employees' },
                  ...displayStaff.map(s => ({ value: s.id, label: s.name }))
                ])}
              />
            </div>

            <div className="flex items-center gap-2 bg-white/70 border border-white/80 rounded-xl px-3 py-1.5 shrink-0 focus-within:ring-2 focus-within:ring-primary/50 transition-all">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider shrink-0">Dates:</span>
              <input 
                type="date"
                value={historyDateFrom}
                onChange={(e) => setHistoryDateFrom(e.target.value)}
                className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer"
                title="Date From"
              />
              <span className="text-gray-400 text-xs font-bold">to</span>
              <input 
                type="date"
                value={historyDateTo}
                onChange={(e) => setHistoryDateTo(e.target.value)}
                className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer"
                title="Date To"
              />
            </div>
          </>
        )}

        {(searchTerm !== '' || filterStatus !== 'All' || historyDateFrom !== '' || historyDateTo !== '' || historyStaffId !== 'All') && (
          <button 
            onClick={resetFilters}
            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 border border-rose-200"
          >
            <X className="w-3.5 h-3.5" />
            Clear Filters
          </button>
        )}
      </div>

      {/* TAB 1: DAILY ENTRY */}
      {activeTab === 'daily' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white/30 backdrop-blur-md p-4 rounded-2xl border border-white/60">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">Select Attendance Date:</span>
              <input 
                type="date" 
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="px-4 py-1.5 bg-white/80 border border-white/80 rounded-xl text-sm font-bold focus:outline-none focus:ring-2 focus:ring-primary/50 shadow-sm text-gray-800 cursor-pointer"
              />
            </div>
            {canManageAttendance && (
              <button 
                onClick={markAllPresent}
                className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
              >
                <CheckCircle className="w-4 h-4" />
                Mark All Unmarked Present
              </button>
            )}
          </div>

          {holidayOnSelectedDate && (
            <div className="flex items-center gap-3 px-4 py-3 bg-violet-50/90 border border-violet-200 text-violet-800 rounded-2xl text-xs font-semibold backdrop-blur-md shadow-xs animate-in fade-in duration-300">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-600 shrink-0" />
              <div className="flex-1">
                <span className="font-bold text-violet-950">🌴 Company Holiday: {holidayOnSelectedDate.name}</span>
                <span className="text-violet-600 ml-1.5 font-normal">({holidayOnSelectedDate.type} Holiday)</span>
                <span className="text-violet-700/80 block sm:inline sm:ml-2">— Attendance & punches on holidays are optional and do not affect Payroll working days or Employee of the Month scoring.</span>
              </div>
            </div>
          )}

          <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
            <div className="overflow-x-auto flex-1 p-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                    <th className="py-4 px-6">Employee</th>
                    <th className="py-4 px-6">Role</th>
                    <th className="py-4 px-6 text-center">First In</th>
                    <th className="py-4 px-6 text-center">Last Out</th>
                    <th className="py-4 px-6 text-center">Punch Sessions (Breaks)</th>
                    <th className="py-4 px-6 text-center">Present Time</th>
                    <th className="py-4 px-6 text-center">Status</th>
                    <th className="py-4 px-6 text-center">Quick Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {dailyAttendance.length > 0 ? (
                    dailyAttendance.map((record) => (
                      <tr key={record.id} className="hover:bg-white/60 transition-colors group">
                        <td className="py-4 px-6">
                          <span className="font-bold text-gray-800 text-sm">{record.name}</span>
                        </td>
                        <td className="py-4 px-6">
                          <span className="font-semibold text-gray-600 bg-gray-100/50 px-2 py-0.5 rounded text-[11px]">{record.role}</span>
                        </td>
                        <td className="py-4 px-6 text-center">
                          <input 
                            type="time"
                            value={record.checkIn}
                            onChange={(e) => {
                              const nextIn = e.target.value;
                              const nextPunches = record.punches && record.punches.length > 0
                                ? record.punches.map((p: any, idx: number) => idx === 0 ? { ...p, in: nextIn } : p)
                                : (nextIn ? [{ in: nextIn, out: record.checkOut || '' }] : []);
                              handleUpdateAttendance(record.id, {
                                status: record.status === 'Unmarked' ? 'Present' : record.status,
                                checkIn: nextIn,
                                punches: nextPunches,
                              });
                            }}
                            disabled={!canManageAttendance || record.status === 'Absent' || record.status === 'Leave' || record.status === 'Holiday'}
                            className="px-2 py-1 bg-white/50 border border-white/60 rounded text-xs focus:ring-1 focus:ring-primary/50 w-24 text-center disabled:opacity-50"
                          />
                        </td>
                        <td className="py-4 px-6 text-center">
                          <input 
                            type="time"
                            value={record.checkOut}
                            onChange={(e) => {
                              const nextOut = e.target.value;
                              const nextPunches = record.punches && record.punches.length > 0
                                ? record.punches.map((p: any, idx: number) => idx === record.punches.length - 1 ? { ...p, out: nextOut } : p)
                                : (record.checkIn || nextOut ? [{ in: record.checkIn || '', out: nextOut }] : []);
                              handleUpdateAttendance(record.id, {
                                status: record.status === 'Unmarked' ? 'Present' : record.status,
                                checkOut: nextOut,
                                punches: nextPunches,
                              });
                            }}
                            disabled={!canManageAttendance || record.status === 'Absent' || record.status === 'Leave' || record.status === 'Holiday'}
                            className="px-2 py-1 bg-white/50 border border-white/60 rounded text-xs focus:ring-1 focus:ring-primary/50 w-24 text-center disabled:opacity-50"
                          />
                        </td>
                        <td className="py-4 px-6 text-center">
                          {record.punches && record.punches.length > 0 ? (() => {
                            const displayPunch = record.punches.find((p: any) => !p.out) || record.punches[record.punches.length - 1];
                            return (
                              <div className="flex items-center justify-center gap-1.5 max-w-[200px] mx-auto relative group/popover">
                                {/* Show active or latest session */}
                                <span className={`px-2 py-0.5 border rounded text-[10px] font-mono whitespace-nowrap ${!displayPunch.out ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold' : 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                                  {displayPunch.in} - {displayPunch.out || 'Active'}
                                </span>
                              
                              {/* +N more badge if multiple sessions */}
                              {record.punches.length > 1 && (
                                <span className="px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded text-[10px] font-bold cursor-pointer whitespace-nowrap">
                                  +{record.punches.length - 1} more
                                </span>
                              )}

                              {/* Hover tooltip/popover showing all sessions */}
                              <div className="hidden group-hover/popover:flex flex-col gap-1.5 absolute bottom-full mb-2 z-30 bg-gray-900/95 text-white p-2.5 rounded-xl shadow-xl text-left border border-gray-700 min-w-[170px] pointer-events-none transition-all">
                                <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider border-b border-gray-800 pb-1">
                                  All Sessions ({record.punches.length})
                                </span>
                                {record.punches.map((p: any, idx: number) => (
                                  <div key={idx} className="flex items-center justify-between text-[11px] font-mono">
                                    <span className="text-gray-400">#{idx + 1}:</span>
                                    <span className="font-semibold text-emerald-400">{p.in} - {p.out || 'Active'}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })() : (
                            <span className="text-[11px] text-gray-400 italic">No punches</span>
                          )}
                        </td>
                        <td className="py-4 px-6 text-center">
                          {renderPresentTimeBadge(record.punches, record.checkIn, record.checkOut, record.workHours, selectedDate)}
                        </td>
                        <td className="py-4 px-6 text-center">
                          <div className="flex flex-col items-center justify-center gap-1">
                            <select 
                              value={record.status}
                              onChange={(e) => {
                                const nextStatus = e.target.value;
                                const clearTimes = nextStatus === 'Absent' || nextStatus === 'Leave' || nextStatus === 'Holiday' || nextStatus === 'Unmarked';
                                handleUpdateAttendance(record.id, { 
                                  status: nextStatus,
                                  ...(clearTimes ? { checkIn: '', checkOut: '', punches: [], isLate: false, lateMinutes: 0, penaltyAmount: 0 } : {})
                                });
                              }}
                              disabled={!canManageAttendance}
                              className={`px-2 py-1 rounded text-[10px] font-bold border uppercase tracking-wide cursor-pointer appearance-none text-center outline-none ${getStatusBadge(record.status)} disabled:opacity-75 disabled:cursor-not-allowed`}
                            >
                              <option value="Unmarked">Unmarked</option>
                              <option value="Present">Present</option>
                              <option value="Half Day">Half Day</option>
                              <option value="Leave">Leave</option>
                              <option value="Absent">Absent</option>
                              <option value="Holiday">Holiday</option>
                            </select>

                            {(record.isLate || record.lateMinutes > 0) && (
                              <span className="px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-md text-[10px] font-bold flex items-center gap-1 shadow-sm" title={record.warningNote || 'Late Punch-In Warning'}>
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                Late ({record.lateMinutes || 0}m)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-6 text-center">
                          {canManageAttendance && (
                            <div className="flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button 
                                onClick={() => handleUpdateAttendance(record.id, {
                                  status: 'Present',
                                  checkIn: record.checkIn || '09:00',
                                  checkOut: record.checkOut || '18:00',
                                  punches: record.punches && record.punches.length > 0 ? record.punches : [{ in: record.checkIn || '09:00', out: record.checkOut || '18:00' }],
                                  isLate: false,
                                  lateMinutes: 0,
                                  penaltyAmount: 0,
                                  warningNote: ''
                                })}
                                className="w-7 h-7 rounded bg-emerald-50 text-emerald-600 flex items-center justify-center hover:bg-emerald-100 cursor-pointer"
                                title="Mark Present (On Time)"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => handleUpdateAttendance(record.id, {
                                  status: 'Absent',
                                  checkIn: '',
                                  checkOut: '',
                                  punches: [],
                                  isLate: false,
                                  lateMinutes: 0,
                                  penaltyAmount: 0,
                                  warningNote: ''
                                })}
                                className="w-7 h-7 rounded bg-rose-50 text-rose-600 flex items-center justify-center hover:bg-rose-100 cursor-pointer"
                                title="Mark Absent"
                              >
                                <X className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => handleOpenEditModal(
                                  { ...record, id: record.attendanceId || undefined, staffId: record.id, staffName: record.name, date: selectedDate },
                                  record.id,
                                  record.name,
                                  selectedDate
                                )}
                                className="w-7 h-7 rounded bg-primary/10 text-primary flex items-center justify-center hover:bg-primary/20 cursor-pointer"
                                title="Override / Edit Record & Sessions"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <Calendar className="w-12 h-12 text-gray-300 mb-4" />
                          <p>No staff members found.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EMPLOYEE-WISE ATTENDANCE HISTORY */}
      {activeTab === 'employee' && canManageAttendance && (
        <div className="space-y-6">
          {/* Employee Selector Bar */}
          <div className="glass-panel p-5 rounded-2xl border border-white/60 bg-white/40 backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex-1 max-w-sm">
              <label className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-1 block">
                Select Employee:
              </label>
              <SearchableSelect
                value={selectedStaffId}
                onChange={setSelectedStaffId}
                options={displayStaff.map(s => ({ value: s.id, label: `${s.name} (${s.role})` }))}
              />
            </div>
            
            <div className="flex items-center gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-1 block">
                  Select Year:
                </label>
                <SearchableSelect
                  value={yearFilter}
                  onChange={setYearFilter}
                  options={availableYears.map(yr => ({ value: yr, label: yr }))}
                  className="w-32"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-1 block">
                  Select Month:
                </label>
                <SearchableSelect
                  value={monthFilter}
                  onChange={setMonthFilter}
                  options={[
                    { value: 'All', label: 'All Months' },
                    { value: '01', label: 'January' },
                    { value: '02', label: 'February' },
                    { value: '03', label: 'March' },
                    { value: '04', label: 'April' },
                    { value: '05', label: 'May' },
                    { value: '06', label: 'June' },
                    { value: '07', label: 'July' },
                    { value: '08', label: 'August' },
                    { value: '09', label: 'September' },
                    { value: '10', label: 'October' },
                    { value: '11', label: 'November' },
                    { value: '12', label: 'December' }
                  ]}
                  className="w-40"
                />
              </div>
            </div>
          </div>

          {/* Employee Attendance Summary Cards */}
          {employeeHistory.emp && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              <div className="glass-panel p-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 backdrop-blur-md">
                <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Present Days</span>
                <p className="text-2xl font-extrabold text-emerald-800 mt-1">{employeeHistory.summary.Present}</p>
              </div>
              <div className="glass-panel p-4 rounded-2xl border border-rose-100 bg-rose-50/40 backdrop-blur-md">
                <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">Absent Days</span>
                <p className="text-2xl font-extrabold text-rose-800 mt-1">{employeeHistory.summary.Absent}</p>
              </div>
              <div className="glass-panel p-4 rounded-2xl border border-amber-100 bg-amber-50/40 backdrop-blur-md">
                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Half Days</span>
                <p className="text-2xl font-extrabold text-amber-800 mt-1">{employeeHistory.summary['Half Day']}</p>
              </div>
              <div className="glass-panel p-4 rounded-2xl border border-primary/20 bg-primary/5 backdrop-blur-md">
                <span className="text-[10px] font-bold text-primary uppercase tracking-wider">Leave Taken</span>
                <p className="text-2xl font-extrabold text-primary mt-1">{employeeHistory.summary.Leave}</p>
              </div>
              <div className="glass-panel p-4 rounded-2xl border border-orange-200 bg-amber-50/70 backdrop-blur-md">
                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-600" /> Late Punch-Ins
                </span>
                <p className="text-2xl font-extrabold text-amber-900 mt-1">{employeeHistory.summary.LateCount}</p>
                {employeeHistory.summary.TotalPenalties > 0 && (
                  <span className="text-[10px] font-bold text-rose-600 block mt-0.5">
                    ₹{employeeHistory.summary.TotalPenalties} Penalty Total
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Employee Attendance History Table */}
          <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
            <div className="p-4 border-b border-gray-100 bg-white/30 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-gray-800 flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary" />
                Attendance Records for {employeeHistory.emp?.name} ({yearFilter} - {monthFilter === 'All' ? 'All Months' : (MONTH_NAMES[monthFilter] || monthFilter)})
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs text-gray-500 font-semibold">Total Logs: {employeeHistory.records.length}</span>
                {displayStaff.length > 1 && (
                  <button
                    type="button"
                    disabled={isDownloadingAllPdf || isDownloadingPdf}
                    onClick={async () => {
                      if (isDownloadingAllPdf) return;
                      setIsDownloadingAllPdf(true);
                      try {
                        const periodLabel = getAttendancePeriodLabel();
                        const htmlPages = displayStaff
                          .map(emp => computeEmployeeHistory(emp))
                          .filter(h => Boolean(h.emp))
                          .map(buildEmployeeAttendanceHtml);
                        if (htmlPages.length > 0) {
                          await downloadHtmlPagesAsPdf(htmlPages, `All Employees_${periodLabel} Attendance.pdf`);
                        }
                      } finally {
                        setIsDownloadingAllPdf(false);
                      }
                    }}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                    title={`Download combined Attendance PDF for all ${displayStaff.length} employees`}
                  >
                    {isDownloadingAllPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    {isDownloadingAllPdf ? 'Generating All...' : `All Employees PDF (${displayStaff.length})`}
                  </button>
                )}
                {employeeHistory.emp && (
                  <button
                    type="button"
                    disabled={isDownloadingPdf || isDownloadingAllPdf}
                    onClick={async () => {
                      if (isDownloadingPdf) return;
                      setIsDownloadingPdf(true);
                      try {
                        const periodLabel = getAttendancePeriodLabel();
                        const html = buildEmployeeAttendanceHtml(employeeHistory);
                        const empName = String(employeeHistory.emp!.name || 'Employee').trim();
                        await downloadHtmlAsPdf(html, `${empName}_${periodLabel} Attendance.pdf`);
                      } finally {
                        setIsDownloadingPdf(false);
                      }
                    }}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    {isDownloadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    {isDownloadingPdf ? 'Generating PDF...' : 'Download PDF'}
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto flex-1 p-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                    <th className="py-4 px-6">Date</th>
                    <th className="py-4 px-6">Day</th>
                    <th className="py-4 px-6 text-center">First In</th>
                    <th className="py-4 px-6 text-center">Last Out</th>
                    <th className="py-4 px-6 text-center">Punch Sessions (Breaks)</th>
                    <th className="py-4 px-6 text-center">Present Time</th>
                    <th className="py-4 px-6 text-center">Status</th>
                    {canManageAttendance && <th className="py-4 px-6 text-center">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {employeeHistory.records.length > 0 ? (
                    employeeHistory.records.map((rec) => {
                      const rawDate = String(rec.date || '').trim();
                      const dateObj = new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T00:00:00` : rawDate);
                      const dayName = isNaN(dateObj.getTime()) ? '-' : dateObj.toLocaleDateString('en-US', { weekday: 'long' });
                      const checkInVal = rec.checkIn ?? rec.check_in ?? '';
                      const checkOutVal = rec.checkOut ?? rec.check_out ?? '';
                      const workHoursVal = rec.workHours ?? rec.work_hours ?? 0;
                      const punches = rec.punches || (checkInVal ? [{ in: checkInVal, out: checkOutVal }] : []);

                      return (
                        <tr key={rec.id} className="hover:bg-white/60 transition-colors">
                          <td className="py-4 px-6 font-bold text-gray-800">{formatDate(rec.date, dateFormat)}</td>
                          <td className="py-4 px-6 font-medium text-gray-500">{dayName}</td>
                          <td className="py-4 px-6 text-center font-semibold text-gray-700">{checkInVal || '--:--'}</td>
                          <td className="py-4 px-6 text-center font-semibold text-gray-700">{checkOutVal || '--:--'}</td>
                          <td className="py-4 px-6 text-center">
                            {punches.length > 0 ? (() => {
                              const displayPunch = punches.find((p: any) => !p.out) || punches[punches.length - 1];
                              return (
                                <div className="flex items-center justify-center gap-1.5 max-w-[200px] mx-auto relative group/popover">
                                  <span className={`px-2 py-0.5 border rounded text-[10px] font-mono whitespace-nowrap ${!displayPunch.out ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold' : 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                                    {displayPunch.in} - {displayPunch.out || 'Active'}
                                  </span>
                                {punches.length > 1 && (
                                  <span className="px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded text-[10px] font-bold cursor-pointer whitespace-nowrap">
                                    +{punches.length - 1} more
                                  </span>
                                )}
                                <div className="hidden group-hover/popover:flex flex-col gap-1.5 absolute bottom-full mb-2 z-30 bg-gray-900/95 text-white p-2.5 rounded-xl shadow-xl text-left border border-gray-700 min-w-[170px] pointer-events-none transition-all">
                                  <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider border-b border-gray-800 pb-1">
                                    All Sessions ({punches.length})
                                  </span>
                                  {punches.map((p: any, idx: number) => (
                                    <div key={idx} className="flex items-center justify-between text-[11px] font-mono">
                                      <span className="text-gray-400">#{idx + 1}:</span>
                                      <span className="font-semibold text-emerald-400">{p.in} - {p.out || 'Active'}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })() : (
                              <span className="text-[11px] text-gray-400 italic">No punches</span>
                            )}
                          </td>
                          <td className="py-4 px-6 text-center">
                            {renderPresentTimeBadge(punches, checkInVal, checkOutVal, workHoursVal, rawDate)}
                          </td>
                          <td className="py-4 px-6 text-center">
                            <div className="flex flex-col items-center justify-center gap-1">
                              <span className={`px-2.5 py-1 rounded text-[10px] font-bold border uppercase tracking-wide inline-block ${getStatusBadge(rec.status)}`}>
                                {rec.status}
                              </span>
                              {(rec.isLate || rec.is_late || (rec.lateMinutes && rec.lateMinutes > 0)) && (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-md text-[10px] font-bold flex items-center gap-1 shadow-sm" title={rec.warningNote || rec.warning_note || 'Late Punch-In Warning'}>
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  Late ({rec.lateMinutes || rec.late_minutes || 0}m)
                                </span>
                              )}
                            </div>
                          </td>
                          {canManageAttendance && (
                            <td className="py-4 px-6 text-center">
                              <button
                                onClick={() => handleOpenEditModal(rec, employeeHistory.emp?.id, employeeHistory.emp?.name)}
                                className="px-2 py-1 rounded-lg text-primary hover:bg-primary/10 transition-colors inline-flex items-center gap-1 font-semibold text-xs border border-primary/20"
                                title="Edit Record"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={canManageAttendance ? 8 : 7} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <Calendar className="w-12 h-12 text-gray-300 mb-4" />
                          <p>No attendance records found for this employee in {monthFilter}.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DATE-WISE / MASTER LOG HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
            <div className="p-4 border-b border-gray-100 bg-white/30 flex items-center justify-between">
              <h3 className="font-bold text-gray-800 flex items-center gap-2">
                <History className="w-4 h-4 text-primary" />
                Date-Wise Master Attendance Log
              </h3>
              <span className="text-xs text-gray-500 font-semibold">Total Records: {allHistoryRecords.length}</span>
            </div>

            <div className="overflow-x-auto flex-1 p-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                    <th className="py-4 px-6">Date</th>
                    <th className="py-4 px-6">Employee</th>
                    <th className="py-4 px-6">Role</th>
                    <th className="py-4 px-6 text-center">First In</th>
                    <th className="py-4 px-6 text-center">Last Out</th>
                    <th className="py-4 px-6 text-center">Punch Sessions (Breaks)</th>
                    <th className="py-4 px-6 text-center">Present Time</th>
                    <th className="py-4 px-6 text-center">Status</th>
                    {canManageAttendance && <th className="py-4 px-6 text-center">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {allHistoryRecords.length > 0 ? (
                    allHistoryRecords.map((rec) => {
                      const checkInVal = rec.checkIn ?? rec.check_in ?? '';
                      const checkOutVal = rec.checkOut ?? rec.check_out ?? '';
                      const workHoursVal = rec.workHours ?? rec.work_hours ?? 0;
                      const punches = rec.punches || (checkInVal ? [{ in: checkInVal, out: checkOutVal }] : []);

                      return (
                        <tr key={rec.id} className="hover:bg-white/60 transition-colors">
                          <td className="py-4 px-6 font-bold text-gray-800">{formatDate(rec.date, dateFormat)}</td>
                          <td className="py-4 px-6 font-bold text-gray-800">{rec.staffName}</td>
                          <td className="py-4 px-6">
                            <span className="font-semibold text-gray-600 bg-gray-100/50 px-2 py-0.5 rounded text-[11px]">{rec.staffRole}</span>
                          </td>
                          <td className="py-4 px-6 text-center font-semibold text-gray-700">{checkInVal || '--:--'}</td>
                          <td className="py-4 px-6 text-center font-semibold text-gray-700">{checkOutVal || '--:--'}</td>
                          <td className="py-4 px-6 text-center">
                            {punches.length > 0 ? (() => {
                              const displayPunch = punches.find((p: any) => !p.out) || punches[punches.length - 1];
                              return (
                                <div className="flex items-center justify-center gap-1.5 max-w-[200px] mx-auto relative group/popover">
                                  <span className={`px-2 py-0.5 border rounded text-[10px] font-mono whitespace-nowrap ${!displayPunch.out ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold' : 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                                    {displayPunch.in} - {displayPunch.out || 'Active'}
                                  </span>
                                {punches.length > 1 && (
                                  <span className="px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded text-[10px] font-bold cursor-pointer whitespace-nowrap">
                                    +{punches.length - 1} more
                                  </span>
                                )}
                                <div className="hidden group-hover/popover:flex flex-col gap-1.5 absolute bottom-full mb-2 z-30 bg-gray-900/95 text-white p-2.5 rounded-xl shadow-xl text-left border border-gray-700 min-w-[170px] pointer-events-none transition-all">
                                  <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider border-b border-gray-800 pb-1">
                                    All Sessions ({punches.length})
                                  </span>
                                  {punches.map((p: any, idx: number) => (
                                    <div key={idx} className="flex items-center justify-between text-[11px] font-mono">
                                      <span className="text-gray-400">#{idx + 1}:</span>
                                      <span className="font-semibold text-emerald-400">{p.in} - {p.out || 'Active'}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })() : (
                              <span className="text-[11px] text-gray-400 italic">No punches</span>
                            )}
                          </td>
                          <td className="py-4 px-6 text-center">
                            {renderPresentTimeBadge(punches, checkInVal, checkOutVal, workHoursVal, String(rec.date || '').trim())}
                          </td>
                          <td className="py-4 px-6 text-center">
                            <div className="flex flex-col items-center justify-center gap-1">
                              <span className={`px-2.5 py-1 rounded text-[10px] font-bold border uppercase tracking-wide inline-block ${getStatusBadge(rec.status)}`}>
                                {rec.status}
                              </span>
                              {(rec.isLate || rec.is_late || (rec.lateMinutes && rec.lateMinutes > 0)) && (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-md text-[10px] font-bold flex items-center gap-1 shadow-sm" title={rec.warningNote || rec.warning_note || 'Late Punch-In Warning'}>
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  Late ({rec.lateMinutes || rec.late_minutes || 0}m)
                                </span>
                              )}
                            </div>
                          </td>
                          {canManageAttendance && (
                            <td className="py-4 px-6 text-center">
                              <button
                                onClick={() => handleOpenEditModal(rec, rec.staffId || rec.staff_id, rec.staffName)}
                                className="px-2 py-1 rounded-lg text-primary hover:bg-primary/10 transition-colors inline-flex items-center gap-1 font-semibold text-xs border border-primary/20"
                                title="Edit Record"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={canManageAttendance ? 9 : 8} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <Calendar className="w-12 h-12 text-gray-300 mb-4" />
                          <p>No historical attendance records found matching filters.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* EDIT / OVERRIDE ATTENDANCE MODAL */}
      {editingRecord && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white/95 backdrop-blur-xl border border-white/80 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-gray-100 p-5 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-primary/10 rounded-xl text-primary">
                  <Edit2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-gray-800 text-lg">Override / Edit Attendance</h3>
                  <p className="text-xs text-gray-500 font-medium">Update status, times, punch sessions & late penalties</p>
                </div>
              </div>
              <button
                type="button"
                title="Close"
                onClick={() => setEditingRecord(null)}
                className="p-1.5 hover:bg-gray-100 text-gray-400 hover:text-gray-600 rounded-xl transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs p-5 overflow-y-auto flex-1">
              {editingRecord.allowSelectEmployeeAndDate ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Employee</label>
                    <SearchableSelect
                      value={editingRecord.staffId}
                      onChange={(val) => handleOverrideTargetChange(val, editingRecord.date)}
                      options={displayStaff.map(s => ({ value: s.id, label: `${s.name} (${s.role})` }))}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Date</label>
                    <input
                      type="date"
                      value={editingRecord.date}
                      onChange={(e) => handleOverrideTargetChange(editingRecord.staffId, e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40 text-gray-800"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase">Employee</span>
                    <p className="font-bold text-gray-800 text-sm">{editingRecord.staffName}</p>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase">Date</span>
                    <p className="font-bold text-gray-800 text-sm">{editingRecord.date}</p>
                  </div>
                </div>
              )}

              <div>
                <label className="text-[10px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  Status
                </label>
                <select
                  value={editingRecord.status}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    const clearsTimes = nextStatus === 'Absent' || nextStatus === 'Leave' || nextStatus === 'Holiday' || nextStatus === 'Unmarked';
                    setEditingRecord({
                      ...editingRecord,
                      status: nextStatus,
                      ...(clearsTimes ? { isLate: false, lateMinutes: 0, penaltyAmount: 0 } : {})
                    });
                  }}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40 text-gray-800 shadow-sm"
                >
                  <option value="Present">Present</option>
                  <option value="Absent">Absent</option>
                  <option value="Half Day">Half Day</option>
                  <option value="Leave">Leave</option>
                  <option value="Holiday">Holiday</option>
                  <option value="Unmarked">Unmarked</option>
                </select>
              </div>

              {editingRecord.status !== 'Absent' && editingRecord.status !== 'Leave' && editingRecord.status !== 'Holiday' && editingRecord.status !== 'Unmarked' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                        First In (Overall Check-In)
                      </label>
                      <input
                        type="time"
                        value={editingRecord.checkIn}
                        onChange={(e) => {
                          const nextIn = e.target.value;
                          const nextPunches = editingRecord.punches.length > 0
                            ? editingRecord.punches.map((p, idx) => idx === 0 ? { ...p, in: nextIn } : p)
                            : ((nextIn || editingRecord.checkOut) ? [{ in: nextIn, out: editingRecord.checkOut || '' }] : []);
                          setEditingRecord({ ...editingRecord, checkIn: nextIn, punches: nextPunches });
                        }}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40 text-gray-800 shadow-sm"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                        Last Out (Overall Check-Out)
                      </label>
                      <input
                        type="time"
                        value={editingRecord.checkOut}
                        onChange={(e) => {
                          const nextOut = e.target.value;
                          const nextPunches = editingRecord.punches.length > 0
                            ? editingRecord.punches.map((p, idx) => idx === editingRecord.punches.length - 1 ? { ...p, out: nextOut } : p)
                            : ((nextOut || editingRecord.checkIn) ? [{ in: editingRecord.checkIn || '', out: nextOut }] : []);
                          setEditingRecord({ ...editingRecord, checkOut: nextOut, punches: nextPunches });
                        }}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40 text-gray-800 shadow-sm"
                      />
                    </div>
                  </div>

                  {/* Late / Penalty Admin Override */}
                  <div className="p-3 rounded-2xl border border-amber-200/70 bg-amber-50/40 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 font-bold text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingRecord.isLate}
                          onChange={(e) => setEditingRecord({
                            ...editingRecord,
                            isLate: e.target.checked,
                            ...(e.target.checked ? {} : { lateMinutes: 0, penaltyAmount: 0 })
                          })}
                          className="w-4 h-4 rounded text-primary focus:ring-primary/40"
                        />
                        <span>Mark as Late Punch-In</span>
                      </label>
                      {(editingRecord.isLate || editingRecord.penaltyAmount > 0) && (
                        <button
                          type="button"
                          onClick={() => setEditingRecord({
                            ...editingRecord,
                            isLate: false,
                            lateMinutes: 0,
                            penaltyAmount: 0,
                            warningNote: ''
                          })}
                          className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-lg text-[10px] font-bold transition-colors cursor-pointer"
                        >
                          Waive Late & Penalty
                        </button>
                      )}
                    </div>

                    {editingRecord.isLate && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase block mb-1">Late Minutes</label>
                          <input
                            type="number"
                            min={0}
                            value={editingRecord.lateMinutes}
                            onChange={(e) => setEditingRecord({ ...editingRecord, lateMinutes: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                            className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-mono font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-primary/50"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase block mb-1">Penalty (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={editingRecord.penaltyAmount}
                            onChange={(e) => setEditingRecord({ ...editingRecord, penaltyAmount: Math.max(0, parseFloat(e.target.value) || 0) })}
                            className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-mono font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-primary/50"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="text-[10px] font-bold text-gray-600 uppercase block mb-1">Override / Remark Note</label>
                      <input
                        type="text"
                        value={editingRecord.warningNote}
                        onChange={(e) => setEditingRecord({ ...editingRecord, warningNote: e.target.value })}
                        placeholder="Optional note (e.g. Approved late arrival by Admin)"
                        className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-1 focus:ring-primary/50"
                      />
                    </div>
                  </div>

                  {/* Punch & Break Sessions List Editor */}
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-primary" />
                        Punch & Break Sessions ({editingRecord.punches.length})
                      </label>
                      <button
                        type="button"
                        onClick={handleAddSession}
                        className="px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary font-bold rounded-lg text-[11px] transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Add Session
                      </button>
                    </div>

                    {editingRecord.punches.length > 0 ? (
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {editingRecord.punches.map((punch, idx) => (
                          <div key={idx} className="flex items-center gap-2 bg-gray-50/80 p-2.5 rounded-xl border border-gray-100">
                            <span className="text-[10px] font-bold text-gray-400 font-mono w-6">#{idx + 1}</span>
                            <div className="flex-1 grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[9px] font-bold text-gray-500 uppercase block mb-0.5">Punch In</span>
                                <input
                                  type="time"
                                  value={punch.in}
                                  onChange={(e) => handleSessionChange(idx, 'in', e.target.value)}
                                  className="w-full px-2 py-1 bg-white border border-gray-200 rounded-lg text-xs font-mono font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                              </div>
                              <div>
                                <span className="text-[9px] font-bold text-gray-500 uppercase block mb-0.5">Punch Out</span>
                                <input
                                  type="time"
                                  value={punch.out || ''}
                                  onChange={(e) => handleSessionChange(idx, 'out', e.target.value)}
                                  className="w-full px-2 py-1 bg-white border border-gray-200 rounded-lg text-xs font-mono font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-primary/50"
                                  placeholder="Active"
                                />
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteSession(idx)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors mt-3 cursor-pointer"
                              title="Delete session"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-4 bg-gray-50/50 rounded-xl border border-dashed border-gray-200 text-gray-400 text-xs">
                        No punch sessions recorded yet. Click "+ Add Session" to add one.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 p-5 pt-3 border-t border-gray-100 shrink-0">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEditModal}
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-white font-bold rounded-xl text-xs shadow-md shadow-primary/20 transition-all cursor-pointer"
              >
                Save Override
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
