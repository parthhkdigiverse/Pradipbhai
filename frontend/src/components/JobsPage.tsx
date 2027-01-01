import { useState, useMemo, useEffect, useRef } from 'react';
import { Search, Plus, X, Briefcase, Play, Edit, FilterX, Square, Clock, Mail, ChevronDown, ExternalLink, Link, Folder, CheckCircle2, Trash2, RotateCcw, MessageSquare, LayoutGrid, Pause, Eye, Printer, ArrowUpDown, ArrowUp, ArrowDown, Info, AlertCircle, Loader2 } from 'lucide-react';
import { useData, isPrintingJob } from '../context/DataContext';
import { useSettings } from '../context/SettingsContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate, parseJobStartTimeMs, formatPrintDays, formatTimelineDiff } from '../utils/dateFormatter';
import { istDateStr, istTimeHHMM, localDateStr, compareJobsByCreatedAsc } from '../utils/dateUtils';
import { calculateLatePunchIn } from '../utils/attendanceUtils';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';
import { QuickAddClientModal } from './QuickAddClientModal';
import { QuickAddProductModal } from './QuickAddProductModal';
import { JobDetailsModal } from './JobDetailsModal';
import { ResearchNotesModal } from './ResearchNotesModal';
import { SmartDatePicker } from './SmartDatePicker';
import { Pagination } from './Pagination';
import {
  RESEARCH_ACTIVITY_ID,
  formatResearchDailyTask,
  isResearchActivity,
  resolveActivityTitle,
} from '../utils/researchActivity';

interface LiveJobTimeCellProps {
  job: any;
  activeJobTracker: any;
  formatTime: (seconds: number) => string;
  formatStartTime: (job: any) => string;
  handleOpenDelayModal: (job: any) => void;
}

function LiveJobTimeCell({
  job,
  activeJobTracker,
  formatTime,
  formatStartTime,
  handleOpenDelayModal
}: LiveJobTimeCellProps) {
  const isProgress = job.status === 'Progress' || job.status === 'In Progress';
  const isPrint = isPrintingJob(job);
  const [showPopover, setShowPopover] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showPopover) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPopover]);

  const getTimeState = () => {
    const baseTracked = Number(job.trackedTime) || 0;
    if (!isProgress) return { totalSec: baseTracked, sessionSec: 0 };

    const now = Date.now();
    let sessionSec = 0;

    if (activeJobTracker && activeJobTracker.jobId === job.id && activeJobTracker.startTime) {
      sessionSec = Math.max(0, Math.floor((now - activeJobTracker.startTime) / 1000));
    } else if (job.startedAt) {
      const startMs = parseJobStartTimeMs(job.startedAt);
      if (startMs) {
        sessionSec = Math.max(0, Math.floor((now - startMs) / 1000));
      }
    }

    return {
      totalSec: baseTracked + sessionSec,
      sessionSec
    };
  };

  const [timeState, setTimeState] = useState(getTimeState);

  useEffect(() => {
    if (!isProgress) {
      setTimeState({ totalSec: Number(job.trackedTime) || 0, sessionSec: 0 });
      return;
    }
    setTimeState(getTimeState());
    const timer = setInterval(() => {
      setTimeState(getTimeState());
    }, 1000);
    return () => clearInterval(timer);
  }, [job.id, job.status, job.trackedTime, job.startedAt, isProgress, activeJobTracker?.jobId, activeJobTracker?.startTime]);

  const sinceStr = formatStartTime(job);
  const hasPreviousTracked = Number(job.trackedTime) > 0;

  // Dynamically compute estimated timeline & delay against live totalSec so that
  // when an in-progress job passes its estimated deadline, the alert displays in real time
  const timelineInfo = useMemo(() => {
    if (!job.estimatedTime) return { isExceeded: false, expectedText: '', diffText: '' };
    const val = parseFloat(job.estimatedTime) || 0;
    const unit = job.estimatedTimeUnit || (isPrint ? 'Days' : 'Hours');
    const expectedSeconds = unit === 'Days' ? val * 24 * 3600 : unit === 'Minutes' ? val * 60 : val * 3600;
    const currentTracked = isProgress ? timeState.totalSec : (Number(job.trackedTime) || 0);
    const isExceeded = expectedSeconds > 0 && currentTracked > expectedSeconds;
    const diffSecs = Math.max(0, currentTracked - expectedSeconds);
    const diffText = formatTimelineDiff(diffSecs, isPrint || unit === 'Days');
    return {
      isExceeded,
      expectedText: `${val} ${unit}`,
      diffText,
      expectedSeconds
    };
  }, [job.estimatedTime, job.estimatedTimeUnit, isProgress, timeState.totalSec, job.trackedTime, isPrint]);

  const displayTotal = isPrint ? formatPrintDays(timeState.totalSec) : formatTime(timeState.totalSec);
  const displaySession = isPrint ? formatPrintDays(timeState.sessionSec) : formatTime(timeState.sessionSec);
  const displayPrior = isPrint ? formatPrintDays(Number(job.trackedTime)) : formatTime(Number(job.trackedTime));

  const tooltipSummary = isPrint
    ? (isProgress 
        ? `Print Tracked: ${displayTotal}${timeState.totalSec > 0 ? ` (${formatTime(timeState.totalSec)})` : ''}${sinceStr ? ` • ${sinceStr}` : ''}`
        : `Print Tracked: ${displayTotal}`)
    : (isProgress && hasPreviousTracked 
        ? `Total: ${formatTime(timeState.totalSec)} (Session: ${formatTime(timeState.sessionSec)}, Prior: ${formatTime(Number(job.trackedTime))})` 
        : isProgress 
          ? `Session: ${formatTime(timeState.sessionSec)}` 
          : `Tracked: ${formatTime(job.trackedTime || 0)}`);

  return (
    <div className="relative inline-flex flex-col items-center justify-center gap-0.5" ref={popoverRef}>
      {/* Compact Main Row */}
      <div className="inline-flex items-center gap-1.5">
        <div 
          className={`inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full border transition-all ${
            isProgress 
              ? (isPrint ? 'bg-amber-50 text-amber-900 border-amber-300 shadow-xs font-bold' : 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-xs font-bold') 
              : 'bg-gray-50 text-gray-700 border-gray-200 font-medium'
          }`}
          title={tooltipSummary}
        >
          {isProgress ? (
            <>
              <span className="relative flex h-2 w-2 shrink-0">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isPrint ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75`}></span>
                <span className={`relative inline-flex rounded-full h-2 w-2 ${isPrint ? 'bg-amber-600' : 'bg-emerald-600'}`}></span>
              </span>
              {isPrint ? (
                <Printer className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span>{displayTotal}</span>
            </>
          ) : (
            <>
              {isPrint ? (
                <Printer className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              )}
              <span>{isPrint ? formatPrintDays(job.trackedTime || 0) : formatTime(job.trackedTime || 0)}</span>
            </>
          )}
        </div>

        {/* Info Icon Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowPopover(prev => !prev);
          }}
          className={`p-1 rounded-full transition-all cursor-pointer ${
            showPopover 
              ? (isPrint ? 'bg-amber-100 text-amber-900 ring-2 ring-amber-400/50' : 'bg-emerald-100 text-emerald-800 ring-2 ring-emerald-400/50')
              : 'text-gray-400 hover:text-emerald-700 hover:bg-gray-100'
          }`}
          title="Click to view full time breakdown"
          aria-label="View Time Breakdown"
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact Delay Alert (only shown if exceeded) */}
      {timelineInfo.isExceeded && (
        <div className="flex items-center gap-1 mt-0.5">
          <span 
            className="px-1.5 py-0.2 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-bold"
            title={`Exceeded estimated timeline by ${timelineInfo.diffText}`}
          >
            ⚠️ +{timelineInfo.diffText}
          </span>
          {job.delayReason ? (
            <button 
              onClick={(e) => { e.stopPropagation(); handleOpenDelayModal(job); }} 
              className="text-[9px] text-amber-800 bg-amber-50 hover:bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300 font-semibold max-w-[100px] truncate cursor-pointer transition-colors" 
              title={`Delay Reason: ${job.delayReason}`}
            >
              💬 {job.delayReason}
            </button>
          ) : (
            <button 
              onClick={(e) => { e.stopPropagation(); handleOpenDelayModal(job); }} 
              className="text-[9px] text-white bg-rose-500 hover:bg-rose-600 font-bold px-1.5 py-0.2 rounded shadow-xs cursor-pointer transition-all"
            >
              + Reason
            </button>
          )}
        </div>
      )}

      {/* Floating Detailed Info Popover Card */}
      {showPopover && (
        <div 
          onClick={(e) => e.stopPropagation()}
          className="absolute z-50 top-full mt-2 left-1/2 -translate-x-1/2 w-64 bg-white/95 backdrop-blur-md rounded-xl shadow-xl border border-gray-200/90 p-3 text-left animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-2 border-b border-gray-100 mb-2">
            <span className="text-[11px] font-bold text-gray-800 flex items-center gap-1.5">
              {isPrint ? <Printer className="w-3.5 h-3.5 text-amber-600" /> : <Clock className="w-3.5 h-3.5 text-emerald-600" />}
              {isPrint ? 'Printing Time Breakdown' : 'Time Breakdown'}
            </span>
            <button
              type="button"
              onClick={() => setShowPopover(false)}
              className="text-gray-400 hover:text-gray-600 p-0.5 rounded hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {/* Breakdown Rows */}
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between py-0.5">
              <span className="text-gray-500">Total Tracked:</span>
              <span className={`font-mono font-bold px-1.5 py-0.5 rounded border ${isPrint ? 'text-amber-800 bg-amber-50 border-amber-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>
                {displayTotal}
                {isPrint && timeState.totalSec > 0 && (
                  <span className="text-[10px] text-gray-400 font-normal ml-1">({formatTime(timeState.totalSec)})</span>
                )}
              </span>
            </div>

            {isProgress && (
              <>
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-gray-500">Current Session:</span>
                  <span className="font-mono font-semibold text-gray-800 flex items-center gap-1">
                    <span className={`h-1.5 w-1.5 rounded-full ${isPrint ? 'bg-amber-500' : 'bg-emerald-500'} animate-pulse`}></span>
                    {displaySession}
                  </span>
                </div>

                {sinceStr && (
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-gray-500">Started At:</span>
                    <span className="font-medium text-gray-700">{sinceStr}</span>
                  </div>
                )}

                {hasPreviousTracked && (
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-gray-500">Prior Sessions:</span>
                    <span className="font-mono text-gray-600">{displayPrior}</span>
                  </div>
                )}
              </>
            )}

            {timelineInfo.expectedText && (
              <div className="flex items-center justify-between py-0.5 border-t border-gray-100 pt-1.5 mt-1">
                <span className="text-gray-500">Estimated Timeline:</span>
                <span className="font-semibold text-gray-700">{timelineInfo.expectedText}</span>
              </div>
            )}

            <div className="flex items-center justify-between py-0.5">
              <span className="text-gray-500">Status:</span>
              {timelineInfo.isExceeded ? (
                <span className="font-bold text-rose-600 text-[10px] flex items-center gap-1">
                  ⚠️ Exceeded (+{timelineInfo.diffText})
                </span>
              ) : isProgress ? (
                <span className={`font-semibold ${isPrint ? 'text-amber-700' : 'text-emerald-600'} flex items-center gap-1`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${isPrint ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
                  In Progress
                </span>
              ) : (
                <span className="text-gray-500">Completed / Idle</span>
              )}
            </div>

            {/* Delay Reason Section inside Popover */}
            {timelineInfo.isExceeded && (
              <div className="pt-2 border-t border-gray-100 mt-1">
                <span className="block text-[10px] text-gray-500 font-medium mb-1">Delay Reason:</span>
                {job.delayReason ? (
                  <div 
                    onClick={() => { setShowPopover(false); handleOpenDelayModal(job); }}
                    className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded text-amber-900 text-[10px] cursor-pointer transition-colors"
                    title="Click to edit delay reason"
                  >
                    💬 {job.delayReason}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setShowPopover(false); handleOpenDelayModal(job); }}
                    className="w-full text-center py-1 bg-rose-500 hover:bg-rose-600 text-white rounded font-bold text-[10px] transition-colors cursor-pointer"
                  >
                    Add Delay Reason
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Role hierarchy helpers: Admin (Level 3) > Manager (Level 2) > Staff / Employee (Level 1)
export const getHierarchyLevel = (roleStr?: string): number => {
  const r = (roleStr || '').toLowerCase().trim();
  if (r.includes('admin')) return 3;
  if (r.includes('manager') || r.includes('lead')) return 2;
  return 1;
};

/** Admins and Managers can assign work to any rank (including Admins); Employees cannot assign upward. */
export const canAssignToRole = (assignerRole?: string, targetRole?: string): boolean => {
  const myLevel = getHierarchyLevel(assignerRole);
  if (myLevel >= 2) return true;
  return myLevel >= getHierarchyLevel(targetRole);
};

export const getRoleBadge = (roleStr?: string): string => {
  const level = getHierarchyLevel(roleStr);
  if (level === 3) return '👑';
  if (level === 2) return '💼';
  return '👥';
};

export const getRoleCategory = (roleStr?: string): string => {
  const level = getHierarchyLevel(roleStr);
  if (level === 3) return 'Admin';
  if (level === 2) return 'Manager';
  return 'Staff';
};

/**
 * Matches a job against the selected type filter toggles (`Designing`, `Printing`, or both for `Des+Print`).
 * Selecting `Designing` also includes the design half of `Des+Print` jobs; selecting `Printing`
 * also includes the printing half of `Des+Print` jobs.
 */
const matchesJobTypeFilter = (job: any, selectedTypes: string[]): boolean => {
  if (!selectedTypes.length) return true;
  const hasDesign = selectedTypes.includes('Designing');
  const hasPrint = selectedTypes.includes('Printing');
  if (hasDesign && hasPrint) {
    return job.type === 'Des+Print';
  }
  if (hasDesign) {
    return job.type === 'Designing' || (job.type === 'Des+Print' && !isPrintingJob(job));
  }
  if (hasPrint) {
    return job.type === 'Printing' || (job.type === 'Des+Print' && isPrintingJob(job));
  }
  return true;
};

export function JobsPage() {
  const { confirm } = useConfirm();
  const toast = useToast();
  const { jobs, addJob, updateJob, deleteJob, staff, clients, vendors, products, activeFilterIntent, setActiveFilterIntent, activeJobTracker, setActiveJobTracker, currentUserRole, currentUser, isPunchedIn, setIsPunchedIn, setPunchInTime, attendance, addAttendance, updateAttendance, hasPermission, openPunchInModal, addWorkLog, setIsPunchInModalOpen, fieldDuties, dailyProgressRecords, addDailyProgress, updateDailyProgress } = useData();
  const [pendingResearchSwitchJobId, setPendingResearchSwitchJobId] = useState<string | null>(null);
  const { officeStartTime, lateBufferMinutes, enableLatePenalty, latePenaltyAction, latePenaltyAmount, dateFormat } = useSettings();
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterClient, setFilterClient] = useState('All');
  const [filterStaff, setFilterStaff] = useState('All');
  const [filterProduct, setFilterProduct] = useState('All');
  const [filterBilling, setFilterBilling] = useState('All');
  const [filterTypes, setFilterTypes] = useState<string[]>([]);
  const toggleFilterType = (jobType: 'Designing' | 'Printing') => {
    setFilterTypes(prev =>
      prev.includes(jobType) ? prev.filter(t => t !== jobType) : [...prev, jobType]
    );
  };
  const [showOnlyReadyToSendPrint, setShowOnlyReadyToSendPrint] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);

  type SortKey = 'createdAt' | 'title' | 'type' | 'client' | 'status' | 'team' | 'dueDate' | 'trackedTime' | 'payment';
  type SortDirection = 'asc' | 'desc';

  const [sortKey, setSortKey] = useState<SortKey>('createdAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      if (key === 'createdAt' || key === 'dueDate' || key === 'trackedTime') {
        setSortDirection('desc');
      } else {
        setSortDirection('asc');
      }
    }
    setCurrentPage(1);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-gray-300 group-hover/th:text-gray-500 transition-colors shrink-0" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-primary shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-primary shrink-0" />
    );
  };

  // View-only job details modal state
  const [viewOnlyJob, setViewOnlyJob] = useState<any | null>(null);
  
  // Quick Add Client Modal State
  const [isQuickClientModalOpen, setIsQuickClientModalOpen] = useState(false);
  const [quickClientName, setQuickClientName] = useState('');
  
  // Quick Add Product Modal State
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [quickProductName, setQuickProductName] = useState('');
  
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Reset pagination to page 1 on any filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm, filterStatus, filterClient, filterStaff, filterProduct, 
    filterBilling, filterTypes, showOnlyReadyToSendPrint, filterDateFrom, 
    filterDateTo, activeFilterIntent
  ]);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [isSavingJob, setIsSavingJob] = useState(false);
  const [jobModalError, setJobModalError] = useState('');
  
  // Job Type for the modal (Designing, Printing, or Des+Print)
  const [newJobType, setNewJobType] = useState<'Designing' | 'Printing' | 'Des+Print'>('Designing');

  // Job Completion Modal States
  const [completionModalJobId, setCompletionModalJobId] = useState<string | null>(null);
  const [completionWorkLink, setCompletionWorkLink] = useState('');
  const [completionWorkLocation, setCompletionWorkLocation] = useState('');

  // Inline Cell Editing State
  const [inlineCell, setInlineCell] = useState<{ jobId: string; field: string } | null>(null);
  const [inlineValue, setInlineValue] = useState<string>('');

  const getAssignableStaff = (currentAssignedId?: string) => {
    const effectiveRole = currentUser?.role || currentUserRole || 'Employee';

    return staff
      .filter(s => {
        // Retain existing assignee so it does not get cleared or hidden
        if (currentAssignedId && s.id === currentAssignedId) return true;
        return canAssignToRole(effectiveRole, s.role);
      })
      .sort((a, b) => {
        const diff = getHierarchyLevel(b.role) - getHierarchyLevel(a.role);
        if (diff !== 0) return diff;
        return (a.name || '').localeCompare(b.name || '');
      });
  };

  const handleSaveInlineEdit = async (jobId: string, field: string, val: any) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;

    if (field === 'teamId' && val) {
      const targetStaff = staff.find(s => s.id === val);
      if (targetStaff) {
        const effectiveRole = currentUser?.role || currentUserRole || 'Employee';
        if (!canAssignToRole(effectiveRole, targetStaff.role) && job.teamId !== val) {
          toast.warning(`Hierarchy restriction: As a ${effectiveRole}, you cannot assign jobs upward to a ${targetStaff.role || 'higher rank'}.`);
          setInlineCell(null);
          return;
        }
      }
    }

    if (field === 'dueDate' && val && val !== (job.dueDate || '')) {
      const year = parseInt(val.split('-')[0], 10);
      if (isNaN(year) || year < 2000 || year > 2099) {
        toast.warning('Please select a valid deadline year between 2000 and 2099.');
        setInlineCell(null);
        return;
      }
      const todayStr = new Date().toISOString().split('T')[0];
      if (val < todayStr) {
        toast.warning('Deadline cannot be a past date. Please choose today or a future date.');
        setInlineCell(null);
        return;
      }
    }

    let patch: any = { [field]: val };
    if (field === 'totalAmount' || field === 'paidAmount') {
      const num = parseFloat(val) || 0;
      patch[field] = num;
      const total = field === 'totalAmount' ? num : (job.totalAmount || 0);
      const paid = field === 'paidAmount' ? num : (job.paidAmount || 0);
      patch.paymentStatus = total > 0 && paid >= total ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');
    }

    await updateJob(jobId, patch);
    setInlineCell(null);
  };

  useEffect(() => {
    if (activeFilterIntent && activeFilterIntent.page === 'jobs') {
      if (activeFilterIntent.filters) {
        const { status, type, billing, client, staff, product, searchTerm: sTerm, dateFrom, dateTo } = activeFilterIntent.filters;
        
        setFilterStatus(status !== undefined ? status : 'All');
        if (type === undefined || type === 'All' || !type) {
          setFilterTypes([]);
        } else if (type === 'Des+Print') {
          setFilterTypes(['Designing', 'Printing']);
        } else if (type === 'Only Designing' || type === 'Designing') {
          setFilterTypes(['Designing']);
        } else if (type === 'Only Printing' || type === 'Printing') {
          setFilterTypes(['Printing']);
        } else {
          setFilterTypes([]);
        }
        setFilterBilling(billing !== undefined ? billing : 'All');
        setFilterClient(client !== undefined ? client : 'All');
        setFilterStaff(staff !== undefined ? staff : 'All');
        setFilterProduct(product !== undefined ? product : 'All');
        setSearchTerm(sTerm !== undefined ? sTerm : '');
        setFilterDateFrom(dateFrom !== undefined ? dateFrom : '');
        setFilterDateTo(dateTo !== undefined ? dateTo : '');
      } else {
        const { filterKey, filterValue } = activeFilterIntent;
        if (filterKey === 'status' && filterValue) {
          setFilterStatus(filterValue);
          setFilterTypes([]);
        } else if (filterKey === 'billing' && filterValue) {
          setFilterBilling(filterValue);
          setFilterStatus('All');
        } else if (filterKey === 'type' && filterValue) {
          if (filterValue === 'All') {
            setFilterTypes([]);
          } else if (filterValue === 'Des+Print') {
            setFilterTypes(['Designing', 'Printing']);
          } else if (filterValue === 'Only Designing' || filterValue === 'Designing') {
            setFilterTypes(['Designing']);
          } else if (filterValue === 'Only Printing' || filterValue === 'Printing') {
            setFilterTypes(['Printing']);
          } else {
            setFilterTypes([]);
          }
          setFilterStatus('All');
        }
      }
      
      setActiveFilterIntent(null);
    }
  }, [activeFilterIntent, setActiveFilterIntent]);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    clientId: '',
    projectId: '',
    productId: '',
    printerId: '',
    teamId: '',
    dueDate: '',
    totalAmount: '',
    paidAmount: '',
    status: 'Pending',
    paymentStatus: 'Unpaid',
    vendorEmailSent: false,
    paymentOverride: null as { reason: string, approvedBy: string, approvedAt: string } | null,
    workLink: '',
    workLocation: '',
    estimatedTime: '',
    estimatedTimeUnit: 'Hours',
    delayReason: '',
    createdBy: ''
  });

  const [overrideReason, setOverrideReason] = useState('');
  const [delayModalJob, setDelayModalJob] = useState<any | null>(null);
  const [delayReasonInput, setDelayReasonInput] = useState('');

  const handleOpenWorkLocation = async (locationPath: string) => {
    if (!locationPath || !locationPath.trim()) return;
    const cleanPath = locationPath.trim().replace(/^["']|["']$/g, '');

    // Web links / HTTP / HTTPS / Drive URLs
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
      window.open(cleanPath, '_blank', 'noopener,noreferrer');
      return;
    }

    if (/^(www\.|drive\.google\.com|dropbox\.com|onedrive\.live\.com|docs\.google\.com)/i.test(cleanPath)) {
      window.open(`https://${cleanPath}`, '_blank', 'noopener,noreferrer');
      return;
    }

    // Format file URL scheme
    let fileUrl = cleanPath;
    if (cleanPath.startsWith('file://') || cleanPath.startsWith('smb://')) {
      fileUrl = cleanPath;
    } else if (cleanPath.startsWith('/')) {
      fileUrl = `file://${cleanPath}`;
    } else if (/^[a-zA-Z]:[\\/]/.test(cleanPath)) {
      fileUrl = `file:///${cleanPath.replace(/\\/g, '/')}`;
    } else if (cleanPath.startsWith('\\\\')) {
      fileUrl = `file:${cleanPath.replace(/\\/g, '/')}`;
    } else {
      fileUrl = `file:///${cleanPath.replace(/\\/g, '/')}`;
    }

    // 1. Copy path to clipboard
    try {
      await navigator.clipboard.writeText(cleanPath);
    } catch (e) {
      console.warn('Clipboard copy error:', e);
    }

    // 2. Attempt backend API call to launch native OS explorer (for local server or Electron)
    let openedViaBackend = false;
    try {
      const res = await fetch('/api/jobs/open-folder', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('authToken') || localStorage.getItem('token') || ''}`
        },
        body: JSON.stringify({ path: cleanPath })
      });
      const data = await res.json();
      if (data.status === 'url' && data.url) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
        return;
      }
      if (data.status === 'success') {
        openedViaBackend = true;
      }
    } catch (err) {
      console.warn('Backend open-folder error:', err);
    }

    // 3. Attempt browser window / protocol open for file:// URL
    try {
      const link = document.createElement('a');
      link.href = fileUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      try {
        window.open(fileUrl, '_blank');
      } catch {}
    }

    if (!openedViaBackend) {
      toast.info(`Folder path copied to clipboard!\n${cleanPath}\n\n(If your browser blocks local file:// URLs from web pages, paste the copied path into Finder or File Explorer)`, 'Folder Path Copied', 7000);
    }
  };

  const handleOpenDelayModal = (job: any) => {
    setDelayModalJob(job);
    setDelayReasonInput(job.delayReason || '');
  };

  const handleSaveDelayReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (delayModalJob) {
      await updateJob(delayModalJob.id, { delayReason: delayReasonInput.trim() });
      setDelayModalJob(null);
      setDelayReasonInput('');
    }
  };

  const getJobTimelineInfo = (job: any) => {
    if (!job.estimatedTime) return { isExceeded: false, expectedText: '', diffText: '' };
    const val = parseFloat(job.estimatedTime) || 0;
    const isPrint = isPrintingJob(job);
    const unit = job.estimatedTimeUnit || (isPrint ? 'Days' : 'Hours');
    const expectedSeconds = unit === 'Days' ? val * 24 * 3600 : unit === 'Minutes' ? val * 60 : val * 3600;
    const tracked = job.trackedTime || 0;
    const isExceeded = tracked > expectedSeconds;
    const diffSecs = Math.max(0, tracked - expectedSeconds);
    const diffText = formatTimelineDiff(diffSecs, isPrint || unit === 'Days');
    return {
      isExceeded,
      expectedText: `${val} ${unit}`,
      diffText,
      tracked,
      expectedSeconds
    };
  };

  const calculateDeadlineFromTimeline = (timeVal: string | number | undefined | null, timeUnit: string = 'Hours'): string => {
    if (timeVal === '' || timeVal === null || timeVal === undefined) return '';
    const num = parseFloat(String(timeVal));
    if (isNaN(num) || num <= 0) return '';

    const d = new Date();
    const unit = (timeUnit || 'Hours').toLowerCase();

    if (unit.startsWith('day')) {
      d.setDate(d.getDate() + Math.round(num));
    } else if (unit.startsWith('hour')) {
      if (num <= 8) {
        // Within standard 8-hour workday -> Due today
      } else {
        const addDays = Math.max(1, Math.ceil(num / 8) - 1);
        d.setDate(d.getDate() + addDays);
      }
    } else if (unit.startsWith('min')) {
      // Due today
    }

    return localDateStr(d);
  };

  const isEmployee = currentUserRole !== 'Admin' && currentUserRole !== 'Manager';
  const currentStaffId = currentUser?.id || staff.find(s => s.email?.toLowerCase() === (currentUser?.email || '').toLowerCase())?.id;
  const currentStaffName = currentUser?.name || staff.find(s => s.id === currentStaffId)?.name || '';

  // Des+Print jobs where the design is completed, but print has not been sent to vendor
  const desCompletedPrintPendingJobs = useMemo(() => {
    return jobs.filter(pJob => {
      const isPrint = pJob.type === 'Printing' || pJob.type === 'Des+Print' || pJob.title.includes('[PRINT]');
      if (!isPrint) return false;
      // Once print is in Progress or Completed, it is no longer awaiting dispatch
      if (pJob.status !== 'Pending') return false;
      if (pJob.vendorEmailSent) return false;

      // Find the corresponding design job
      let dJob = null;
      if (pJob.id.endsWith('-p')) {
        const dId = pJob.id.slice(0, -2) + '-d';
        dJob = jobs.find(j => j.id === dId);
      }
      if (!dJob && pJob.delayReason) {
        dJob = jobs.find(j => j.id === pJob.delayReason);
      }
      if (!dJob && pJob.title.includes('[PRINT]')) {
        const expectedDesignTitle = pJob.title.replace('[PRINT]', '[DESIGN]').trim().toLowerCase();
        dJob = jobs.find(j => j.title.trim().toLowerCase() === expectedDesignTitle);
      }
      if (!dJob && pJob.projectId) {
        dJob = jobs.find(j => 
          j.projectId === pJob.projectId && 
          j.clientId === pJob.clientId && 
          (j.title.includes('[DESIGN]') || j.type === 'Designing' || j.type === 'Des+Print') &&
          j.id !== pJob.id
        );
      }

      // Design must exist and be Completed or Done
      return Boolean(dJob && (dJob.status === 'Completed' || dJob.status === 'Done'));
    });
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    return jobs.filter(job => {
      // Employees only see jobs assigned to them or created by them
      if (isEmployee) {
        const isAssigned = (
          (currentStaffId && (job.teamId === currentStaffId || job.assignedStaffId === currentStaffId || job.assigned_staff_id === currentStaffId)) ||
          (currentStaffName && job.createdBy && job.createdBy.toLowerCase() === currentStaffName.toLowerCase()) ||
          (currentUser?.email && job.assignedStaffEmail && job.assignedStaffEmail.toLowerCase() === currentUser.email.toLowerCase())
        );
        if (!isAssigned) return false;
        // Hide Printing jobs that are awaiting the design phase completion
        if (job.status === 'Awaiting Design') return false;
      }

      const sLower = searchTerm.toLowerCase();
      const clientName = clients.find(c => c.id === job.clientId)?.company || '';
      const staffName = staff.find(s => s.id === job.teamId)?.name || '';
      const productName = products.find(p => p.id === job.productId)?.name || '';
      const printerName = vendors.find(v => v.id === job.printerId)?.name || '';
      
      const matchSearch = (job.title || '').toLowerCase().includes(sLower) || 
                          (job.description || '').toLowerCase().includes(sLower) ||
                          (job.status || '').toLowerCase().includes(sLower) ||
                          (!isEmployee && (job.paymentStatus || '').toLowerCase().includes(sLower)) ||
                          (job.type || '').toLowerCase().includes(sLower) ||
                          clientName.toLowerCase().includes(sLower) ||
                          staffName.toLowerCase().includes(sLower) ||
                          productName.toLowerCase().includes(sLower) ||
                          printerName.toLowerCase().includes(sLower) ||
                          (job.delayReason || '').toLowerCase().includes(sLower) ||
                          (!isEmployee && job.totalAmount && job.totalAmount.toString().includes(sLower));
      const matchStatus = filterStatus === 'All' || 
        job.status === filterStatus || 
        ((filterStatus === 'Progress' || filterStatus === 'In Progress') && (job.status === 'Progress' || job.status === 'In Progress')) ||
        ((filterStatus === 'Completed' || filterStatus === 'Done') && (job.status === 'Completed' || job.status === 'Done')) ||
        ((filterStatus === 'Hold' || filterStatus === 'On Hold') && (job.status === 'Hold' || job.status === 'On Hold'));
      const matchClient = filterClient === 'All' || job.clientId === filterClient;
      const matchStaff = filterStaff === 'All' || 
        (filterStaff === 'Unassigned' ? (!job.teamId && !job.assignedStaffId) : job.teamId === filterStaff);
      const matchProduct = filterProduct === 'All' || job.productId === filterProduct;
      const matchBilling = isEmployee || filterBilling === 'All' || job.paymentStatus === filterBilling;
      const matchType = matchesJobTypeFilter(job, filterTypes);
      
      const matchDateFrom = !filterDateFrom || (job.dueDate && new Date(job.dueDate) >= new Date(filterDateFrom));
      const matchDateTo = !filterDateTo || (job.dueDate && new Date(job.dueDate) <= new Date(filterDateTo));
      
      const matchReadyPrint = !showOnlyReadyToSendPrint || desCompletedPrintPendingJobs.some(rp => rp.id === job.id);

      return matchSearch && matchStatus && matchClient && matchStaff && matchProduct && matchBilling && matchType && matchDateFrom && matchDateTo && matchReadyPrint;
    });
  }, [jobs, isEmployee, currentStaffId, currentStaffName, currentUser, searchTerm, filterStatus, filterClient, filterStaff, filterProduct, filterBilling, filterTypes, filterDateFrom, filterDateTo, showOnlyReadyToSendPrint, desCompletedPrintPendingJobs]);

  const sortedJobs = useMemo(() => {
    if (!sortKey) return filteredJobs;
    const clientMap = new Map((clients || []).map(c => [c.id, (c.company || '').toLowerCase()]));
    const staffMap = new Map((staff || []).map(s => [s.id, (s.name || '').toLowerCase()]));

    return [...filteredJobs].sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      switch (sortKey) {
        case 'createdAt': {
          const cmp = compareJobsByCreatedAsc(a, b);
          return sortDirection === 'asc' ? cmp : -cmp;
        }
        case 'title':
          valA = (a.title || '').toLowerCase();
          valB = (b.title || '').toLowerCase();
          break;
        case 'type':
          valA = (a.type || '').toLowerCase();
          valB = (b.type || '').toLowerCase();
          break;
        case 'client':
          valA = clientMap.get(a.clientId) || '';
          valB = clientMap.get(b.clientId) || '';
          break;
        case 'status': {
          const statusOrder: Record<string, number> = {
            'progress': 1,
            'in progress': 1,
            'pending': 2,
            'awaiting design': 3,
            'hold': 4,
            'on hold': 4,
            'under review': 5,
            'completed': 6,
            'done': 6
          };
          const orderA = statusOrder[(a.status || '').toLowerCase()] || 99;
          const orderB = statusOrder[(b.status || '').toLowerCase()] || 99;
          if (orderA !== orderB) {
            return sortDirection === 'asc' ? orderA - orderB : orderB - orderA;
          }
          valA = (a.status || '').toLowerCase();
          valB = (b.status || '').toLowerCase();
          break;
        }
        case 'team':
          valA = staffMap.get(a.teamId) || '';
          valB = staffMap.get(b.teamId) || '';
          break;
        case 'dueDate':
          valA = a.dueDate || '';
          valB = b.dueDate || '';
          break;
        case 'trackedTime':
          valA = Number(a.trackedTime) || 0;
          valB = Number(b.trackedTime) || 0;
          break;
        case 'payment':
          valA = (a.paymentStatus || '').toLowerCase();
          valB = (b.paymentStatus || '').toLowerCase();
          break;
        default:
          return 0;
      }

      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDirection === 'asc' ? valA - valB : valB - valA;
      }

      const cmp = String(valA).localeCompare(String(valB));
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [filteredJobs, sortKey, sortDirection, clients, staff]);

  const paginatedJobs = useMemo(() => {
    return sortedJobs.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  }, [sortedJobs, currentPage, itemsPerPage]);

  const statusCounts = useMemo(() => {
    const baseJobs = jobs.filter(job => {
      if (isEmployee) {
        const isAssigned = (
          (currentStaffId && (job.teamId === currentStaffId || job.assignedStaffId === currentStaffId || job.assigned_staff_id === currentStaffId)) ||
          (currentStaffName && job.createdBy && job.createdBy.toLowerCase() === currentStaffName.toLowerCase()) ||
          (currentUser?.email && job.assignedStaffEmail && job.assignedStaffEmail.toLowerCase() === currentUser.email.toLowerCase())
        );
        if (!isAssigned) return false;
        if (job.status === 'Awaiting Design') return false;
      }

      return matchesJobTypeFilter(job, filterTypes);
    });

    return {
      All: baseJobs.length,
      Pending: baseJobs.filter(j => j.status === 'Pending').length,
      Progress: baseJobs.filter(j => j.status === 'Progress' || j.status === 'In Progress').length,
      'Under Review': baseJobs.filter(j => j.status === 'Under Review').length,
      Hold: baseJobs.filter(j => j.status === 'Hold' || j.status === 'On Hold').length,
      Completed: baseJobs.filter(j => j.status === 'Completed' || j.status === 'Done').length,
    };
  }, [jobs, isEmployee, currentStaffId, currentStaffName, currentUser, filterTypes]);

  const handleOpenModal = (jobType: 'Designing' | 'Printing' | 'Des+Print', jobId: string | null = null) => {
    setNewJobType(jobType);
    if (jobId) {
      const job = jobs.find(x => x.id === jobId);
      if (job) {
        const isPrint = isPrintingJob(job);
        const existingDue = job.dueDate || calculateDeadlineFromTimeline(job.estimatedTime, job.estimatedTimeUnit || (isPrint ? 'Days' : 'Hours')) || '';
        setFormData({
          title: job.title,
          description: job.description || '',
          clientId: job.clientId || '',
          projectId: job.projectId || '',
          productId: job.productId || '',
          printerId: job.printerId || '',
          teamId: job.teamId || '',
          dueDate: existingDue,
          totalAmount: !isEmployee && job.totalAmount !== undefined && job.totalAmount !== null ? job.totalAmount.toString() : '',
          paidAmount: !isEmployee && job.paidAmount !== undefined && job.paidAmount !== null ? job.paidAmount.toString() : '',
          status: job.status,
          paymentStatus: job.paymentStatus,
          vendorEmailSent: job.vendorEmailSent || false,
          paymentOverride: job.paymentOverride || null,
          workLink: job.workLink || '',
          workLocation: job.workLocation || '',
          estimatedTime: job.estimatedTime !== undefined && job.estimatedTime !== null ? String(job.estimatedTime) : '',
          estimatedTimeUnit: job.estimatedTimeUnit || (isPrint ? 'Days' : 'Hours'),
          delayReason: job.delayReason || '',
          createdBy: job.createdBy || ''
        });
        setEditingJobId(jobId);
        setNewJobType((job.type as 'Designing' | 'Printing' | 'Des+Print') || 'Designing');
        setOverrideReason('');
      }
    } else {
      setFormData({
        title: '',
        description: '',
        clientId: '',
        projectId: '',
        productId: '',
        printerId: '',
        teamId: '',
        dueDate: '',
        totalAmount: '',
        paidAmount: '',
        status: jobType === 'Printing' ? 'In Progress' : 'Pending',
        paymentStatus: 'Unpaid',
        vendorEmailSent: false,
        paymentOverride: null,
        workLink: '',
        workLocation: '',
        estimatedTime: '',
        estimatedTimeUnit: jobType === 'Printing' ? 'Days' : 'Hours',
        delayReason: '',
        createdBy: currentUser?.name || localStorage.getItem('userName') || ''
      });
      setEditingJobId(null);
      setOverrideReason('');
    }
    setJobModalError('');
    setIsSavingJob(false);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingJobId(null);
    setJobModalError('');
    setIsSavingJob(false);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingJob) return;
    setJobModalError('');

    const originalDueDate = editingJobId ? (jobs.find(j => j.id === editingJobId)?.dueDate || '') : '';
    if (formData.dueDate && (!editingJobId || formData.dueDate !== originalDueDate)) {
      const year = parseInt(formData.dueDate.split('-')[0], 10);
      if (isNaN(year) || year < 2000 || year > 2099) {
        toast.warning('Please enter a valid deadline year between 2000 and 2099.');
        return;
      }
      const todayStr = new Date().toISOString().split('T')[0];
      if (formData.dueDate < todayStr) {
        toast.warning('Deadline cannot be a past date. Please select today or a future date.');
        return;
      }
    }

    if (formData.teamId) {
      const targetStaff = staff.find(s => s.id === formData.teamId);
      if (targetStaff) {
        const effectiveRole = currentUser?.role || currentUserRole || 'Employee';
        const existingJob = editingJobId ? jobs.find(j => j.id === editingJobId) : null;
        if (!canAssignToRole(effectiveRole, targetStaff.role) && (!existingJob || existingJob.teamId !== formData.teamId)) {
          toast.warning(`Hierarchy restriction: As a ${effectiveRole}, you cannot assign jobs upward to a ${targetStaff.role || 'higher rank'}.`);
          return;
        }
      }
    }

    const existingJob = editingJobId ? jobs.find(j => j.id === editingJobId) : null;
    const total = isEmployee 
      ? (existingJob ? (existingJob.totalAmount || 0) : 0)
      : (parseFloat(formData.totalAmount) || 0);
    const paid = isEmployee 
      ? (existingJob ? (existingJob.paidAmount || 0) : 0)
      : (parseFloat(formData.paidAmount) || 0);
    const computedPaymentStatus = isEmployee
      ? (existingJob ? (existingJob.paymentStatus || 'Unpaid') : 'Unpaid')
      : (total > 0 && paid >= total ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid'));

    const jobData = {
      ...formData,
      printerId: newJobType === 'Designing' ? '' : formData.printerId,
      vendorEmailSent: newJobType === 'Designing' ? false : formData.vendorEmailSent,
      totalAmount: total,
      paidAmount: paid,
      estimatedTime: formData.estimatedTime ? parseFloat(formData.estimatedTime) : null,
      type: newJobType,
      paymentStatus: computedPaymentStatus,
      status: (!editingJobId && newJobType === 'Printing') ? 'In Progress' : (formData.status || 'Pending'),
    };

    setIsSavingJob(true);
    try {
      if (editingJobId) {
        const existingJob = jobs.find(j => j.id === editingJobId);
        const isProgressNow = jobData.status === 'Progress' || jobData.status === 'In Progress';
        const wasProgress = existingJob?.status === 'Progress' || existingJob?.status === 'In Progress';
        let updatedStartedAt = existingJob?.startedAt;
        let finalTracked = existingJob?.trackedTime || 0;

        if (isProgressNow && !wasProgress) {
          updatedStartedAt = new Date().toISOString();
        } else if (!isProgressNow && wasProgress) {
          const now = Date.now();
          const { elapsed } = await finalizeRunningSession(existingJob, now);
          finalTracked += elapsed;
          updatedStartedAt = null;
        }

        const creatorName = formData.createdBy?.trim() || currentUser?.name || localStorage.getItem('userName') || (currentUserRole === 'Admin' ? 'Admin' : 'Staff');

        await updateJob(editingJobId, {
          ...jobData,
          createdBy: formData.createdBy?.trim() || existingJob?.createdBy || creatorName,
          startedAt: updatedStartedAt,
          trackedTime: finalTracked
        });

        // Keep paired Des+Print counterpart billing synchronized when edited in JobsPage
        if (existingJob && (existingJob.type === 'Des+Print' || existingJob.id.endsWith('-d') || existingJob.id.endsWith('-p'))) {
          const eid = String(existingJob.id || '');
          const cleanBase = (existingJob.title || '').replace(/^\[(DESIGN|PRINT)\]\s*/i, '').trim().toLowerCase();
          const counterpart = jobs.find(other => {
            if (!other || other.id === existingJob.id) return false;
            const oid = String(other.id || '');
            if (eid.endsWith('-d') && oid === eid.slice(0, -2) + '-p') return true;
            if (eid.endsWith('-p') && oid === eid.slice(0, -2) + '-d') return true;
            if (existingJob.delayReason && String(existingJob.delayReason) === oid) return true;
            if (other.delayReason && String(other.delayReason) === eid) return true;
            const oBase = (other.title || '').replace(/^\[(DESIGN|PRINT)\]\s*/i, '').trim().toLowerCase();
            return other.clientId === existingJob.clientId && cleanBase && oBase === cleanBase && (other.type === 'Des+Print' || /^\[(DESIGN|PRINT)\]/i.test(other.title || ''));
          });
          if (counterpart && !isEmployee) {
            await updateJob(counterpart.id, {
              totalAmount: total,
              paidAmount: paid,
              paymentStatus: computedPaymentStatus,
            });
          }
        }
        toast.success('Job updated.');
      } else {
        const creatorName = formData.createdBy?.trim() || currentUser?.name || localStorage.getItem('userName') || (currentUserRole === 'Admin' ? 'Admin' : 'Staff');

        if (newJobType === 'Des+Print') {
          const batchTs = Date.now();
          const designJobId = `job-${batchTs}-d`;
          // Create Designing Job
          const designJob = {
            ...jobData,
            id: designJobId,
            createdBy: creatorName,
            createdAt: new Date().toISOString().split('T')[0],
            type: 'Des+Print',
            title: `[DESIGN] ${jobData.title}`
          };
          // Create Printing Job
          const printJob = {
            ...jobData,
            id: `job-${batchTs}-p`,
            createdBy: creatorName,
            createdAt: new Date().toISOString().split('T')[0],
            type: 'Des+Print',
            title: `[PRINT] ${jobData.title}`,
            status: 'Awaiting Design',
            delayReason: designJobId, // Use delayReason field to store the linked design job ID temporarily
            teamId: '' // Print job should remain unassigned initially
          };
          await addJob(designJob);
          await addJob(printJob);
          toast.success('Design & Printing jobs created.');
        } else {
          const isProgress = newJobType === 'Printing' || jobData.status === 'Progress' || jobData.status === 'In Progress';
          const newJob = {
            ...jobData,
            id: `job-${Date.now()}`,
            createdBy: creatorName,
            status: newJobType === 'Printing' ? 'In Progress' : (jobData.status || 'Pending'),
            startedAt: isProgress ? new Date().toISOString() : null,
            createdAt: new Date().toISOString().split('T')[0]
          };
          await addJob(newJob);
          toast.success('Job added.');
        }
      }
      handleCloseModal();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save job. Please try again.';
      setJobModalError(msg);
      toast.error(msg);
    } finally {
      setIsSavingJob(false);
    }
  };

  const logWorkSession = async (
    jobId: string,
    jobTitle: string,
    startTime: number,
    endTime: number,
    description?: string
  ) => {
    const duration = Math.max(0, Math.floor((endTime - startTime) / 1000));
    const trimmedDesc = String(description || '').trim();
    if (duration <= 0 && !trimmedDesc) return;
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';
    const todayStr = istDateStr(endTime);
    try {
      await addWorkLog({
        staff_id: loggedStaffId,
        staff_name: loggedStaffName,
        job_id: jobId,
        job_title: jobTitle || 'Job',
        date: todayStr,
        start_time: startTime,
        end_time: endTime,
        duration,
        hours: duration / 3600,
        ...(trimmedDesc ? { description: trimmedDesc } : {}),
      });
    } catch (err) {
      console.error('Failed to save work log:', err);
    }
  };

  const ensurePunchedIn = async (startingJobId?: string, startTime?: number) => {
    if (currentUserRole === 'Admin') return;
    const now = startTime || Date.now();
    const todayStr = istDateStr(now);
    const checkInStr = istTimeHHMM(now);
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';

    if (!isPunchedIn) {
      const existingRecord = attendance.find(a => (a.staffId || a.staff_id) === loggedStaffId && a.date === todayStr);

      if (existingRecord) {
        // Subsequent punch-in of the day: keep first punch-in's late status and penalties
        const existingPunches = existingRecord.punches || (existingRecord.checkIn ? [{ in: existingRecord.checkIn, out: existingRecord.checkOut }] : []);
        const closedPunches = existingPunches.map((p: any) => {
          if (!p.out) {
            return { ...p, out: checkInStr };
          }
          return p;
        });
        await updateAttendance(existingRecord.id, {
          status: existingRecord.status || 'Present',
          check_in: existingRecord.checkIn || existingRecord.check_in || checkInStr,
          punches: [...closedPunches, { in: checkInStr, out: '', jobId: startingJobId || null, jobStartedAt: startingJobId ? now : null }],
          is_late: existingRecord.isLate || existingRecord.is_late || false,
          late_minutes: existingRecord.lateMinutes || existingRecord.late_minutes || 0,
          penalty_amount: existingRecord.penaltyAmount || existingRecord.penalty_amount || 0,
          warning_note: existingRecord.warningNote || existingRecord.warning_note || '',
          is_punch: true
        });
      } else {
        // First punch-in of the day: calculate late status
        const loggedStaff = staff.find((s: any) => s.id === loggedStaffId || (s.email && s.email.toLowerCase() === currentUser?.email?.toLowerCase()));
        const effectiveStartTime = loggedStaff?.officeStartTime || loggedStaff?.office_start_time || (currentUser as any)?.officeStartTime || officeStartTime;

        const lateCalc = calculateLatePunchIn(
          checkInStr,
          effectiveStartTime,
          lateBufferMinutes,
          enableLatePenalty,
          latePenaltyAction,
          latePenaltyAmount
        );

        await addAttendance({
          staff_id: loggedStaffId,
          staff_name: loggedStaffName,
          date: todayStr,
          status: lateCalc.status || 'Present',
          check_in: checkInStr,
          check_out: '',
          punches: [{ in: checkInStr, out: '', jobId: startingJobId || null, jobStartedAt: startingJobId ? now : null }],
          is_late: lateCalc.isLate,
          late_minutes: lateCalc.lateMinutes,
          penalty_amount: lateCalc.penaltyAmount,
          warning_note: lateCalc.warningNote,
          is_punch: true
        });
      }
      setIsPunchedIn(true);
      setPunchInTime(now);
    } else if (startingJobId) {
      // Already punched in: sync active punch with current jobId so reload preserves it
      const existingRecord = attendance.find(a => (a.staffId || a.staff_id) === loggedStaffId && a.date === todayStr);
      if (existingRecord && existingRecord.punches) {
        const updatedPunches = existingRecord.punches.map((p: any) => {
          if (!p.out) return { ...p, jobId: startingJobId, jobStartedAt: now };
          return p;
        });
        await updateAttendance(existingRecord.id, { punches: updatedPunches });
      }
    }
  };

  const isPrintJob = (job: any) => {
    if (!job) return false;
    if (job.type === 'Printing' || job.type === 'Print') return true;
    if (typeof job.title === 'string' && (job.title.trim().startsWith('[PRINT]') || job.title.trim().startsWith('[Print]'))) {
      return true;
    }
    return false;
  };

  const handleStartTracker = async (jobId: string, researchNoteFromModal?: string) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;
    
    const client = clients.find(c => c.id === job.clientId);
    if (client && client.trafficLight === 'Red' && !job.paymentOverride) {
      toast.error('Cannot start work tracker for this Red client without advance or Partner override.', 'Payment Required');
      return;
    }

    if (
      researchNoteFromModal === undefined &&
      activeJobTracker &&
      activeJobTracker.jobId !== jobId &&
      isResearchActivity(activeJobTracker.jobId, fieldDuties)
    ) {
      setPendingResearchSwitchJobId(jobId);
      return;
    }

    const now = Date.now();
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';

    // 1. Ensure employee is clocked in (respecting IP / Hours / Geo PIN restrictions) BEFORE starting job tracker
    try {
      await ensurePunchedIn(jobId, now);
    } catch (err: any) {
      const msg = err?.message || 'Unable to punch in due to access restrictions.';
      if (typeof msg === 'string' && msg.toLowerCase().includes('pin code')) {
        toast.warning(`${msg}\n\nPlease enter your Location PIN code to continue.`);
        openPunchInModal?.();
      } else {
        toast.error(msg);
      }
      return;
    }

    // 2. If switching directly from an existing running job or field duty, log the previous session
    if (activeJobTracker && activeJobTracker.jobId !== jobId) {
      const elapsed = Math.max(0, Math.floor((now - activeJobTracker.startTime) / 1000));
      const prev = jobs.find((j: any) => j.id === activeJobTracker.jobId);
      if (prev) {
        const updatePayload: any = { 
          trackedTime: (prev.trackedTime || 0) + elapsed,
          status: 'Pending',
          startedAt: null
        };
        await updateJob(activeJobTracker.jobId, updatePayload);
        if (elapsed > 0) {
          await logWorkSession(prev.id, prev.title || 'Job', activeJobTracker.startTime, now);
        }
      } else if (
        activeJobTracker.jobId === RESEARCH_ACTIVITY_ID ||
        activeJobTracker.jobId.startsWith('activity-') ||
        activeJobTracker.jobId.startsWith('fd-')
      ) {
        const prevTitle = resolveActivityTitle(activeJobTracker.jobId, fieldDuties);
        const trimmedResearchNote = String(researchNoteFromModal || '').trim();
        if (elapsed > 0 || trimmedResearchNote) {
          await logWorkSession(
            activeJobTracker.jobId,
            prevTitle,
            activeJobTracker.startTime,
            now,
            trimmedResearchNote || undefined
          );
        }
        if (isResearchActivity(activeJobTracker.jobId, fieldDuties) && trimmedResearchNote) {
          try {
            const todayStr = istDateStr(now);
            const addedHours = elapsed > 0 ? (Number((elapsed / 3600).toFixed(1)) || 0.1) : 0;
            const taskEntry = formatResearchDailyTask(trimmedResearchNote, prevTitle);
            const existingProg = (dailyProgressRecords || []).find(
              (p: any) =>
                (p.employeeName || p.employee_name)?.toLowerCase() === loggedStaffName.toLowerCase() &&
                p.date === todayStr
            );
            if (existingProg) {
              const currentTasksDone = Array.isArray(existingProg.tasksDone || existingProg.tasks_done)
                ? existingProg.tasksDone || existingProg.tasks_done
                : [];
              await updateDailyProgress(existingProg.id, {
                tasks_done: Array.from(new Set([...currentTasksDone, taskEntry])),
                hours_logged: Number(
                  ((existingProg.hoursLogged || existingProg.hours_logged || 0) + addedHours).toFixed(1)
                ),
              });
            } else {
              await addDailyProgress({
                employee_name: loggedStaffName,
                role: currentUser?.role || 'Staff Member',
                date: todayStr,
                tasks_done: [taskEntry],
                tasks_pending: [],
                hours_logged: addedHours,
                verification_status: 'Pending',
                rating: 0,
              });
            }
          } catch (err) {
            console.error('Failed to auto-sync research to daily progress:', err);
          }
        }
      }
    }

    // 3. Set new active tracker
    setActiveJobTracker({ jobId, startTime: now });
    setIsPunchInModalOpen(false);

    // 4. Update clicked job to Progress in DB
    await updateJob(jobId, { status: 'Progress', startedAt: new Date(now).toISOString() });

    // 5. If this is an in-office design job, pause any other in-office jobs assigned to this employee
    if (!isPrintJob(job)) {
      const otherProgressJobs = jobs.filter((j: any) => 
        j.id !== jobId && 
        (j.status === 'Progress' || j.status === 'In Progress') && 
        !isPrintJob(j) &&
        (currentUserRole === 'Admin' || currentUserRole === 'Manager' || j.assignedTo === currentStaffName || j.assigned_to === currentStaffName || j.teamId === loggedStaffId)
      );
      for (const prevJob of otherProgressJobs) {
        let prevElapsed = 0;
        if (prevJob.startedAt) {
          const sMs = parseJobStartTimeMs(prevJob.startedAt);
          if (sMs) {
            prevElapsed = Math.max(0, Math.floor((now - sMs) / 1000));
          }
        }
        const updatedTracked = (prevJob.trackedTime || 0) + prevElapsed;
        await updateJob(prevJob.id, { 
          status: 'Pending', 
          startedAt: null,
          trackedTime: updatedTracked
        });
        if (prevElapsed > 0) {
          await logWorkSession(prevJob.id, prevJob.title || 'Job', parseJobStartTimeMs(prevJob.startedAt) || now, now);
        }
      }
    }
  };

  const clearPunchJobFromAttendance = async (targetJobId: string, now: number) => {
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const todayStr = istDateStr(now);
    const myAtts = attendance.filter(a => (a.staffId || a.staff_id) === loggedStaffId);
    const existingAtt =
      myAtts.find(a => a.date === todayStr && Array.isArray(a.punches) && a.punches.some((p: any) => !p.out)) ||
      [...myAtts]
        .filter(a => Array.isArray(a.punches) && a.punches.some((p: any) => !p.out))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] ||
      myAtts.find(a => a.date === todayStr);
    if (existingAtt && Array.isArray(existingAtt.punches)) {
      const hasMatchingPunch = existingAtt.punches.some((p: any) => !p.out && p.jobId === targetJobId);
      if (hasMatchingPunch) {
        const updatedPunches = existingAtt.punches.map((p: any) =>
          !p.out && p.jobId === targetJobId ? { ...p, jobId: null, jobStartedAt: null } : p
        );
        await updateAttendance(existingAtt.id, { punches: updatedPunches });
      }
    }
  };

  /**
   * Finalizes an active/in-progress job tracking session once:
   * clears any matching attendance punch and activeJobTracker, logs the work session, and returns elapsed seconds.
   */
  const finalizeRunningSession = async (targetJob: any, now: number = Date.now()): Promise<{ elapsed: number }> => {
    if (!targetJob) return { elapsed: 0 };
    const isRunning = targetJob.status === 'Progress' || targetJob.status === 'In Progress' || activeJobTracker?.jobId === targetJob.id;
    if (!isRunning) return { elapsed: 0 };

    let elapsed = 0;
    let sessionStart = now;
    if (activeJobTracker && activeJobTracker.jobId === targetJob.id) {
      sessionStart = activeJobTracker.startTime;
      elapsed = Math.floor((now - sessionStart) / 1000);
    } else if (targetJob.startedAt) {
      const parsedStart = parseJobStartTimeMs(targetJob.startedAt);
      if (parsedStart) {
        sessionStart = parsedStart;
        elapsed = Math.floor((now - sessionStart) / 1000);
      }
    }
    elapsed = Math.max(0, elapsed);

    await clearPunchJobFromAttendance(targetJob.id, now);
    if (activeJobTracker?.jobId === targetJob.id) {
      setActiveJobTracker(null);
    }

    if (elapsed > 0) {
      await logWorkSession(targetJob.id, targetJob.title || 'Job', sessionStart, now);
    }
    return { elapsed };
  };

  const handleApproveJobByAdmin = async (jobId: string) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;

    const client = clients.find(c => c.id === job.clientId);
    if (client && client.trafficLight === 'Red' && !job.paymentOverride) {
      toast.error('Work is blocked for this Red client until an advance is recorded or a Partner override is provided.', 'Payment Required');
      return;
    }
    if (client && client.trafficLight === 'Yellow' && job.paidAmount < job.totalAmount) {
      toast.warning('Delivery/Completion is blocked for this Yellow client until full payment is received.', 'Balance Pending');
      return;
    }

    const { elapsed: extraElapsed } = await finalizeRunningSession(job, Date.now());
    const finalTracked = (job?.trackedTime || 0) + extraElapsed;

    try {
      await updateJob(jobId, { status: 'Completed', trackedTime: finalTracked, startedAt: null });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to mark job as Completed.');
      return;
    }
    if (currentUserRole !== 'Admin' && currentUserRole !== 'Manager') {
      setTimeout(() => openPunchInModal(), 200);
    }

    // Wake up linked Printing jobs only when approving the Designing job (never reset a Print job itself or an already active/completed job)
    const isPrintJob = /\[PRINT\]/i.test(job.title || '') || jobId.endsWith('-p') || job.type === 'Printing';
    if (!isPrintJob && (job.type === 'Designing' || job.type === 'Des+Print')) {
      const linkedPrintJobs = jobs.filter(j =>
        j.id !== jobId &&
        j.status === 'Awaiting Design' &&
        (j.delayReason === jobId || (jobId.endsWith('-d') && j.id === jobId.replace(/-d$/, '-p')))
      );
      for (const pJob of linkedPrintJobs) {
        // In Des+Print, print jobs should NOT go to 'In Progress' automatically; they stay 'Pending' ready to be sent to print
        await updateJob(pJob.id, { status: 'Pending', startedAt: null });
      }
    }

    // Auto-create Printing job when a Designing job of a Des+Print project is approved
    if (job.type === 'Designing' && job.projectId) {
      const client = clients.find((c: any) => c.id === job.clientId);
      const project = client?.projects?.find((p: any) => p.name === job.projectId);
      if (project && project.category === 'Des+Print') {
        const printingJobExists = jobs.some(
          j => j.projectId === job.projectId &&
               j.clientId === job.clientId &&
               (j.type === 'Printing' || j.type === 'Des+Print')
        );
        if (!printingJobExists) {
          const newPrintingJob = {
            id: Math.random().toString(36).substr(2, 9),
            createdBy: 'System (Auto)',
            createdAt: new Date().toISOString().split('T')[0],
            title: `[PRINT] ${job.title.replace(/^\[DESIGN\]\s*/i, '')}`,
            type: 'Des+Print',
            clientId: job.clientId,
            projectId: job.projectId,
            status: 'Pending', // In Des+Print, print job stays Pending until sent to print!
            startedAt: null,
            teamId: '',
            dueDate: project.deadline || '',
            paymentStatus: 'Unpaid',
            totalAmount: 0,
            paidAmount: 0,
            printerId: '',
            productId: job.productId || '',
            trackedTime: 0,
            workLink: job.workLink || '',
            workLocation: job.workLocation || ''
          };
          try {
            await addJob(newPrintingJob);
          } catch (err: any) {
            toast.error(err?.message || 'Failed to auto-create printing job.');
          }
        }
      }
    }
  };

  const handleRejectJobForRevision = async (jobId: string) => {
    const feedback = prompt('Enter revision feedback / notes for the employee:');
    if (feedback !== null) {
      await updateJob(jobId, {
        status: 'Progress',
        startedAt: new Date().toISOString(),
        delayReason: feedback.trim() ? `Revision Requested: ${feedback.trim()}` : 'Revision Requested by Manager/Admin'
      });
    }
  };

  const updateJobStatus = async (id: string, status: string) => {
    const job = jobs.find(j => j.id === id);
    if (!job) return;

    if ((job.status === 'Completed' || job.status === 'Done') && currentUserRole !== 'Admin' && currentUserRole !== 'Manager') {
      toast.warning('Completed jobs are locked and cannot be modified by employees.');
      return;
    }

    if (status !== 'Pending') {
      const client = clients.find(c => c.id === job.clientId);
      if (client && client.trafficLight === 'Red' && !job.paymentOverride) {
        toast.error('Work is blocked for this Red client until an advance is recorded or a Partner override is provided.', 'Payment Required');
        return;
      }
    }

    if (status === 'Progress' || status === 'In Progress') {
      await handleStartTracker(id);
      return;
    }

    if (status === 'Done' || status === 'Completed' || status === 'Under Review') {
      if (status === 'Done' || status === 'Completed') {
        if (currentUserRole === 'Admin' || currentUserRole === 'Manager') {
          await handleApproveJobByAdmin(id);
          return;
        } else {
          toast.warning('Only Admins or Managers can approve and mark a job as Completed.');
          return;
        }
      }
      setCompletionModalJobId(id);
      setCompletionWorkLink(job.workLink || '');
      setCompletionWorkLocation(job.workLocation || '');
      return;
    }

    try {
      if (job.status === 'Progress' || job.status === 'In Progress') {
        const { elapsed } = await finalizeRunningSession(job, Date.now());
        await updateJob(id, { status, trackedTime: (job.trackedTime || 0) + elapsed, startedAt: null });
        return;
      }

      await updateJob(id, { status });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update job status.');
    }
  };

  const handleSaveCompletionModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completionWorkLink.trim() && !completionWorkLocation.trim()) {
      toast.warning('At least one field is required: please provide either a Work Output Link or a Storage Location/Notes to submit this job for review.');
      return;
    }
    if (completionModalJobId) {
      const targetId = completionModalJobId;
      const targetJob = jobs.find(j => j.id === targetId);
      const { elapsed } = await finalizeRunningSession(targetJob, Date.now());

      await updateJob(targetId, {
        status: 'Under Review',
        workLink: completionWorkLink.trim(),
        workLocation: completionWorkLocation.trim(),
        trackedTime: (targetJob?.trackedTime || 0) + elapsed,
        startedAt: null
      });

      setCompletionModalJobId(null);
      if (currentUserRole !== 'Admin' && currentUserRole !== 'Manager') {
        setTimeout(() => openPunchInModal(), 200);
      }
    }
  };

  const handleStopTracker = async (jobId: string) => {
    const targetJob = jobs.find(j => j.id === jobId);
    const now = Date.now();
    let elapsed = 0;
    let sessionStart = now;

    if (activeJobTracker && activeJobTracker.jobId === jobId) {
      sessionStart = activeJobTracker.startTime;
      elapsed = Math.floor((now - sessionStart) / 1000);
    } else if (targetJob?.startedAt) {
      sessionStart = parseJobStartTimeMs(targetJob.startedAt) || Date.now();
      elapsed = Math.floor((now - sessionStart) / 1000);
    }
    elapsed = Math.max(0, elapsed);
    const newTracked = (targetJob?.trackedTime || 0) + elapsed;

    // 1. Add completed session to workLogs
    if (elapsed > 0 && targetJob) {
      await logWorkSession(targetJob.id, targetJob.title || 'Job', sessionStart, now);
    }

    // 2. Clear active punch jobId in attendance
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const todayStr = istDateStr(now);
    const myAtts = attendance.filter(a => (a.staffId || a.staff_id) === loggedStaffId);
    const existingAtt =
      myAtts.find(a => a.date === todayStr && Array.isArray(a.punches) && a.punches.some((p: any) => !p.out)) ||
      [...myAtts]
        .filter(a => Array.isArray(a.punches) && a.punches.some((p: any) => !p.out))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] ||
      myAtts.find(a => a.date === todayStr);
    if (existingAtt && existingAtt.punches) {
      const updatedPunches = existingAtt.punches.map((p: any) => {
        if (!p.out) return { ...p, jobId: null, jobStartedAt: null };
        return p;
      });
      await updateAttendance(existingAtt.id, { punches: updatedPunches });
    }

    // 3. Update job in DB
    await updateJob(jobId, { trackedTime: newTracked, status: 'Pending', startedAt: null });

    // 4. Clear active tracker
    setActiveJobTracker(null);

    // 5. Open modal for employee so they select their next job or punch out
    if (isEmployee) {
      openPunchInModal();
    }

    const updatedJob = targetJob ? { ...targetJob, trackedTime: newTracked, status: 'Pending', startedAt: null } : null;
    if (updatedJob) {
      const info = getJobTimelineInfo(updatedJob);
      if (info.isExceeded && !updatedJob.delayReason) {
        setTimeout(() => handleOpenDelayModal(updatedJob), 300);
      }
    }
  };

  const toggleVendorEmailSent = async (jobId: string) => {
    const job = jobs.find((j: any) => j.id === jobId);
    if (job) await updateJob(jobId, { vendorEmailSent: !job.vendorEmailSent });
  };

  const formatStartTime = (job: any) => {
    const timeVal = job.startedAt || (job.createdAt && job.createdAt.includes('T') ? job.createdAt : null);
    if (!timeVal) return '';
    const ms = parseJobStartTimeMs(timeVal);
    if (!ms) return '';
    const d = new Date(ms);
    const isToday = new Date().toDateString() === d.toDateString();
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    return isToday ? `Since ${timeStr}` : `Since ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
  };

  const formatTime = (seconds: number) => {
    const total = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const formatBadgeCount = (count: number) => {
    if (!count || count <= 0) return '0';
    if (count < 1000) return count.toString();
    if (count < 10000) {
      const formatted = (count / 1000).toFixed(1).replace(/\.0$/, '');
      return `${formatted}k`;
    }
    if (count < 1000000) {
      return `${Math.round(count / 1000)}k`;
    }
    return `${(count / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  };

  const getClientName = (id: string) => clients.find(c => c.id === id)?.company || 'Unknown Client';
  const getProjectName = (clientId: string, projectId: string) => {
    if (!clientId || !projectId) return null;
    const client = clients.find(c => c.id === clientId);
    if (!client || !client.projects) return null;
    // Projects in data might just be an array of objects. We need to match by index or name.
    // If the jobs data stores projectId as a string (e.g. index), let's parse it or match it. 
    // Wait, the projects in mock data don't have IDs, they are just in an array. Let's use the project name as the ID/value.
    const project = client.projects.find((p: any) => p.name === projectId);
    return project ? project.name : projectId; // Fallback to raw string if it's already the name
  };
  const getStaffName = (id: string) => staff.find(s => s.id === id)?.name || 'Unassigned';

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setFilterClient('All');
    setFilterStaff('All');
    setFilterProduct('All');
    setFilterBilling('All');
    setFilterTypes([]);
    setFilterDateFrom('');
    setFilterDateTo('');
    setShowOnlyReadyToSendPrint(false);
  };

  return (
    <div className="w-full relative">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Jobs Dashboard</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {hasPermission(currentUserRole, 'Create Job') && (
            <>
              <button 
                onClick={() => handleOpenModal('Designing')}
                className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Add New</span> Designing Job
              </button>
              <button 
                onClick={() => handleOpenModal('Printing')}
                className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-sm font-bold shadow-md shadow-amber-400/20 hover:shadow-lg hover:shadow-amber-400/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Add New</span> Printing Job
              </button>
              <button 
                onClick={() => handleOpenModal('Des+Print')}
                className="px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-bold shadow-md shadow-purple-400/20 hover:shadow-lg hover:shadow-purple-400/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Add New</span> Des+Print Job
              </button>
            </>
          )}
        </div>
      </div>

      {/* Admin/Manager Review Required Alert Banner */}
      {(currentUserRole === 'Admin' || currentUserRole === 'Manager') && jobs.filter(j => j.status === 'Under Review').length > 0 && (
        <div className="bg-amber-500/15 border border-amber-500/30 rounded-2xl p-4 mb-4 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-md">
              <Clock className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h4 className="font-bold text-amber-900 text-sm">
                🔍 {jobs.filter(j => j.status === 'Under Review').length} Job(s) Pending Manager & Admin Review
              </h4>
              <p className="text-xs text-amber-800 font-medium mt-0.5">
                Work completed and submitted by team members. Review work output links & approve or request revision.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFilterStatus('Under Review')}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-md transition-all whitespace-nowrap cursor-pointer"
          >
            Filter Review Jobs
          </button>
        </div>
      )}

      {/* Des+Print: Design Completed, Ready to Send to Print Alert Banner */}
      {(currentUserRole === 'Admin' || currentUserRole === 'Manager') && desCompletedPrintPendingJobs.length > 0 && (
        <div className="bg-amber-500/15 border border-amber-500/30 rounded-2xl p-4 mb-6 backdrop-blur-md flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-md flex items-center justify-center">
              <Printer className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h4 className="font-bold text-amber-900 text-sm flex items-center gap-2">
                <span>🖨️ {desCompletedPrintPendingJobs.length} Des+Print Job(s): Design Completed — Ready to Send to Print</span>
              </h4>
              <p className="text-xs text-amber-800 font-medium mt-0.5">
                Design work is approved & completed. Assign printer/vendor and send required print documents to begin printing.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (showOnlyReadyToSendPrint) {
                setShowOnlyReadyToSendPrint(false);
              } else {
                setShowOnlyReadyToSendPrint(true);
                setFilterStatus('All');
                setFilterTypes([]);
              }
            }}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-md transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{showOnlyReadyToSendPrint ? 'Show All Jobs' : 'Filter Print Jobs'}</span>
          </button>
        </div>
      )}

      {/* Unified Quick Status & Filter Bar */}
      <div className="glass-panel border border-white/60 rounded-2xl mb-6 bg-white/60 backdrop-blur-md shadow-sm overflow-hidden">
        <div className="p-2.5 flex items-center justify-between gap-3 flex-wrap">
          {/* Left: Quick Status Buttons + Filter Jobs Toggle */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2">
              {[
                {
                  id: 'All',
                  label: 'All Jobs',
                  icon: LayoutGrid,
                  count: statusCounts.All,
                  activeColor: 'bg-blue-600 text-white shadow-md shadow-blue-500/30 ring-4 ring-blue-500/20 scale-105',
                  inactiveColor: 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm opacity-90 hover:opacity-100',
                  iconColor: '',
                },
                {
                  id: 'Pending',
                  label: 'Pending',
                  icon: Clock,
                  count: statusCounts.Pending,
                  activeColor: 'bg-gray-800 text-white shadow-md shadow-gray-700/30 ring-4 ring-gray-400/20 scale-105',
                  inactiveColor: 'bg-gray-100/90 text-gray-600 hover:bg-gray-200/90 hover:text-gray-900 border border-gray-200/50',
                  iconColor: 'text-gray-600',
                },
                {
                  id: 'Progress',
                  label: 'In Progress',
                  icon: RotateCcw,
                  count: statusCounts.Progress,
                  activeColor: 'bg-blue-500 text-white shadow-md shadow-blue-500/30 ring-4 ring-blue-400/20 scale-105',
                  inactiveColor: 'bg-blue-50 text-blue-600 hover:bg-blue-100/90 border border-blue-200/50',
                  iconColor: 'text-blue-600',
                },
                {
                  id: 'Under Review',
                  label: 'Under Review',
                  icon: Pause,
                  count: statusCounts['Under Review'],
                  activeColor: 'bg-amber-500 text-white shadow-md shadow-amber-500/30 ring-4 ring-amber-400/20 scale-105',
                  inactiveColor: 'bg-amber-50 text-amber-700 hover:bg-amber-100/90 border border-amber-200/50',
                  iconColor: 'text-amber-700',
                },
                {
                  id: 'Completed',
                  label: 'Completed',
                  icon: CheckCircle2,
                  count: statusCounts.Completed,
                  activeColor: 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30 ring-4 ring-emerald-500/20 scale-105',
                  inactiveColor: 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100/90 border border-emerald-200/50',
                  iconColor: 'text-emerald-600',
                },
              ].map((btn) => {
                const Icon = btn.icon;
                const isActive = filterStatus === btn.id;
                return (
                  <button
                    key={btn.id}
                    onClick={() => setFilterStatus(btn.id)}
                    title={`${btn.label}: ${btn.count.toLocaleString()} ${btn.count === 1 ? 'job' : 'jobs'}`}
                    className={`relative group w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer ${
                      isActive ? btn.activeColor : btn.inactiveColor
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-white' : btn.iconColor}`} />
                    {btn.count > 0 && (
                      <span className={`absolute -top-1.5 -right-1.5 h-4.5 min-w-[18px] px-1 inline-flex items-center justify-center text-[10px] font-extrabold rounded-full leading-none shadow-md ring-2 ring-white select-none pointer-events-none transition-all ${
                        isActive ? 'bg-gray-900 text-white' : 'bg-gray-800 text-white'
                      }`}>
                        {formatBadgeCount(btn.count)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Subtle Divider */}
            <div className="h-6 w-px bg-gray-200/80 mx-1 hidden sm:block" />

            {/* Filter Jobs Toggle Button */}
            <button
              onClick={() => setShowFilters(f => !f)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                showFilters 
                  ? 'bg-primary text-white border-primary shadow-sm' 
                  : 'bg-white/80 hover:bg-white text-gray-700 border-gray-200/80 shadow-2xs hover:shadow-sm'
              }`}
            >
              <FilterX className="w-3.5 h-3.5" />
              <span>Filter Jobs</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showFilters ? 'rotate-180' : ''}`} />
            </button>

            {/* Direct Job Type Buttons (selecting both Designing + Printing filters D+P jobs) */}
            <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter by Job Type">
              {[
                {
                  id: 'Designing' as const,
                  label: 'Designing',
                  activeClass: 'bg-emerald-500 text-white border-emerald-500 shadow-sm',
                },
                {
                  id: 'Printing' as const,
                  label: 'Printing',
                  activeClass: 'bg-primary text-white border-primary shadow-sm',
                },
              ].map((opt) => {
                const isSelected = filterTypes.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleFilterType(opt.id)}
                    title="Select Designing, Printing, or both for D+P"
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer select-none ${
                      isSelected
                        ? opt.activeClass
                        : 'bg-white/80 hover:bg-white text-gray-600 border-gray-200/80 shadow-2xs hover:text-gray-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Filters & Clear Filter */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 font-semibold pr-2">
            <span>Active Filter:</span>
            <span className="px-2.5 py-1 bg-gray-100 text-gray-800 rounded-lg font-bold">
              {filterStatus === 'Progress' ? 'In Progress' : filterStatus}
            </span>
            {filterTypes.length > 0 && (
              <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200/60 rounded-lg font-bold flex items-center gap-1">
                Type: {filterTypes.includes('Designing') && filterTypes.includes('Printing') ? 'D+P' : filterTypes.join(', ')}
                <button
                  onClick={() => setFilterTypes([])}
                  className="hover:text-red-500 ml-1 font-bold cursor-pointer text-xs"
                  title="Clear type filter"
                >
                  ✕
                </button>
              </span>
            )}
            {filterBilling !== 'All' && !isEmployee && (
              <span className="px-2.5 py-1 bg-teal-50 text-teal-700 border border-teal-200/60 rounded-lg font-bold flex items-center gap-1">
                Billing: {filterBilling}
                <button
                  onClick={() => setFilterBilling('All')}
                  className="hover:text-red-500 ml-1 font-bold cursor-pointer text-xs"
                  title="Clear billing filter"
                >
                  ✕
                </button>
              </span>
            )}
            {filterStaff === 'Unassigned' && (
              <span className="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200/60 rounded-lg font-bold flex items-center gap-1">
                Unassigned
                <button
                  onClick={() => setFilterStaff('All')}
                  className="hover:text-red-500 ml-1 font-bold cursor-pointer text-xs"
                  title="Clear staff filter"
                >
                  ✕
                </button>
              </span>
            )}
            {(filterStatus !== 'All' || filterTypes.length > 0 || filterBilling !== 'All' || filterStaff !== 'All' || searchTerm !== '' || filterClient !== 'All' || filterProduct !== 'All' || filterDateFrom !== '' || filterDateTo !== '') && (
              <button
                onClick={resetFilters}
                className="text-xs text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200/60 px-2 py-1 rounded-lg font-bold cursor-pointer transition-colors"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        {/* Expandable Advanced Filters Drawer */}
        <div className={`transition-all duration-300 overflow-hidden ${showFilters ? 'max-h-[600px] opacity-100 border-t border-white/40' : 'max-h-0 opacity-0'}`}>
          <div className="p-4 bg-white/30 backdrop-blur-xs">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-4 gap-3">
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Status</label>
            <SearchableSelect
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: 'All', label: 'All Statuses' },
                { value: 'Pending', label: 'Pending' },
                { value: 'Progress', label: 'In Progress' },
                { value: 'Under Review', label: 'Under Review 🔍' },
                { value: 'Hold', label: 'Hold ⏸' },
                { value: 'Completed', label: 'Completed' },
                { value: 'Cancel', label: 'Cancel' }
              ]}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Clients</label>
            <SearchableSelect
              value={filterClient}
              onChange={setFilterClient}
              options={sortSelectOptions([
                { value: 'All', label: 'All Clients' },
                ...clients.map(c => ({ value: c.id, label: c.company || c.name || c.contact || 'Client' }))
              ])}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Staff (Hierarchy)</label>
            <SearchableSelect
              value={filterStaff}
              onChange={setFilterStaff}
              options={[
                { value: 'All', label: 'All Staffs' },
                { value: 'Unassigned', label: 'Unassigned Tasks' },
                ...[...staff]
                  .sort((a, b) => {
                    const diff = getHierarchyLevel(b.role) - getHierarchyLevel(a.role);
                    if (diff !== 0) return diff;
                    return (a.name || '').localeCompare(b.name || '');
                  })
                  .map(s => {
                    const badge = getRoleBadge(s.role);
                    const roleName = s.role || 'Staff';
                    return {
                      value: s.id,
                      label: `${badge} [${roleName}] ${s.name}`,
                      displayLabel: `${s.name} (${badge} ${roleName})`
                    };
                  })
              ]}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Product</label>
            <SearchableSelect
              value={filterProduct}
              onChange={setFilterProduct}
              options={sortSelectOptions([
                { value: 'All', label: 'All Products' },
                ...products.map(p => ({ value: p.id, label: p.name }))
              ])}
            />
          </div>
          {!isEmployee && (
            <div>
              <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Billing</label>
              <SearchableSelect
                value={filterBilling}
                onChange={setFilterBilling}
                options={[
                  { value: 'All', label: 'All' },
                  { value: 'Paid', label: 'Paid' },
                  { value: 'Unpaid', label: 'Unpaid' }
                ]}
              />
            </div>
          )}
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Due Date From</label>
            <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="w-full px-2 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Due Date To</label>
            <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="w-full px-2 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
          </div>
        </div>
        
        <div className="mt-3 relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input 
            type="text" 
            placeholder="Search by job title..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-500"
          />
        </div>
          </div>
        </div>
      </div>

      <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
        <div className="overflow-x-auto flex-1 p-1">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                <th className="py-4 px-6 w-12">#</th>
                <th 
                  onClick={() => handleSort('createdAt')}
                  className="py-4 px-6 w-32 cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Created Date"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Created By</span>
                    {renderSortIcon('createdAt')}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('title')}
                  className="py-4 px-6 min-w-[200px] cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Title"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Title</span>
                    {renderSortIcon('title')}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('type')}
                  className="py-4 px-6 text-center cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Type"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Type</span>
                    {renderSortIcon('type')}
                  </div>
                </th>

                <th 
                  onClick={() => handleSort('client')}
                  className="py-4 px-6 cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Client"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Client & Project</span>
                    {renderSortIcon('client')}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('status')}
                  className="py-4 px-6 text-center cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Status"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Status</span>
                    {renderSortIcon('status')}
                  </div>
                </th>
                <th className="py-4 px-6 text-center">Docs Sent</th>
                <th 
                  onClick={() => handleSort('team')}
                  className="py-4 px-6 cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Team Member"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Team</span>
                    {renderSortIcon('team')}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('dueDate')}
                  className="py-4 px-6 cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Due Date"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Due Date</span>
                    {renderSortIcon('dueDate')}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort('trackedTime')}
                  className="py-4 px-6 text-center cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                  title="Sort by Tracked Time"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Time</span>
                    {renderSortIcon('trackedTime')}
                  </div>
                </th>
                {!isEmployee && (
                  <th 
                    onClick={() => handleSort('payment')}
                    className="py-4 px-6 text-center cursor-pointer select-none group/th hover:text-gray-800 transition-colors"
                    title="Sort by Payment Status"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Payment</span>
                      {renderSortIcon('payment')}
                    </div>
                  </th>
                )}
                <th className="py-4 px-6 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sortedJobs.length > 0 ? (
                paginatedJobs.map((job, index) => (
                  <tr key={job.id} className="hover:bg-white/60 transition-colors group">
                    <td className="py-4 px-6 font-bold text-gray-400">{(currentPage - 1) * itemsPerPage + index + 1}</td>
                    <td className="py-4 px-6">
                      <div className="flex flex-col">
                        {inlineCell?.jobId === job.id && inlineCell?.field === 'createdBy' ? (
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <input
                              type="text"
                              list={`creators-list-${job.id}`}
                              autoFocus
                              value={inlineValue}
                              onChange={e => setInlineValue(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') handleSaveInlineEdit(job.id, 'createdBy', inlineValue);
                                if (e.key === 'Escape') setInlineCell(null);
                              }}
                              onBlur={() => handleSaveInlineEdit(job.id, 'createdBy', inlineValue)}
                              className="px-2 py-0.5 bg-white border border-primary rounded text-[11px] text-gray-800 focus:outline-none w-28 shadow-sm font-semibold"
                            />
                            <datalist id={`creators-list-${job.id}`}>
                              <option value="Admin" />
                              {staff.map(s => (
                                <option key={s.id} value={s.name} />
                              ))}
                            </datalist>
                          </div>
                        ) : (
                          <span
                            onDoubleClick={(e) => {
                              if (!hasPermission(currentUserRole, 'Edit Job')) return;
                              e.stopPropagation();
                              setInlineCell({ jobId: job.id, field: 'createdBy' });
                              setInlineValue(job.createdBy || '');
                            }}
                            className={`font-semibold text-gray-800 text-[11px] flex items-center gap-1 group/created ${hasPermission(currentUserRole, 'Edit Job') ? 'cursor-pointer hover:text-primary hover:underline' : ''}`}
                            title={hasPermission(currentUserRole, 'Edit Job') ? "Double-click to edit creator" : undefined}
                          >
                            {job.createdBy || 'Admin'}
                            {hasPermission(currentUserRole, 'Edit Job') && (
                              <Edit className="w-2.5 h-2.5 text-gray-400 opacity-0 group-hover/created:opacity-100 transition-opacity shrink-0" />
                            )}
                          </span>
                        )}
                        <span className="text-[10px] text-gray-500">{formatDate(job.createdAt, dateFormat)}</span>
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <div className="flex flex-col">
                        {inlineCell?.jobId === job.id && inlineCell?.field === 'title' ? (
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <input 
                              type="text" 
                              autoFocus
                              value={inlineValue} 
                              onChange={e => setInlineValue(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') handleSaveInlineEdit(job.id, 'title', inlineValue);
                                if (e.key === 'Escape') setInlineCell(null);
                              }}
                              onBlur={() => handleSaveInlineEdit(job.id, 'title', inlineValue)}
                              className="px-2 py-1 bg-white border border-primary rounded text-xs text-gray-800 focus:outline-none w-full shadow-sm font-semibold"
                            />
                          </div>
                        ) : (
                          <span 
                            onDoubleClick={(e) => {
                              if (!hasPermission(currentUserRole, 'Edit Job')) return;
                              e.stopPropagation();
                              setInlineCell({ jobId: job.id, field: 'title' });
                              setInlineValue(job.title || '');
                            }}
                            className="font-bold text-primary text-sm hover:underline cursor-pointer flex items-center gap-1 group/title"
                            title="Double-click to edit title"
                          >
                            {job.title}
                            {hasPermission(currentUserRole, 'Edit Job') && (
                              <Edit className="w-3 h-3 text-gray-400 opacity-0 group-hover/title:opacity-100 transition-opacity shrink-0" />
                            )}
                          </span>
                        )}
                        {(job.workLink || job.workLocation || (job.delayReason && !job.delayReason.startsWith('job-')) || desCompletedPrintPendingJobs.some(rp => rp.id === job.id)) && (
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            {job.workLink && (
                              <a
                                href={job.workLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors"
                                title={job.workLink}
                              >
                                <ExternalLink className="w-3 h-3 text-emerald-600" />
                                View Work
                              </a>
                            )}
                            {job.workLocation && (
                              <button 
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenWorkLocation(job.workLocation);
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 rounded-lg hover:bg-indigo-100 hover:text-indigo-800 transition-all cursor-pointer shadow-2xs group/folder shrink-0"
                                title={`Click to open directly in File Explorer / Finder: ${job.workLocation}`}
                              >
                                <Folder className="w-3.5 h-3.5 text-indigo-500 group-hover/folder:scale-110 transition-transform shrink-0" />
                                <span className="truncate max-w-[160px]">{job.workLocation}</span>
                                <ExternalLink className="w-3 h-3 text-indigo-400 group-hover/folder:text-indigo-600 shrink-0" />
                              </button>
                            )}
                            {job.delayReason && !job.delayReason.startsWith('job-') && (
                              <span
                                onClick={(e) => { e.stopPropagation(); handleOpenDelayModal(job); }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-300/80 rounded-md hover:bg-amber-100 transition-colors cursor-pointer max-w-[240px] truncate"
                                title={`Revision / Delay Note: ${job.delayReason}`}
                              >
                                <MessageSquare className="w-3 h-3 text-amber-600 shrink-0" />
                                <span className="truncate">{job.delayReason}</span>
                              </span>
                            )}
                            {desCompletedPrintPendingJobs.some(rp => rp.id === job.id) && (
                              <span 
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs animate-pulse"
                                title="Design phase completed! Ready to send to printer/vendor."
                              >
                                <Printer className="w-3 h-3 text-amber-700" /> Send to Print
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-6 text-center whitespace-nowrap">
                      <span className={`whitespace-nowrap inline-block px-2.5 py-1 rounded text-[10px] font-bold tracking-wide text-white shadow-sm ${
                        job.type === 'Designing' ? 'bg-emerald-500' : job.type === 'Des+Print' ? 'bg-purple-600' : 'bg-primary'
                      }`}>
                        {job.type === 'Des+Print' ? 'Des + Print' : job.type}
                      </span>
                    </td>

                    <td className="py-4 px-6">
                      <div className="flex flex-col">
                        <span className="font-semibold text-gray-700">{getClientName(job.clientId)}</span>
                        {job.projectId && (
                          <span className="text-[10px] text-gray-500 flex items-center mt-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary mr-1.5"></span>
                            {getProjectName(job.clientId, job.projectId)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-6 text-center">
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <select
                          value={job.status === 'Done' ? 'Completed' : (job.status === 'In Progress' ? 'Progress' : job.status)}
                          onChange={(e) => updateJobStatus(job.id, e.target.value)}
                          disabled={currentUserRole !== 'Admin' && currentUserRole !== 'Manager' && (job.status === 'Completed' || job.status === 'Done')}
                          onClick={(e) => e.stopPropagation()}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wide focus:outline-none appearance-none relative text-center ${
                            job.status === 'Completed' || job.status === 'Done' ? 'bg-emerald-100 text-emerald-700 border-emerald-200 shadow-sm' :
                            job.status === 'Pending' ? 'bg-gray-100 text-gray-600 border-gray-200 cursor-pointer' : 
                            (job.status === 'Progress' || job.status === 'In Progress') ? 'bg-primary/10 text-primary border-primary cursor-pointer' : 
                            'bg-amber-100 text-amber-800 border-amber-300 animate-pulse font-bold cursor-pointer'
                          } ${currentUserRole !== 'Admin' && currentUserRole !== 'Manager' && (job.status === 'Completed' || job.status === 'Done') ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}
                          style={{ paddingRight: '1.25rem', backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23000000%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right .3rem top 50%', backgroundSize: '.55rem auto' }}
                        >
                          <option value="Pending">Pending</option>
                          <option value="Progress">Progress</option>
                          <option value="Under Review">Under Review</option>
                          <option value="Completed" disabled={currentUserRole !== 'Admin' && currentUserRole !== 'Manager'}>Completed</option>
                        </select>

                        {/* Admin / Manager Review Quick Actions */}
                        {job.status === 'Under Review' && (currentUserRole === 'Admin' || currentUserRole === 'Manager') && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={(e) => { e.stopPropagation(); handleApproveJobByAdmin(job.id); }}
                              className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold shadow-sm transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              title="Approve work output and mark job Completed"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleRejectJobForRevision(job.id); }}
                              className="px-2 py-0.5 bg-rose-500 hover:bg-rose-600 text-white rounded text-[10px] font-bold shadow-sm transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              title="Send back to Progress with revision feedback"
                            >
                              <RotateCcw className="w-3 h-3" /> Revision
                            </button>
                          </div>
                        )}

                        {(job.status === 'Completed' || job.status === 'Done') && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setCompletionModalJobId(job.id);
                              setCompletionWorkLink(job.workLink || '');
                              setCompletionWorkLocation(job.workLocation || '');
                            }}
                            className="p-1 text-gray-400 hover:text-emerald-600 transition-colors"
                            title="Edit Work Link / Location"
                          >
                            <Link className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-6 text-center">
                      {job.type === 'Designing' ? (
                        <span className="text-gray-400 font-bold text-xs">—</span>
                      ) : (
                        <button 
                          onClick={(e) => { e.stopPropagation(); toggleVendorEmailSent(job.id); }}
                          className={`w-6 h-6 rounded-full flex items-center justify-center mx-auto transition-colors ${
                            job.vendorEmailSent 
                              ? 'bg-emerald-100 text-emerald-600' 
                              : 'bg-orange-100 text-orange-500'
                          }`}
                          title={job.vendorEmailSent ? "Docs Sent" : "Docs Pending"}
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                    <td className="py-4 px-6">
                      {inlineCell?.jobId === job.id && inlineCell?.field === 'teamId' ? (
                        <select
                          autoFocus
                          value={inlineValue}
                          onChange={e => handleSaveInlineEdit(job.id, 'teamId', e.target.value)}
                          onBlur={() => setInlineCell(null)}
                          onClick={e => e.stopPropagation()}
                          className="px-2 py-1 bg-white border border-primary rounded text-xs text-gray-800 focus:outline-none shadow-sm font-medium"
                        >
                          <option value="">Unassigned</option>
                          {(() => {
                            const assignable = getAssignableStaff(job.teamId);
                            const admins = assignable.filter(s => getHierarchyLevel(s.role) === 3);
                            const managers = assignable.filter(s => getHierarchyLevel(s.role) === 2);
                            const staffMembers = assignable.filter(s => getHierarchyLevel(s.role) === 1);

                            return (
                              <>
                                {admins.length > 0 && (
                                  <optgroup label="👑 Admins">
                                    {admins.map(s => (
                                      <option key={s.id} value={s.id}>{s.name} (Admin)</option>
                                    ))}
                                  </optgroup>
                                )}
                                {managers.length > 0 && (
                                  <optgroup label="💼 Managers">
                                    {managers.map(s => (
                                      <option key={s.id} value={s.id}>{s.name} (Manager)</option>
                                    ))}
                                  </optgroup>
                                )}
                                {staffMembers.length > 0 && (
                                  <optgroup label="👥 Staff / Employees">
                                    {staffMembers.map(s => (
                                      <option key={s.id} value={s.id}>{s.name} ({s.role || 'Staff'})</option>
                                    ))}
                                  </optgroup>
                                )}
                              </>
                            );
                          })()}
                        </select>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <span 
                            onClick={(e) => {
                              if (!hasPermission(currentUserRole, 'Edit Job')) return;
                              e.stopPropagation();
                              setInlineCell({ jobId: job.id, field: 'teamId' });
                              setInlineValue(job.teamId || '');
                            }}
                            className={`text-[11px] font-medium px-2 py-1 rounded cursor-pointer transition-colors inline-flex items-center gap-1 group/staff ${
                              job.teamId
                                ? 'text-gray-700 bg-gray-100/80 hover:bg-gray-200'
                                : 'text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200/60'
                            }`}
                            title={(() => {
                              const assigned = staff.find(s => s.id === job.teamId);
                              return `Click to assign or change staff${assigned ? ` (${assigned.role || 'Staff'})` : ''}`;
                            })()}
                          >
                            {(() => {
                              const assigned = staff.find(s => s.id === job.teamId);
                              if (!assigned) return 'Unassigned';
                              return (
                                <>
                                  <span className="text-[10px] opacity-75">{getRoleBadge(assigned.role)}</span>
                                  <span>{assigned.name}</span>
                                </>
                              );
                            })()}
                            {hasPermission(currentUserRole, 'Edit Job') && (
                              <Edit className="w-2.5 h-2.5 text-gray-400 group-hover/staff:text-gray-700 transition-colors shrink-0" />
                            )}
                          </span>
                          {job.teamId && hasPermission(currentUserRole, 'Edit Job') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveInlineEdit(job.id, 'teamId', '');
                              }}
                              className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                              title="Turn back to unassigned"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6 text-gray-600 font-medium whitespace-nowrap">
                      {inlineCell?.jobId === job.id && inlineCell?.field === 'dueDate' ? (
                        <input 
                          type="date"
                          min={new Date().toISOString().split('T')[0]}
                          max="2099-12-31"
                          autoFocus
                          value={inlineValue}
                          onChange={e => handleSaveInlineEdit(job.id, 'dueDate', e.target.value)}
                          onBlur={() => setInlineCell(null)}
                          onClick={e => e.stopPropagation()}
                          className="px-2 py-1 bg-white border border-primary rounded text-xs text-gray-800 focus:outline-none shadow-sm"
                        />
                      ) : (
                        <span 
                          onDoubleClick={(e) => {
                            if (!hasPermission(currentUserRole, 'Edit Job')) return;
                            e.stopPropagation();
                            setInlineCell({ jobId: job.id, field: 'dueDate' });
                            setInlineValue(job.dueDate || '');
                          }}
                          className="cursor-pointer hover:text-primary transition-colors inline-flex items-center gap-1 group/date"
                          title="Double-click to edit due date"
                        >
                          {job.dueDate ? formatDate(job.dueDate, dateFormat) : '-'}
                          {hasPermission(currentUserRole, 'Edit Job') && (
                            <Edit className="w-2.5 h-2.5 text-gray-400 opacity-0 group-hover/date:opacity-100 transition-opacity shrink-0" />
                          )}
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-center whitespace-nowrap">
                      <LiveJobTimeCell
                        job={job}
                        activeJobTracker={activeJobTracker}
                        formatTime={formatTime}
                        formatStartTime={formatStartTime}
                        handleOpenDelayModal={handleOpenDelayModal}
                      />
                    </td>
                    {!isEmployee && (
                      <td className="py-4 px-6 text-center whitespace-nowrap">
                        {inlineCell?.jobId === job.id && inlineCell?.field === 'paymentStatus' ? (
                          <select
                            autoFocus
                            value={inlineValue}
                            onChange={e => handleSaveInlineEdit(job.id, 'paymentStatus', e.target.value)}
                            onBlur={() => setInlineCell(null)}
                            onClick={e => e.stopPropagation()}
                            className="px-2 py-1 bg-white border border-primary rounded text-xs text-gray-800 focus:outline-none shadow-sm"
                          >
                            <option value="Unpaid">Unpaid</option>
                            <option value="Partial">Partial</option>
                            <option value="Paid">Paid</option>
                          </select>
                        ) : (
                          <span 
                            onDoubleClick={(e) => {
                              if (!hasPermission(currentUserRole, 'Edit Job')) return;
                              e.stopPropagation();
                              setInlineCell({ jobId: job.id, field: 'paymentStatus' });
                              setInlineValue(job.paymentStatus || 'Unpaid');
                            }}
                            className={`whitespace-nowrap inline-block px-2.5 py-1 rounded-full text-[10px] font-bold text-white shadow-sm cursor-pointer hover:opacity-90 transition-opacity ${
                              job.paymentStatus === 'Paid' ? 'bg-emerald-500' : job.paymentStatus === 'Partial' ? 'bg-amber-500' : 'bg-rose-500'
                            }`}
                            title="Double-click to edit payment status"
                          >
                            {job.paymentStatus}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="py-4 px-6 text-center">
                      <div className="flex items-center justify-center gap-1.5 transition-opacity">
                        {job.status !== 'Completed' && job.status !== 'Done' && job.status !== 'Under Review' && (
                          (activeJobTracker?.jobId === job.id || job.status === 'Progress' || job.status === 'In Progress') ? (
                            <button 
                              onClick={() => handleStopTracker(job.id)}
                              className="w-6 h-6 rounded bg-rose-50 text-rose-600 flex items-center justify-center hover:bg-rose-100 transition-colors"
                              title="Stop Tracking & Pause"
                            >
                              <Square className="w-3 h-3 fill-current" />
                            </button>
                          ) : (
                            <button 
                              onClick={() => handleStartTracker(job.id)}
                              className="w-6 h-6 rounded bg-emerald-50 text-emerald-600 flex items-center justify-center hover:bg-emerald-100 transition-colors"
                              title="Start Tracking & Progress"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          )
                        )}
                        {/* View Job Details (Read-only) */}
                        <button 
                          type="button"
                          onClick={() => setViewOnlyJob(job)}
                          className="w-6 h-6 rounded bg-gray-100 text-gray-600 flex items-center justify-center hover:bg-gray-200 hover:text-gray-900 transition-colors cursor-pointer"
                          title="View Job Details (Read-only)"
                        >
                          <Eye className="w-3 h-3" />
                        </button>

                        {hasPermission(currentUserRole, 'Edit Job') && (
                          <button 
                            onClick={() => handleOpenModal(job.type as 'Designing' | 'Printing', job.id)}
                            className="w-6 h-6 rounded bg-primary/10 text-primary flex items-center justify-center hover:bg-primary/20 transition-colors"
                            title="Edit Job"
                          >
                            <Edit className="w-3 h-3" />
                          </button>
                        )}
                        {hasPermission(currentUserRole, 'Delete Job') && (
                          <button 
                            onClick={async () => {
                              const ok = await confirm({
                                title: 'Delete Job',
                                message: `Are you sure you want to delete "${job.title || 'this job'}"? This action cannot be undone.`,
                                variant: 'danger',
                                confirmText: 'Delete Job'
                              });
                              if (ok) {
                                try {
                                  await deleteJob(job.id);
                                } catch (err: any) {
                                  toast.error(err?.message || 'Failed to delete job.');
                                }
                              }
                            }}
                            className="w-6 h-6 rounded bg-rose-50 text-rose-600 flex items-center justify-center hover:bg-rose-100 transition-colors cursor-pointer"
                            title="Delete Job"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center justify-center space-y-3">
                      <Briefcase className="w-12 h-12 text-gray-300" />
                      {jobs.length > 0 ? (
                        <>
                          <p className="font-semibold text-gray-700">No jobs match your current filter criteria.</p>
                          <p className="text-xs text-gray-400">There are {jobs.length} total job(s) stored in the database.</p>
                          <button
                            onClick={() => {
                              setSearchTerm('');
                              setFilterStatus('All');
                              setFilterClient('All');
                              setFilterStaff('All');
                              setFilterProduct('All');
                              setFilterBilling('All');
                              setFilterTypes([]);
                              setFilterDateFrom('');
                              setFilterDateTo('');
                            }}
                            className="px-4 py-1.5 bg-primary text-white text-xs font-bold rounded-lg hover:bg-primary/90 transition-colors shadow-sm cursor-pointer"
                          >
                            Reset All Filters
                          </button>
                        </>
                      ) : (
                        <p className="font-medium text-gray-500">No jobs found in the system. Click "Add New Job" to create one.</p>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={sortedJobs.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
          itemsPerPageOptions={[10, 25, 50, 100]}
          itemName="jobs"
        />
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={handleCloseModal}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30">
              <h2 className="text-lg font-bold text-gray-800">{editingJobId ? 'Edit Job' : `Add New ${newJobType} Job`}</h2>
              <button onClick={handleCloseModal} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSaveJob} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {jobModalError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>{jobModalError}</span>
                </div>
              )}
              
              {/* Job Type Changer (Editing) */}
              {editingJobId && newJobType !== 'Des+Print' && (
                <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl mb-4 flex items-center justify-between">
                  <label className="text-sm font-bold text-indigo-900">Current Job Type:</label>
                  <select 
                    value={newJobType} 
                    onChange={(e) => {
                      const selectedType = e.target.value as 'Designing' | 'Printing';
                      setNewJobType(selectedType);
                      if (selectedType === 'Printing' && (!formData.estimatedTimeUnit || formData.estimatedTimeUnit === 'Hours')) {
                        const autoDue = calculateDeadlineFromTimeline(formData.estimatedTime, 'Days');
                        setFormData(prev => ({
                          ...prev,
                          estimatedTimeUnit: 'Days',
                          ...(autoDue ? { dueDate: autoDue } : {})
                        }));
                      }
                    }}
                    className="px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-sm font-semibold text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-sm"
                  >
                    <option value="Designing">✏️ Designing Job</option>
                    <option value="Printing">🖨️ Printing Job</option>
                  </select>
                </div>
              )}

              {/* Auto Alert Banner */}
              {(() => {
                const selectedClient = clients.find(c => c.id === formData.clientId);
                if (!selectedClient) return null;
                
                const getBannerStyle = () => {
                  if (selectedClient.trafficLight === 'Red') return 'bg-rose-50 border-rose-200 text-rose-800';
                  if (selectedClient.trafficLight === 'Yellow') return 'bg-amber-50 border-amber-200 text-amber-800';
                  return 'bg-emerald-50 border-emerald-200 text-emerald-800';
                };

                const getBannerIcon = () => {
                  if (selectedClient.trafficLight === 'Red') return '🔴';
                  if (selectedClient.trafficLight === 'Yellow') return '🟡';
                  return '🟢';
                };

                const getBannerText = () => {
                  if (selectedClient.trafficLight === 'Red') return 'Advance Required • Work Blocked';
                  if (selectedClient.trafficLight === 'Yellow') return `${selectedClient.advanceRequired || 0}% Advance Received • Balance Pending Before Delivery`;
                  return 'Regular Client • Monthly Billing Allowed';
                };

                return (
                  <div className={`p-4 rounded-xl border-2 mb-4 ${getBannerStyle()}`}>
                    <h3 className="font-black text-lg mb-1 flex items-center gap-2">
                      <span>{getBannerIcon()}</span>
                      CLIENT PAYMENT STATUS: {selectedClient.trafficLight?.toUpperCase()}
                    </h3>
                    <p className="font-bold opacity-80 text-sm ml-8">{getBannerText()}</p>
                  </div>
                );
              })()}

              {/* Special Work Approval / Override (For Red Clients) */}
              {(() => {
                const selectedClient = clients.find(c => c.id === formData.clientId);
                if (selectedClient?.trafficLight === 'Red') {
                  const hasOverride = !!formData.paymentOverride;
                  return (
                    <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 mb-4">
                      <h4 className="font-bold text-gray-800 flex items-center gap-2 mb-2">
                        <span>{hasOverride ? '🔓' : '🔒'}</span> SPECIAL WORK APPROVAL
                      </h4>
                      {hasOverride ? (
                        <div className="text-sm">
                          <p className="text-emerald-700 font-bold mb-1">Override Approved. Work can proceed.</p>
                          <p className="text-gray-600"><span className="font-semibold">Reason:</span> {formData.paymentOverride?.reason}</p>
                          <p className="text-gray-500 text-xs mt-1">Approved by {formData.paymentOverride?.approvedBy} on {new Date(formData.paymentOverride?.approvedAt || '').toLocaleString()}</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <p className="text-sm text-gray-600 font-semibold">Work normally blocked 👎</p>
                          <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600 uppercase">Override Request Reason:</label>
                            <input 
                              type="text" 
                              value={overrideReason}
                              onChange={e => setOverrideReason(e.target.value)}
                              placeholder="e.g. Partner approved work, payment later."
                              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                              disabled={currentUserRole !== 'Admin'}
                            />
                          </div>
                          {currentUserRole === 'Admin' ? (
                            <button 
                              type="button"
                              disabled={!overrideReason.trim()}
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  paymentOverride: {
                                    reason: overrideReason,
                                    approvedBy: 'Admin (Partner)',
                                    approvedAt: new Date().toISOString()
                                  }
                                });
                              }}
                              className="px-4 py-2 bg-gray-800 text-white text-xs font-bold rounded-lg hover:bg-gray-900 disabled:opacity-50 transition-colors"
                            >
                              Approve Override
                            </button>
                          ) : (
                            <p className="text-xs text-rose-500 font-bold">Only Admin/Partner can approve overrides.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              {/* Select Client & Team */}
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="col-span-1">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">Select Client <span className="text-rose-500">*</span></label>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => { setQuickClientName(''); setIsQuickClientModalOpen(true); }}
                      className="text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5 text-indigo-600" /> Add Client
                    </button>
                  </div>
                  <SearchableSelect
                    value={formData.clientId}
                    onChange={val => setFormData({...formData, clientId: val, projectId: ''})}
                    options={sortSelectOptions(clients.map(c => ({ value: c.id, label: c.company || c.name || c.contact || 'Client' })))}
                    placeholder="Select client by name..."
                    onCreateOption={(query) => {
                      setQuickClientName(query);
                      setIsQuickClientModalOpen(true);
                    }}
                    createOptionLabel="Add Client"
                  />
                </div>
                <div className="col-span-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Select Project</label>
                  <SearchableSelect
                    value={formData.projectId}
                    onChange={val => setFormData({...formData, projectId: val})}
                    disabled={!formData.clientId}
                    options={sortSelectOptions([
                      { value: '', label: 'No specific project' },
                      ...(formData.clientId && clients.find(c => c.id === formData.clientId)?.projects?.map((p: any) => ({ value: p.name, label: p.name })) || [])
                    ])}
                    placeholder="Select project..."
                  />
                </div>
              </div>

              {/* Title & Product */}
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="col-span-1">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">
                      Assign Team / Staff (Hierarchy) {newJobType === 'Printing' && <span className="text-[10px] text-gray-400 font-medium normal-case">(Unassigned by default)</span>}
                    </label>
                    {formData.teamId && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setFormData({ ...formData, teamId: '' })}
                        className="text-[11px] font-bold text-rose-600 hover:text-rose-800 hover:underline flex items-center gap-0.5 cursor-pointer"
                        title="Turn back to unassigned"
                      >
                        <X className="w-3 h-3" /> Unassign
                      </button>
                    )}
                  </div>
                  <SearchableSelect
                    value={formData.teamId}
                    onChange={val => setFormData({...formData, teamId: val})}
                    options={[
                      { value: '', label: 'Unassigned (None)' },
                      ...getAssignableStaff(formData.teamId).map(s => {
                        const badge = getRoleBadge(s.role);
                        const roleName = s.role || 'Staff';
                        return {
                          value: s.id,
                          label: `${badge} [${roleName}] ${s.name}`,
                          displayLabel: `${s.name} (${badge} ${roleName})`
                        };
                      })
                    ]}
                    placeholder="Unassigned (None)"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Job Title <span className="text-rose-500">*</span></label>
                  <input required type="text" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">Product</label>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => { setQuickProductName(''); setIsQuickProductModalOpen(true); }}
                      className="text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-lg transition-colors flex items-center gap-1 shadow-2xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-indigo-600" /> Add Product
                    </button>
                  </div>
                  <SearchableSelect
                    value={formData.productId}
                    onChange={val => {
                      const selectedProd = products.find(p => p.id === val);
                      const autoPrice = (!isEmployee && selectedProd && selectedProd.price !== undefined && selectedProd.price !== null && selectedProd.price !== '') 
                        ? String(selectedProd.price) 
                        : (isEmployee ? '' : formData.totalAmount);
                      const autoTime = (selectedProd && selectedProd.estimatedTime !== undefined && selectedProd.estimatedTime !== null && selectedProd.estimatedTime !== '')
                        ? String(selectedProd.estimatedTime)
                        : formData.estimatedTime;
                      const autoTimeUnit = (selectedProd && selectedProd.estimatedTimeUnit)
                        ? selectedProd.estimatedTimeUnit
                        : formData.estimatedTimeUnit;
                      const autoDue = calculateDeadlineFromTimeline(autoTime, autoTimeUnit);

                      setFormData(prev => ({
                        ...prev,
                        productId: val,
                        totalAmount: autoPrice,
                        estimatedTime: autoTime,
                        estimatedTimeUnit: autoTimeUnit,
                        ...(autoDue ? { dueDate: autoDue } : {})
                      }));
                    }}
                    options={sortSelectOptions([
                      { value: '', label: `Search ${newJobType === 'Des+Print' ? '' : newJobType + ' '}products...` },
                      ...products
                        .filter(p => {
                          if (newJobType === 'Des+Print') return true;
                          if (newJobType === 'Designing') return p.type === 'Designing';
                          if (newJobType === 'Printing')  return p.type === 'Printing';
                          return true;
                        })
                        .map(p => {
                          let labelStr = p.name;
                          const priceStr = (!isEmployee && p.price !== undefined && p.price !== null && p.price !== '') ? `₹${Number(p.price).toLocaleString('en-IN')}` : '';
                          const timeStr = p.estimatedTime ? `${p.estimatedTime} ${p.estimatedTimeUnit || 'Hours'}` : '';
                          const meta = [priceStr, timeStr].filter(Boolean).join(' • ');
                          if (meta) labelStr += ` (${meta})`;
                          return { value: p.id, label: labelStr };
                        })
                    ])}
                    placeholder={`Search ${newJobType === 'Des+Print' ? '' : newJobType + ' '}products...`}
                    onCreateOption={(query) => {
                      setQuickProductName(query);
                      setIsQuickProductModalOpen(true);
                    }}
                    createOptionLabel="Add Product"
                  />
                </div>
              </div>

              {/* Est. Timeline & Delay Reason */}
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Approx. Timeline</label>
                  <div className="flex gap-2">
                    <input 
                      type="number" 
                      min="1" 
                      placeholder="e.g. 4" 
                      value={formData.estimatedTime} 
                      onChange={e => {
                        const val = e.target.value;
                        const autoDue = calculateDeadlineFromTimeline(val, formData.estimatedTimeUnit);
                        setFormData(prev => ({
                          ...prev,
                          estimatedTime: val,
                          ...(autoDue ? { dueDate: autoDue } : {})
                        }));
                      }} 
                      className="w-1/2 px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" 
                    />
                    <select 
                      value={formData.estimatedTimeUnit} 
                      onChange={e => {
                        const unit = e.target.value;
                        const autoDue = calculateDeadlineFromTimeline(formData.estimatedTime, unit);
                        setFormData(prev => ({
                          ...prev,
                          estimatedTimeUnit: unit,
                          ...(autoDue ? { dueDate: autoDue } : {})
                        }));
                      }} 
                      className="w-1/2 px-2 py-2 bg-white/50 border border-white/60 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      <option value="Minutes">Minutes</option>
                      <option value="Hours">Hours</option>
                      <option value="Days">Days</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Delay Reason (If Exceeded)</label>
                  <input 
                    type="text" 
                    placeholder="Reason why timeline exceeded..." 
                    value={formData.delayReason} 
                    onChange={e => setFormData({...formData, delayReason: e.target.value})} 
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" 
                  />
                </div>
              </div>

              {/* Work Description */}
              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Work Description</label>
                <textarea 
                  rows={3}
                  value={formData.description} 
                  onChange={e => setFormData({ ...formData, description: e.target.value })} 
                  className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 resize-none" 
                  placeholder="Enter job description or work instructions..." 
                />
              </div>

              {/* Printer, Created By & Deadline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {newJobType !== 'Designing' && (
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Printer / Vendor</label>
                    <SearchableSelect
                      value={formData.printerId}
                      onChange={val => setFormData({...formData, printerId: val})}
                      options={sortSelectOptions([
                        { value: '', label: 'Select Printer' },
                        ...vendors.map(v => ({ value: v.id, label: v.name }))
                      ])}
                      placeholder="Select printer vendor..."
                    />
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Created By</label>
                  <input
                    type="text"
                    list="creators-modal-list"
                    value={formData.createdBy}
                    onChange={e => setFormData({ ...formData, createdBy: e.target.value })}
                    placeholder={currentUser?.name || 'Creator Name'}
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                  />
                  <datalist id="creators-modal-list">
                    <option value={currentUser?.name || 'Admin'} />
                    {staff.map(s => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div className={newJobType !== 'Designing' ? 'col-span-1 sm:col-span-2' : ''}>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">Deadline</label>
                    <span className="text-[10px] text-gray-400 font-medium">Type e.g. <span className="text-primary font-bold">15/10</span> (Year auto-fills)</span>
                  </div>
                  <SmartDatePicker 
                    id="job-deadline-picker"
                    value={formData.dueDate} 
                    onChange={val => setFormData({...formData, dueDate: val})} 
                    placeholder="e.g. 15/10 (Year auto-fills)"
                    disablePastDates={true}
                    showShortcuts={true}
                  />
                </div>
              </div>

              {/* Vendor Email Checkbox (Printing or Design + Print Jobs only) */}
              {newJobType !== 'Designing' && (
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <div className="relative">
                      <input 
                        type="checkbox" 
                        className="sr-only" 
                        checked={formData.vendorEmailSent}
                        onChange={(e) => setFormData({...formData, vendorEmailSent: e.target.checked})}
                      />
                      <div className={`block w-10 h-6 rounded-full transition-colors ${formData.vendorEmailSent ? 'bg-emerald-500' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${formData.vendorEmailSent ? 'transform translate-x-4' : ''}`}></div>
                    </div>
                    <span className="text-xs font-semibold text-gray-700 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-gray-500" /> Required Documents Sent to Vendor
                    </span>
                  </label>
                </div>
              )}

              {/* Amounts */}
              {!isEmployee && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50/50 p-4 rounded-xl border border-gray-100">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Total Amount (₹)</label>
                    <input 
                      type="number" 
                      min="0" 
                      value={formData.totalAmount} 
                      onChange={e => setFormData({...formData, totalAmount: e.target.value})} 
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 font-bold" 
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Paid Amount (₹)</label>
                    <input 
                      type="number" 
                      min="0" 
                      value={formData.paidAmount} 
                      onChange={e => setFormData({...formData, paidAmount: e.target.value})} 
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-emerald-700 font-bold" 
                    />
                  </div>
                </div>
              )}

              {/* Work Deliverables / Completion Link */}
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4 bg-emerald-50/40 p-4 rounded-xl border border-emerald-100/60">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block flex items-center gap-1">
                    <Link className="w-3.5 h-3.5 text-primary" /> Work Output Link
                  </label>
                  <input type="url" value={formData.workLink} onChange={e => setFormData({...formData, workLink: e.target.value})} placeholder="https://drive.google.com/..." className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block flex items-center gap-1">
                    <Folder className="w-3.5 h-3.5 text-emerald-600" /> Storage Location / Notes
                  </label>
                  <input type="text" value={formData.workLocation} onChange={e => setFormData({...formData, workLocation: e.target.value})} placeholder="Server/Print_Ready/..." className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
              </div>
              
              <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-white/40">
                <button type="button" onClick={handleCloseModal} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:text-gray-800 hover:bg-white/50 rounded-xl transition-all">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingJob} className="px-6 py-2 bg-primary hover:bg-primary text-white text-sm font-bold rounded-xl shadow-sm transition-all disabled:opacity-50 flex items-center gap-2">
                  {isSavingJob && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isSavingJob ? 'Saving...' : (editingJobId ? 'Save Changes' : 'Save Job')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Job Completion Popup Modal */}
      {completionModalJobId && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setCompletionModalJobId(null)}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 bg-white/95">
            <div className="flex items-center justify-between p-5 border-b border-gray-100 bg-emerald-500/10">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                <div>
                  <h2 className="text-base font-bold text-gray-800">Job Completion Deliverable Details</h2>
                  <p className="text-xs text-gray-500">Provide the link to the finished work or local storage location.</p>
                </div>
              </div>
              <button onClick={() => setCompletionModalJobId(null)} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCompletionModal} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl text-xs text-amber-800 font-semibold flex items-center gap-2">
                <span>⚠️</span> At least 1 of the 2 fields below is compulsory to complete the job.
              </div>

              {/* Des+Print auto-Printing job notice */}
              {(() => {
                if (!completionModalJobId) return null;
                const job = jobs.find(j => j.id === completionModalJobId);
                if (!job || job.type !== 'Designing' || !job.projectId) return null;
                const client = clients.find((c: any) => c.id === job.clientId);
                const project = client?.projects?.find((p: any) => p.name === job.projectId);
                if (!project || project.category !== 'Des+Print') return null;
                const printingJobExists = jobs.some(
                  j => j.projectId === job.projectId && j.clientId === job.clientId && j.type === 'Printing'
                );
                if (printingJobExists) return null;
                return (
                  <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl text-xs text-purple-800 font-semibold flex items-start gap-2">
                    <span className="text-base leading-none mt-0.5">🖨️</span>
                    <div>
                      <p className="font-bold text-purple-900">Des+Print Project Detected</p>
                      <p className="font-normal mt-0.5 text-purple-700">Once this Designing job is marked complete, a <strong>Printing job</strong> will be automatically created for the project <span className="font-bold">"{job.projectId}"</span>.</p>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block flex items-center gap-1.5">
                  <Link className="w-3.5 h-3.5 text-primary" /> Work Output / Delivery Link (URL)
                </label>
                <input 
                  type="url" 
                  value={completionWorkLink}
                  onChange={e => setCompletionWorkLink(e.target.value)}
                  placeholder="https://drive.google.com/file/d/... or https://figma.com/..."
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                />
                <p className="text-[11px] text-gray-400 mt-1">Google Drive, Dropbox, Canva, Figma link, or client preview URL.</p>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block flex items-center gap-1.5">
                  <Folder className="w-3.5 h-3.5 text-emerald-600" /> Work Location / Completion Notes
                </label>
                <input 
                  type="text" 
                  value={completionWorkLocation}
                  onChange={e => setCompletionWorkLocation(e.target.value)}
                  placeholder="e.g. Server/Print_Ready/Brochure_v2.pdf or Handed to client"
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                />
                <p className="text-[11px] text-gray-400 mt-1">Local server path, storage folder, or physical delivery notes.</p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button 
                  type="button" 
                  onClick={() => setCompletionModalJobId(null)}
                  className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-all"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={!completionWorkLink.trim() && !completionWorkLocation.trim()}
                  className={`px-6 py-2 text-sm font-semibold text-white rounded-xl transition-all shadow-md flex items-center gap-1.5 ${
                    !completionWorkLink.trim() && !completionWorkLocation.trim()
                      ? 'bg-gray-300 cursor-not-allowed opacity-70'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" /> Save & Mark Completed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delay Reason Modal */}
      {delayModalJob && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setDelayModalJob(null)}></div>
          <div className="relative bg-white shadow-2xl rounded-3xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-rose-50/50">
              <h2 className="text-lg font-black text-rose-800 flex items-center gap-2">
                <span>⚠️</span> Timeline Exceeded — Explanation Required
              </h2>
              <button onClick={() => setDelayModalJob(null)} className="p-1 text-gray-400 hover:text-gray-700 rounded-full">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveDelayReason} className="p-6 space-y-4">
              <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl text-xs space-y-1">
                <p className="font-bold text-amber-900 text-sm">{delayModalJob.title}</p>
                <p className="text-amber-800">
                  <span className="font-bold">Assigned Staff:</span> {getStaffName(delayModalJob.teamId)}
                </p>
                <p className="text-amber-800">
                  <span className="font-bold">Estimated Timeline:</span> {delayModalJob.estimatedTime} {delayModalJob.estimatedTimeUnit || (isPrintingJob(delayModalJob) ? 'Days' : 'Hours')}
                </p>
                <p className="text-rose-700 font-bold">
                  <span className="font-bold">Tracked Work Time:</span> {isPrintingJob(delayModalJob) ? formatPrintDays(delayModalJob.trackedTime || 0) : formatTime(delayModalJob.trackedTime || 0)} (Exceeded)
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  Reason for Timeline Delay <span className="text-rose-500">*</span>
                </label>
                <textarea 
                  required 
                  rows={3} 
                  placeholder="Employee / Staff note explaining why work took longer than expected..." 
                  value={delayReasonInput} 
                  onChange={e => setDelayReasonInput(e.target.value)} 
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 text-gray-800"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setDelayModalJob(null)} className="px-4 py-2 font-bold text-gray-600 hover:bg-gray-100 rounded-xl text-sm">
                  Cancel
                </button>
                <button type="submit" className="px-6 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-sm shadow-md transition-colors">
                  Save Explanation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Quick Add Client Modal */}
      <QuickAddClientModal
        isOpen={isQuickClientModalOpen}
        onClose={() => setIsQuickClientModalOpen(false)}
        initialName={quickClientName}
        onClientCreated={(newClient) => {
          setFormData(prev => ({ ...prev, clientId: newClient.id, projectId: '' }));
          setIsQuickClientModalOpen(false);
        }}
      />
      {/* Quick Add Product Modal */}
      <QuickAddProductModal
        isOpen={isQuickProductModalOpen}
        onClose={() => setIsQuickProductModalOpen(false)}
        initialName={quickProductName}
        initialType={newJobType === 'Des+Print' ? 'Designing' : newJobType}
        onProductCreated={(newProd) => {
          const autoPrice = (!isEmployee && newProd && newProd.price !== undefined && newProd.price !== null && newProd.price !== '') ? String(newProd.price) : (isEmployee ? '' : formData.totalAmount);
          const autoTime = (newProd && (newProd.estimated_time || newProd.estimatedTime)) ? String(newProd.estimated_time || newProd.estimatedTime) : formData.estimatedTime;
          const autoTimeUnit = (newProd && (newProd.estimated_time_unit || newProd.estimatedTimeUnit)) ? (newProd.estimated_time_unit || newProd.estimatedTimeUnit) : formData.estimatedTimeUnit;
          const autoDue = calculateDeadlineFromTimeline(autoTime, autoTimeUnit);
          
          setFormData(prev => ({
            ...prev,
            productId: newProd.id,
            totalAmount: autoPrice,
            estimatedTime: autoTime,
            estimatedTimeUnit: autoTimeUnit,
            ...(autoDue ? { dueDate: autoDue } : {})
          }));
          setIsQuickProductModalOpen(false);
        }}
      />
      {/* View-Only Job Details Modal */}
      {viewOnlyJob && (
        <JobDetailsModal
          job={viewOnlyJob}
          onClose={() => setViewOnlyJob(null)}
        />
      )}
      {/* Research Summary Modal when switching from Research to a Job */}
      {pendingResearchSwitchJobId && activeJobTracker && (
        <ResearchNotesModal
          activityTitle={resolveActivityTitle(activeJobTracker.jobId, fieldDuties)}
          elapsedSeconds={Math.max(0, Math.floor((Date.now() - activeJobTracker.startTime) / 1000))}
          confirmLabel="Save Research & Start Job"
          onConfirm={async (note) => {
            const targetJobId = pendingResearchSwitchJobId;
            setPendingResearchSwitchJobId(null);
            await handleStartTracker(targetJobId, note);
          }}
          onCancel={() => setPendingResearchSwitchJobId(null)}
        />
      )}
    </div>
  );
}
