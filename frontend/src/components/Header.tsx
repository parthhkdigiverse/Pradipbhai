import { Menu, Bell, Clock, X, User, LogOut, ArrowRightLeft, AlertTriangle, Briefcase, Calendar, Sparkles, ArrowRight, MapPin, AlertCircle } from 'lucide-react';
import { useData } from '../context/DataContext';
import { requestBrowserIdlePermission } from '../utils/systemIdle';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { calculateLatePunchIn } from '../utils/attendanceUtils';
import { formatDate } from '../utils/dateFormatter';
import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { istDateStr, istTimeHHMM } from '../utils/dateUtils';
import { ResearchNotesModal } from './ResearchNotesModal';
import {
  RESEARCH_ACTIVITY_ID,
  RESEARCH_ACTIVITY_TITLE,
  formatResearchDailyTask,
  isResearchActivity,
  resolveActivityTitle,
} from '../utils/researchActivity';

export function Header({
  setCurrentPage,
  isCollapsed,
  setIsCollapsed,
  isMobileOpen,
  setIsMobileOpen,
}: {
  setCurrentPage?: (page: string) => void;
  isCollapsed?: boolean;
  setIsCollapsed?: (val: boolean) => void;
  isMobileOpen?: boolean;
  setIsMobileOpen?: (val: boolean | ((prev: boolean) => boolean)) => void;
}) {
  const toast = useToast();
  const { isPunchedIn, setIsPunchedIn, punchInTime, setPunchInTime, activeJobTracker, setActiveJobTracker, jobs, updateJob, addWorkLog, addAttendance, updateAttendance, attendance, currentUserRole, currentUser, staff, hasPermission, leaveRequests, dailyProgressRecords, addDailyProgress, updateDailyProgress, isPunchInModalOpen, setIsPunchInModalOpen, fieldDuties } = useData();
  const { dateFormat, officeStartTime, lateBufferMinutes, enableLatePenalty, latePenaltyAction, latePenaltyAmount } = useSettings();
  const isAdmin = (currentUserRole || '').toLowerCase() === 'admin';
  const isManager = (currentUserRole || '').toLowerCase() === 'manager';
  const isEmployee = !isAdmin && !isManager;
  const canPunch = !isAdmin && hasPermission(currentUserRole, 'Punch In/Out');
  const [elapsedJobTime, setElapsedJobTime] = useState(0);
  const [managerShiftElapsed, setManagerShiftElapsed] = useState(0);
  const [showJobModal, setShowJobModal] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [geoRestrictionsEnabled, setGeoRestrictionsEnabled] = useState<boolean>(false);
  const [punchPincode, setPunchPincode] = useState<string>('');
  const [punchError, setPunchError] = useState<string | null>(null);
  const [showManagerPinModal, setShowManagerPinModal] = useState<boolean>(false);
  const [isPunchingOut, setIsPunchingOut] = useState<boolean>(false);
  const [switchResearchNote, setSwitchResearchNote] = useState<string>('');
  const [showResearchPunchOutModal, setShowResearchPunchOutModal] = useState<boolean>(false);
  const [lateWarningAlert, setLateWarningAlert] = useState<{ note: string; lateMins: number; penalty: number; action: string } | null>(null);

  useEffect(() => {
    if (isAdmin) return;
    fetch('/api/auth/restrictions-policy')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data && typeof data.enableGeoRestrictions === 'boolean') {
          setGeoRestrictionsEnabled(data.enableGeoRestrictions);
        }
      })
      .catch(() => {});
  }, [isAdmin, showJobModal, showManagerPinModal]);

  const notificationRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const isPunchingOutRef = useRef<boolean>(false);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notificationRef.current && !notificationRef.current.contains(target)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowNotifications(false);
        setShowProfileMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const userEmail = localStorage.getItem('userEmail') || 'admin@alphacreative.com';
  const displayUserName = currentUser?.name || 'System Admin';
  const displayUserEmail = currentUser?.email || userEmail;
  const userKey = currentUser?.id || displayUserEmail;

  const [headerAvatarUrl, setHeaderAvatarUrl] = useState<string>(() => {
    return (
      localStorage.getItem(`user_avatar_${userKey}`) ||
      (currentUser as any)?.avatarUrl ||
      (currentUser as any)?.avatar_url ||
      `https://i.pravatar.cc/150?u=${displayUserEmail}`
    );
  });

  useEffect(() => {
    const syncAvatar = () => {
      const saved = localStorage.getItem(`user_avatar_${userKey}`);
      if (saved) {
        setHeaderAvatarUrl(saved);
      } else {
        setHeaderAvatarUrl(`https://i.pravatar.cc/150?u=${displayUserEmail}`);
      }
    };
    window.addEventListener('avatarChanged', syncAvatar);
    return () => window.removeEventListener('avatarChanged', syncAvatar);
  }, [userKey, displayUserEmail]);

  // Dynamic Notifications calculation
  const userStaffName = currentUser?.name;
  const userStaffId = currentUser?.id;
  const isUserAdmin = currentUserRole === 'Admin' || currentUserRole === 'Manager';

  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(`read_notifs_${userStaffId || 'guest'}`) || '[]');
    } catch {
      return [];
    }
  });

  const computedNotifications = useMemo(() => {
    const list: Array<{ id: string; title: string; message: string; time: string; type: 'job' | 'late' | 'leave' | 'progress'; unread: boolean }> = [];

    // 1. Assigned Jobs
    const myJobs = jobs.filter((j: any) => 
      j.status !== 'Completed' && j.status !== 'Delivered' && (
        isUserAdmin || 
        j.assignedTo === userStaffName || 
        j.assigned_to === userStaffName || 
        (j.assignedStaffIds && j.assignedStaffIds.includes(userStaffId))
      )
    ).slice(0, 4);

    myJobs.forEach((j: any) => {
      const isUnread = !readNotificationIds.includes(`job-${j.id}`);
      list.push({
        id: `job-${j.id}`,
        title: `Active Job: ${j.title || j.id}`,
        message: `Status: ${j.status || 'Pending'} • Client: ${j.clientName || j.client || 'Standard'}`,
        time: j.created_at ? new Date(j.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active Task',
        type: 'job',
        unread: isUnread
      });
    });

    // 1.5. Jobs Pending Review for Admin/Manager
    if (isUserAdmin) {
      const reviewJobs = jobs.filter((j: any) => j.status === 'Under Review').slice(0, 3);
      reviewJobs.forEach((j: any) => {
        const notifId = `job-review-${j.id}`;
        list.push({
          id: notifId,
          title: `🔍 Job Submitted for Review: ${j.title || j.id}`,
          message: `Work completed by team. Needs manager/admin review and approval.`,
          time: j.dueDate ? formatDate(j.dueDate, dateFormat) : 'Needs Review',
          type: 'job',
          unread: !readNotificationIds.includes(notifId)
        });
      });
    }

    // 2. Today's Attendance / Late check
    const todayStr = istDateStr();
    const myAttToday = attendance.find((a: any) => 
      ((a.staffId || a.staff_id) === userStaffId || (a.staffName || a.staff_name) === userStaffName) && 
      a.date === todayStr
    );
    if (myAttToday && (myAttToday.isLate || myAttToday.is_late || (myAttToday.lateMinutes && myAttToday.lateMinutes > 0))) {
      const attId = `att-late-${myAttToday.id || todayStr}`;
      const isUnread = !readNotificationIds.includes(attId);
      list.push({
        id: attId,
        title: '⚠️ Late Punch-In Logged',
        message: myAttToday.warningNote || myAttToday.warning_note || `Late punch-in logged (${myAttToday.lateMinutes || myAttToday.late_minutes || 0}m late).`,
        time: myAttToday.checkIn || myAttToday.check_in || 'Today',
        type: 'late',
        unread: isUnread
      });
    }

    // 3. Leave Requests Notifications
    if (leaveRequests && Array.isArray(leaveRequests)) {
      if (isUserAdmin) {
        // Pending leave applications requiring admin/manager review
        const pendingLeaves = leaveRequests.filter((l: any) => l.status === 'Pending').slice(0, 3);
        pendingLeaves.forEach((l: any) => {
          const leaveId = `leave-${l.id}`;
          list.push({
            id: leaveId,
            title: `📋 Leave Request: ${l.staffName || 'Staff'}`,
            message: `${l.type || 'Casual'} Leave from ${formatDate(l.fromDate, dateFormat)} to ${formatDate(l.toDate, dateFormat)} (${l.days} days).`,
            time: l.appliedOn ? formatDate(l.appliedOn, dateFormat) : 'Pending Review',
            type: 'leave',
            unread: !readNotificationIds.includes(leaveId)
          });
        });
      } else {
        // Status updates on employee's leave requests
        const myLeaves = leaveRequests.filter((l: any) => (l.staffId === userStaffId || l.staffName === userStaffName)).slice(0, 3);
        myLeaves.forEach((l: any) => {
          const leaveId = `leave-status-${l.id}`;
          list.push({
            id: leaveId,
            title: `📋 Leave Application ${l.status}`,
            message: `${l.type} Leave (${formatDate(l.fromDate, dateFormat)} to ${formatDate(l.toDate, dateFormat)}): Status is ${l.status}.`,
            time: (l.reviewedOn ? formatDate(l.reviewedOn, dateFormat) : '') || (l.appliedOn ? formatDate(l.appliedOn, dateFormat) : '') || 'Recent',
            type: 'leave',
            unread: !readNotificationIds.includes(leaveId)
          });
        });
      }
    }

    // 4. Daily Progress Report Notifications
    if (dailyProgressRecords && Array.isArray(dailyProgressRecords)) {
      if (isUserAdmin) {
        const pendingProgress = dailyProgressRecords.filter((p: any) => (p.verificationStatus || p.verification_status) === 'Pending').slice(0, 3);
        pendingProgress.forEach((p: any) => {
          const progId = `prog-${p.id}`;
          list.push({
            id: progId,
            title: `📊 Daily Progress: ${p.employeeName || p.employee_name || 'Staff Member'}`,
            message: `Submitted progress report for ${formatDate(p.date, dateFormat)}. Pending verification.`,
            time: p.submittedAt || p.submitted_at || 'Today',
            type: 'progress',
            unread: !readNotificationIds.includes(progId)
          });
        });
      } else {
        const myProgress = dailyProgressRecords.filter((p: any) => (p.employeeName || p.employee_name) === userStaffName && (p.verificationStatus || p.verification_status) === 'Verified').slice(0, 2);
        myProgress.forEach((p: any) => {
          const progId = `prog-verified-${p.id}`;
          list.push({
            id: progId,
            title: `⭐ Daily Report Verified`,
            message: `Your progress report for ${formatDate(p.date, dateFormat)} was verified by ${p.verifiedBy || p.verified_by || 'Manager'}${p.rating ? ` (Rating: ${p.rating}★)` : ''}.`,
            time: p.date ? formatDate(p.date, dateFormat) : 'Recent',
            type: 'progress',
            unread: !readNotificationIds.includes(progId)
          });
        });
      }
    }

    return list;
  }, [jobs, attendance, leaveRequests, dailyProgressRecords, currentUser, isUserAdmin, userStaffName, userStaffId, readNotificationIds, dateFormat]);

  const unreadCount = computedNotifications.filter(n => n.unread).length;

  const markAllNotificationsRead = () => {
    const allIds = computedNotifications.map(n => n.id);
    setReadNotificationIds(allIds);
    localStorage.setItem(`read_notifs_${userStaffId || 'guest'}`, JSON.stringify(allIds));
  };

  interface ToastNotificationItem {
    id: string;
    title: string;
    message: string;
    time: string;
    type: 'job' | 'late' | 'leave' | 'progress';
  }

  const [activeToasts, setActiveToasts] = useState<ToastNotificationItem[]>([]);
  const shownToastIdsRef = useRef<Set<string>>(new Set<string>());
  const isInitialMountRef = useRef<boolean>(true);

  // Request browser desktop notification permissions if supported
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  // Monitor for new unread notifications and pop them up
  useEffect(() => {
    if (computedNotifications.length === 0) return;

    // Filter unread notifications that haven't been shown as a toast popup yet
    const unreadUnshown = computedNotifications.filter(
      n => n.unread && !shownToastIdsRef.current.has(n.id)
    );

    if (unreadUnshown.length === 0) return;

    // On initial mount, show at most the latest 1 unread notification to avoid spamming
    const itemsToToast = isInitialMountRef.current 
      ? unreadUnshown.slice(0, 1) 
      : unreadUnshown.slice(0, 2);

    // Register all unread items as processed so they don't pop up again
    unreadUnshown.forEach(n => shownToastIdsRef.current.add(n.id));
    isInitialMountRef.current = false;

    if (itemsToToast.length > 0) {
      // Trigger native desktop notification + window flash in Electron / Browser
      itemsToToast.forEach(item => {
        try {
          (window as any).electronAPI?.showNotification?.({
            title: item.title,
            body: item.message
          });
          (window as any).electronAPI?.flashFrame?.();
        } catch {}

        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(item.title, {
              body: item.message,
              icon: '/favicon.ico'
            });
          } catch {}
        }
      });

      // Add to visible in-app toast popups stack
      setActiveToasts(prev => {
        const existingIds = new Set(prev.map(t => t.id));
        const newOnes = itemsToToast.filter(t => !existingIds.has(t.id));
        return [...prev, ...newOnes].slice(-3);
      });
    }
  }, [computedNotifications]);

  // Auto-dismiss each toast after 6 seconds
  useEffect(() => {
    if (activeToasts.length === 0) return;
    const timer = setTimeout(() => {
      setActiveToasts(prev => prev.slice(1));
    }, 6000);
    return () => clearTimeout(timer);
  }, [activeToasts]);

  const dismissToast = (id: string) => {
    setActiveToasts(prev => prev.filter(t => t.id !== id));
  };

  const handleToastClick = (toast: ToastNotificationItem) => {
    if (toast.type === 'job' && setCurrentPage) setCurrentPage('jobs');
    if (toast.type === 'late' && setCurrentPage) setCurrentPage('attendance');
    if (toast.type === 'leave' && setCurrentPage) setCurrentPage('leaves');
    if (toast.type === 'progress' && setCurrentPage) setCurrentPage('daily-progress');

    // Mark notification as read
    setReadNotificationIds(prev => {
      const updated = Array.from(new Set([...prev, toast.id]));
      localStorage.setItem(`read_notifs_${userStaffId || 'guest'}`, JSON.stringify(updated));
      return updated;
    });

    dismissToast(toast.id);
  };

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (activeJobTracker) {
      interval = setInterval(() => {
        setElapsedJobTime(Math.floor((Date.now() - activeJobTracker.startTime) / 1000));
      }, 1000);
    } else {
      setElapsedJobTime(0);
    }
    return () => clearInterval(interval);
  }, [activeJobTracker]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isManager && isPunchedIn && punchInTime) {
      const updateElapsed = () => {
        setManagerShiftElapsed(Math.max(0, Math.floor((Date.now() - punchInTime) / 1000)));
      };
      updateElapsed();
      interval = setInterval(updateElapsed, 1000);
    } else {
      setManagerShiftElapsed(0);
    }
    return () => clearInterval(interval);
  }, [isManager, isPunchedIn, punchInTime]);

  const isPunchedInOrActive = isPunchedIn || Boolean(activeJobTracker);
  const isTrackingResearch = Boolean(
    activeJobTracker && isResearchActivity(activeJobTracker.jobId, fieldDuties)
  );

  const syncTaskToDailyProgress = async (
    staffName: string,
    roleName: string,
    dateStr: string,
    taskEntry: string,
    durationSec: number
  ) => {
    try {
      const addedHours = durationSec > 0 ? (Number((durationSec / 3600).toFixed(1)) || 0.1) : 0;
      const existingProg = (dailyProgressRecords || []).find(
        (p: any) =>
          (p.employeeName || p.employee_name)?.toLowerCase() === staffName.toLowerCase() &&
          p.date === dateStr
      );
      if (existingProg) {
        const currentTasksDone = Array.isArray(existingProg.tasksDone || existingProg.tasks_done)
          ? existingProg.tasksDone || existingProg.tasks_done
          : [];
        const updatedTasksDone = Array.from(new Set([...currentTasksDone, taskEntry]));
        const updatedHours = Number(
          ((existingProg.hoursLogged || existingProg.hours_logged || 0) + addedHours).toFixed(1)
        );
        await updateDailyProgress(existingProg.id, {
          tasks_done: updatedTasksDone,
          hours_logged: updatedHours,
        });
      } else {
        await addDailyProgress({
          employee_name: staffName,
          role: roleName,
          date: dateStr,
          tasks_done: [taskEntry],
          tasks_pending: [],
          hours_logged: addedHours,
          verification_status: 'Pending',
          rating: 0,
        });
      }
    } catch (err) {
      console.error('Failed to auto-sync daily progress:', err);
    }
  };

  const handlePunchOut = async (researchNote?: string) => {
    if (!isPunchedInOrActive || isPunchingOutRef.current) return;
    isPunchingOutRef.current = true;
    setIsPunchingOut(true);
    setIsPunchedIn(false);
    try {
      const endTime = Date.now();
      const sessionStartTime = activeJobTracker?.startTime || punchInTime || endTime;
      const sessionDuration = Math.max(0, Math.floor((endTime - sessionStartTime) / 1000));
      const trimmedResearchNote = String(researchNote || '').trim();
      const endedResearch = Boolean(
        activeJobTracker && isResearchActivity(activeJobTracker.jobId, fieldDuties)
      );

      let finalJobId = 'N/A';
      let finalJobTitle = 'N/A';

      if (activeJobTracker) {
        finalJobId = activeJobTracker.jobId;
        const job = jobs.find(j => j.id === finalJobId);
        if (job) {
          finalJobTitle = job.title;
          await updateJob(finalJobId, { trackedTime: (job.trackedTime || 0) + sessionDuration, status: 'Pending', startedAt: null });
        } else if (finalJobId === RESEARCH_ACTIVITY_ID || finalJobId.startsWith('activity-') || finalJobId.startsWith('fd-')) {
          finalJobTitle = resolveActivityTitle(finalJobId, fieldDuties);
        } else {
          finalJobTitle = 'General Work';
        }
        setActiveJobTracker(null);
      } else if (isManager) {
        finalJobId = 'manager-shift';
        finalJobTitle = 'Management & Supervision';
      }

      // Resolve current user
      const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
      const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';

      // Save only the current job/shift session to Work Logs (switched jobs were already logged on switch)
      const todayStr = istDateStr(endTime);
      const checkOutStr = istTimeHHMM(endTime);
      const checkInStr = punchInTime ? istTimeHHMM(punchInTime) : checkOutStr;

      if ((sessionDuration > 0 || (endedResearch && trimmedResearchNote)) && finalJobId !== 'N/A') {
        await addWorkLog({
          staff_id: loggedStaffId,
          staff_name: loggedStaffName,
          job_id: finalJobId,
          job_title: finalJobTitle,
          date: todayStr,
          start_time: sessionStartTime,
          end_time: endTime,
          duration: sessionDuration,
          hours: sessionDuration / 3600,
          ...(trimmedResearchNote ? { description: trimmedResearchNote } : {}),
        });
      }

      // Save attendance check-out to DB via API (looking up open punch across today or yesterday if overnight)
      const myAtts = attendance.filter(a => (a.staffId || a.staff_id) === loggedStaffId);
      const openRecord =
        myAtts.find(a => a.date === todayStr && Array.isArray(a.punches) && a.punches.some((p: any) => !p.out)) ||
        [...myAtts]
          .filter(a => Array.isArray(a.punches) && a.punches.some((p: any) => !p.out))
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
      const existingRecord = openRecord || myAtts.find(a => a.date === todayStr);

      try {
        if (existingRecord) {
          const existingPunches = existingRecord.punches || [];
          const recDate = String(existingRecord.date || todayStr).slice(0, 10);
          const crossedMidnight = recDate < todayStr;
          const closeTimeOnRec = crossedMidnight ? '23:59' : checkOutStr;

          let hasClosedActive = false;
          const newPunches = existingPunches.map((p: any) => {
            if (!p.out) {
              hasClosedActive = true;
              return { ...p, out: closeTimeOnRec, jobId: null, jobStartedAt: null };
            }
            return p;
          });
          if (!hasClosedActive && !crossedMidnight) {
            newPunches.push({ in: checkInStr, out: checkOutStr, jobId: null, jobStartedAt: null });
          }
          await updateAttendance(existingRecord.id, {
            status: 'Present',
            check_in: existingRecord.checkIn || existingRecord.check_in || checkInStr,
            check_out: closeTimeOnRec,
            punches: newPunches,
            is_punch: true
          });

          if (crossedMidnight && checkOutStr !== '00:00') {
            const todayRec = myAtts.find(a => a.date === todayStr);
            const contPunch = { in: '00:00', out: checkOutStr, jobId: null, jobStartedAt: null };
            if (todayRec) {
              await updateAttendance(todayRec.id, {
                status: 'Present',
                check_in: todayRec.checkIn || todayRec.check_in || '00:00',
                check_out: checkOutStr,
                punches: [contPunch, ...(todayRec.punches || [])],
                is_punch: true
              });
            } else {
              await addAttendance({
                staff_id: loggedStaffId,
                staff_name: loggedStaffName,
                date: todayStr,
                status: 'Present',
                check_in: '00:00',
                check_out: checkOutStr,
                punches: [contPunch],
                is_punch: true
              });
            }
          }
        } else {
          await addAttendance({
            staff_id: loggedStaffId,
            staff_name: loggedStaffName,
            date: todayStr,
            status: 'Present',
            check_in: checkInStr,
            check_out: checkOutStr,
            punches: [{ in: checkInStr, out: checkOutStr, jobId: null, jobStartedAt: null }],
            is_punch: true
          });
        }
      } catch (err: any) {
        toast.error(err?.message || 'Unable to save punch-out due to access restrictions.');
      }

      // Auto-sync Daily Progress report for today
      const progressTaskLabel = isManager
        ? 'Management & Supervision'
        : endedResearch && trimmedResearchNote
        ? formatResearchDailyTask(trimmedResearchNote, finalJobTitle)
        : finalJobTitle;
      await syncTaskToDailyProgress(
        loggedStaffName,
        isManager ? currentUser?.role || 'Manager' : currentUser?.role || 'Staff Member',
        todayStr,
        progressTaskLabel,
        sessionDuration
      );

      setPunchInTime(null);
    } finally {
      isPunchingOutRef.current = false;
      setIsPunchingOut(false);
    }
  };

  const executeManagerPunchIn = async (pinCode?: string) => {
    const now = Date.now();
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';
    const todayStr = istDateStr(now);
    const checkInStr = istTimeHHMM(now);
    const existingRecord = attendance.find(a => (a.staffId || a.staff_id) === loggedStaffId && a.date === todayStr);

    try {
      const loggedStaff = staff.find((s: any) => s.id === (currentUser?.id || '') || (s.email && s.email.toLowerCase() === currentUser?.email?.toLowerCase()));
      const effectiveStartTime = loggedStaff?.officeStartTime || loggedStaff?.office_start_time || (currentUser as any)?.officeStartTime || officeStartTime;
      const shouldComputeLate = !existingRecord || !existingRecord.status || existingRecord.status === 'Absent' || existingRecord.status === 'Unmarked';
      const lateCalc = shouldComputeLate
        ? calculateLatePunchIn(
            checkInStr,
            effectiveStartTime,
            lateBufferMinutes,
            enableLatePenalty,
            latePenaltyAction,
            latePenaltyAmount
          )
        : null;

      if (existingRecord) {
        const existingPunches = existingRecord.punches || [];
        const closedPunches = existingPunches.map((p: any) => {
          if (!p.out) return { ...p, out: checkInStr };
          return p;
        });
        const newPunches = [...closedPunches, { in: checkInStr, out: '' }];
        await updateAttendance(existingRecord.id, {
          status: lateCalc ? (lateCalc.status || 'Present') : (existingRecord.status || 'Present'),
          check_in: existingRecord.checkIn || existingRecord.check_in || checkInStr,
          punches: newPunches,
          is_late: lateCalc ? lateCalc.isLate : (existingRecord.isLate || existingRecord.is_late || false),
          late_minutes: lateCalc ? lateCalc.lateMinutes : (existingRecord.lateMinutes || existingRecord.late_minutes || 0),
          penalty_amount: lateCalc ? lateCalc.penaltyAmount : (existingRecord.penaltyAmount || existingRecord.penalty_amount || 0),
          warning_note: lateCalc ? lateCalc.warningNote : (existingRecord.warningNote || existingRecord.warning_note || ''),
          pincode: pinCode || undefined,
          is_punch: true
        });
      } else {
        await addAttendance({
          staff_id: loggedStaffId,
          staff_name: loggedStaffName,
          date: todayStr,
          status: lateCalc?.status || 'Present',
          check_in: checkInStr,
          check_out: '',
          punches: [{ in: checkInStr, out: '' }],
          is_late: lateCalc?.isLate || false,
          late_minutes: lateCalc?.lateMinutes || 0,
          penalty_amount: lateCalc?.penaltyAmount || 0,
          warning_note: lateCalc?.warningNote || '',
          pincode: pinCode || undefined,
          is_punch: true
        });
      }

      if (lateCalc?.isLate) {
        setLateWarningAlert({
          note: lateCalc.warningNote,
          lateMins: lateCalc.lateMinutes,
          penalty: lateCalc.penaltyAmount,
          action: latePenaltyAction
        });
      }
      setIsPunchedIn(true);
      setPunchInTime(now);
      setShowManagerPinModal(false);
      setPunchPincode('');
      setPunchError(null);
    } catch (err: any) {
      const msg = err?.message || 'Unable to punch in due to access restrictions.';
      if (typeof msg === 'string' && msg.toLowerCase().includes('pin code')) {
        setGeoRestrictionsEnabled(true);
        setPunchError(msg);
        setShowManagerPinModal(true);
      } else {
        setPunchError(msg);
        if (!showManagerPinModal) toast.error(msg);
      }
    }
  };

  const handlePunchToggle = async () => {
    if (isPunchedInOrActive) {
      if (isEmployee && isTrackingResearch) {
        setShowResearchPunchOutModal(true);
        return;
      }
      await handlePunchOut();
    } else {
      if (!isAdmin) {
        void requestBrowserIdlePermission();
      }
      setPunchError(null);
      setPunchPincode('');
      if (isEmployee) {
        setShowJobModal(true);
        setIsPunchInModalOpen(true);
        return;
      }
      if (geoRestrictionsEnabled) {
        setShowManagerPinModal(true);
        return;
      }
      await executeManagerPunchIn();
    }
  };

  // If an employee is punched in but has no active job tracker, force open the punch-in modal to select a job
  // Managers do not perform jobs, so job selection is not required for managers
  useEffect(() => {
    if (isEmployee && isPunchedIn && !activeJobTracker) {
      setShowJobModal(true);
      setIsPunchInModalOpen(true);
    } else if (activeJobTracker) {
      setShowJobModal(false);
      setIsPunchInModalOpen(false);
    }
  }, [isEmployee, isPunchedIn, activeJobTracker]);

  const handleCloseJobModal = async () => {
    const shouldPunchOut = isEmployee && isPunchedIn && !activeJobTracker;
    setShowJobModal(false);
    setIsPunchInModalOpen(false);
    setSelectedJobId('');
    setSwitchResearchNote('');
    setPunchError(null);
    setPunchPincode('');

    if (shouldPunchOut) {
      await handlePunchOut();
    }
  };

  useEffect(() => {
    if (isEmployee && (showJobModal || isPunchInModalOpen)) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          handleCloseJobModal();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isEmployee, showJobModal, isPunchInModalOpen, isPunchedIn, activeJobTracker]);

  const confirmPunchIn = async () => {
    if (!selectedJobId) return;
    setPunchError(null);
    if (!isPunchedIn && geoRestrictionsEnabled && !punchPincode.trim()) {
      setPunchError('Please enter your 6-digit Location PIN code to punch in.');
      return;
    }

    const now = Date.now();
    // Resolve current user
    const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
    const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';

    // Save attendance check-in to DB via API BEFORE marking user punched in
    const todayStr = istDateStr(now);
    const checkInStr = istTimeHHMM(now);
    const existingRecord = attendance.find(a => (a.staffId || a.staff_id) === loggedStaffId && a.date === todayStr);

    let lateCalcToAlert: { note: string; lateMins: number; penalty: number; action: string } | null = null;

    try {
      const loggedStaff = staff.find((s: any) => s.id === (currentUser?.id || '') || (s.email && s.email.toLowerCase() === currentUser?.email?.toLowerCase()));
      const effectiveStartTime = loggedStaff?.officeStartTime || loggedStaff?.office_start_time || (currentUser as any)?.officeStartTime || officeStartTime;
      const shouldComputeLate = !existingRecord || !existingRecord.status || existingRecord.status === 'Absent' || existingRecord.status === 'Unmarked';
      const lateCalc = shouldComputeLate
        ? calculateLatePunchIn(
            checkInStr,
            effectiveStartTime,
            lateBufferMinutes,
            enableLatePenalty,
            latePenaltyAction,
            latePenaltyAmount
          )
        : null;

      if (existingRecord) {
        const existingPunches = existingRecord.punches || [];
        let updatedActive = false;
        const updatedPunches = existingPunches.map((p: any) => {
          if (!p.out) {
            updatedActive = true;
            return { ...p, jobId: selectedJobId, jobStartedAt: now };
          }
          return p;
        });
        const newPunches = updatedActive ? updatedPunches : [...updatedPunches, { in: checkInStr, out: '', jobId: selectedJobId, jobStartedAt: now }];
        await updateAttendance(existingRecord.id, {
          status: lateCalc ? (lateCalc.status || 'Present') : (existingRecord.status || 'Present'),
          check_in: existingRecord.checkIn || existingRecord.check_in || checkInStr,
          punches: newPunches,
          is_late: lateCalc ? lateCalc.isLate : (existingRecord.isLate || existingRecord.is_late || false),
          late_minutes: lateCalc ? lateCalc.lateMinutes : (existingRecord.lateMinutes || existingRecord.late_minutes || 0),
          penalty_amount: lateCalc ? lateCalc.penaltyAmount : (existingRecord.penaltyAmount || existingRecord.penalty_amount || 0),
          warning_note: lateCalc ? lateCalc.warningNote : (existingRecord.warningNote || existingRecord.warning_note || ''),
          pincode: punchPincode.trim() || undefined,
          is_punch: true
        });
      } else {
        await addAttendance({
          staff_id: loggedStaffId,
          staff_name: loggedStaffName,
          date: todayStr,
          status: lateCalc?.status || 'Present',
          check_in: checkInStr,
          check_out: '',
          punches: [{ in: checkInStr, out: '', jobId: selectedJobId, jobStartedAt: now }],
          is_late: lateCalc?.isLate || false,
          late_minutes: lateCalc?.lateMinutes || 0,
          penalty_amount: lateCalc?.penaltyAmount || 0,
          warning_note: lateCalc?.warningNote || '',
          pincode: punchPincode.trim() || undefined,
          is_punch: true
        });
      }

      if (lateCalc?.isLate) {
        lateCalcToAlert = {
          note: lateCalc.warningNote,
          lateMins: lateCalc.lateMinutes,
          penalty: lateCalc.penaltyAmount,
          action: latePenaltyAction
        };
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to punch in due to access restrictions.';
      if (typeof msg === 'string' && msg.toLowerCase().includes('pin code')) {
        setGeoRestrictionsEnabled(true);
      }
      setPunchError(msg);
      return;
    }

    setIsPunchedIn(true);
    if (!punchInTime) {
      setPunchInTime(now);
    }
    setActiveJobTracker({ jobId: selectedJobId, startTime: now });

    const targetJob = jobs.find(j => j.id === selectedJobId);
    if (targetJob && selectedJobId !== RESEARCH_ACTIVITY_ID && !selectedJobId.startsWith('activity-') && !selectedJobId.startsWith('fd-')) {
      await updateJob(selectedJobId, { status: 'Progress', startedAt: new Date(now).toISOString() });
    }

    if (lateCalcToAlert) {
      setLateWarningAlert(lateCalcToAlert);
    }

    setShowJobModal(false);
    setIsPunchInModalOpen(false);
    setSelectedJobId('');
    setPunchPincode('');
    setPunchError(null);
  };

  const handleSwitchJob = async () => {
    if (!selectedJobId) return;
    const trimmedResearchNote = switchResearchNote.trim();
    if (isTrackingResearch && !trimmedResearchNote) {
      setPunchError('Please enter what research you completed before switching tasks.');
      return;
    }
    const now = Date.now();

    // Save time for previous tracked job / activity
    if (activeJobTracker) {
      const elapsed = Math.max(0, Math.floor((now - activeJobTracker.startTime) / 1000));
      const prevJob = jobs.find(j => j.id === activeJobTracker.jobId);
      const loggedStaffId = currentUser?.id || staff[0]?.id || '1';
      const loggedStaffName = currentUser?.name || staff.find(s => s.id === loggedStaffId)?.name || 'Unknown';
      const todayStr = istDateStr(now);

      if (prevJob) {
        await updateJob(activeJobTracker.jobId, {
          trackedTime: (prevJob.trackedTime || 0) + elapsed,
          status: 'Pending',
          startedAt: null
        });
        if (elapsed > 0) {
          await addWorkLog({
            staff_id: loggedStaffId,
            staff_name: loggedStaffName,
            job_id: prevJob.id,
            job_title: prevJob.title || 'Job',
            date: todayStr,
            start_time: activeJobTracker.startTime,
            end_time: now,
            duration: elapsed,
            hours: elapsed / 3600
          });
        }
      } else if (
        activeJobTracker.jobId === RESEARCH_ACTIVITY_ID ||
        activeJobTracker.jobId.startsWith('activity-') ||
        activeJobTracker.jobId.startsWith('fd-')
      ) {
        const prevTitle = resolveActivityTitle(activeJobTracker.jobId, fieldDuties);
        const endedResearch = isResearchActivity(activeJobTracker.jobId, fieldDuties);
        if (elapsed > 0 || (endedResearch && trimmedResearchNote)) {
          await addWorkLog({
            staff_id: loggedStaffId,
            staff_name: loggedStaffName,
            job_id: activeJobTracker.jobId,
            job_title: prevTitle,
            date: todayStr,
            start_time: activeJobTracker.startTime,
            end_time: now,
            duration: elapsed,
            hours: elapsed / 3600,
            ...(trimmedResearchNote ? { description: trimmedResearchNote } : {}),
          });
        }
        if (endedResearch && trimmedResearchNote) {
          await syncTaskToDailyProgress(
            loggedStaffName,
            currentUser?.role || 'Staff Member',
            todayStr,
            formatResearchDailyTask(trimmedResearchNote, prevTitle),
            elapsed
          );
        }
      }
    }

    // Switch to new job / activity
    setActiveJobTracker({ jobId: selectedJobId, startTime: now });
    const nextJob = jobs.find(j => j.id === selectedJobId);
    if (nextJob && selectedJobId !== RESEARCH_ACTIVITY_ID) {
      await updateJob(selectedJobId, { status: 'Progress', startedAt: new Date(now).toISOString() });
    }

    // Update active punch jobId for restoration on refresh (supporting overnight shifts)
    const loggedStaffIdForSwitch = currentUser?.id || staff[0]?.id || '1';
    const todayStrForSwitch = istDateStr(now);
    const myAttsForSwitch = attendance.filter(a => (a.staffId || a.staff_id) === loggedStaffIdForSwitch);
    const existingAtt =
      myAttsForSwitch.find(a => a.date === todayStrForSwitch && Array.isArray(a.punches) && a.punches.some((p: any) => !p.out)) ||
      [...myAttsForSwitch]
        .filter(a => Array.isArray(a.punches) && a.punches.some((p: any) => !p.out))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] ||
      myAttsForSwitch.find(a => a.date === todayStrForSwitch);
    if (existingAtt && existingAtt.punches) {
      const updatedPunches = existingAtt.punches.map((p: any) => {
        if (!p.out) return { ...p, jobId: selectedJobId, jobStartedAt: now };
        return p;
      });
      await updateAttendance(existingAtt.id, { punches: updatedPunches });
    }

    setShowJobModal(false);
    setIsPunchInModalOpen(false);
    setSelectedJobId('');
    setSwitchResearchNote('');
    setPunchError(null);
  };

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h > 0 ? h + ':' : ''}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <header className="h-20 glass-header flex items-center justify-between px-4 sm:px-6 py-4 sticky top-0 z-40">
      <div className="flex items-center gap-4">
        <button 
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && !window.matchMedia('(min-width: 768px)').matches) {
              setIsMobileOpen?.(!isMobileOpen);
            } else {
              setIsCollapsed?.(!isCollapsed);
            }
          }}
          aria-label="Toggle navigation menu"
          className="text-gray-600 hover:text-gray-900 transition-colors p-1.5 rounded-lg hover:bg-white/50 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      <div className="flex items-center gap-4">
        
        {/* Active Job Tracker for Employees */}
        {isEmployee && activeJobTracker && (() => {
          const activeJob = jobs.find(j => j.id === activeJobTracker.jobId);
          let title = activeJob?.title;
          if (!title) {
            title = resolveActivityTitle(activeJobTracker.jobId, fieldDuties);
          }
          return (
            <div className="flex items-center gap-2 bg-primary/10 border border-primary/40 px-3 py-1.5 rounded-full shadow-sm max-w-sm">
              <Clock className="w-3.5 h-3.5 text-primary animate-pulse shrink-0" />
              <span className="text-xs font-semibold text-gray-700 truncate max-w-[130px]" title={title || 'Job'}>
                {title || 'Active Duty'}
              </span>
              <span className="text-xs font-bold font-mono text-primary shrink-0">{formatTime(elapsedJobTime)}</span>
              
              <button 
                onClick={() => {
                  setSelectedJobId('');
                  setSwitchResearchNote('');
                  setPunchError(null);
                  setShowJobModal(true);
                }}
                className="flex items-center gap-1 text-[11px] font-bold text-primary bg-white/90 hover:bg-white border border-primary/30 px-2 py-0.5 rounded-full transition-all shrink-0 shadow-2xs hover:scale-105"
                title="Switch / Change Active Activity"
              >
                <ArrowRightLeft className="w-3 h-3 text-primary" />
                <span>Switch</span>
              </button>
            </div>
          );
        })()}

        {/* Manager Shift Active Badge (no job selection required) */}
        {isManager && isPunchedIn && (
          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-300/80 px-3.5 py-1.5 rounded-full shadow-2xs">
            <Clock className="w-3.5 h-3.5 text-emerald-600 animate-pulse shrink-0" />
            <span className="text-xs font-bold text-emerald-800">Shift Active</span>
            <span className="text-xs font-mono font-bold text-emerald-700 shrink-0">
              {formatTime(managerShiftElapsed)}
            </span>
          </div>
        )}

        {/* Punch In / Out Button */}
        {canPunch && (
          <button 
            id="punch-toggle-btn"
            onClick={handlePunchToggle}
            disabled={isPunchingOut}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full font-bold text-sm transition-all shadow-sm cursor-pointer disabled:opacity-60 ${
              isPunchedInOrActive 
                ? 'bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-200' 
                : 'bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-200'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${isPunchedInOrActive ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'}`}></div>
            {isPunchedInOrActive ? 'Punch Out' : 'Punch In'}
          </button>
        )}
        <div className="relative" ref={notificationRef}>
          <button 
            onClick={() => {
              setShowNotifications(prev => !prev);
              setShowProfileMenu(false);
            }}
            className="text-gray-600 hover:text-gray-900 transition-colors relative p-1 cursor-pointer"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-0 right-0 w-2 h-2 bg-red-500 rounded-full shadow-sm shadow-red-500/50"></span>
            )}
          </button>
          
          {/* Notifications Dropdown */}
          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-gray-100 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200 origin-top-right">
              <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/50 flex justify-between items-center">
                <p className="text-sm font-bold text-gray-800 flex items-center gap-2">
                  <Bell className="w-4 h-4 text-primary" />
                  Notifications
                </p>
                {unreadCount > 0 ? (
                  <span className="text-[10px] font-extrabold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                    {unreadCount} New
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                    All Read
                  </span>
                )}
              </div>
              <div className="py-1 max-h-80 overflow-y-auto divide-y divide-gray-50">
                {computedNotifications.length > 0 ? (
                  computedNotifications.map((n) => (
                    <div 
                      key={n.id} 
                      onClick={() => {
                        if (n.type === 'job' && setCurrentPage) setCurrentPage('jobs');
                        if (n.type === 'late' && setCurrentPage) setCurrentPage('attendance');
                        if (n.type === 'leave' && setCurrentPage) setCurrentPage('leaves');
                        if (n.type === 'progress' && setCurrentPage) setCurrentPage('daily-progress');
                        setShowNotifications(false);
                      }}
                      className={`px-4 py-3 hover:bg-gray-50/80 transition-colors cursor-pointer flex flex-col gap-0.5 ${n.unread ? 'bg-primary/[0.02]' : ''}`}
                    >
                      <div className="flex items-center justify-between">
                        <p className={`text-xs font-bold ${n.type === 'late' ? 'text-amber-700' : 'text-gray-800'}`}>
                          {n.title}
                        </p>
                        {n.unread && <span className="w-2 h-2 rounded-full bg-primary shrink-0"></span>}
                      </div>
                      <p className="text-[11px] text-gray-600 line-clamp-2">{n.message}</p>
                      <p className="text-[9px] font-semibold text-gray-400 mt-1">{n.time}</p>
                    </div>
                  ))
                ) : (
                  <div className="px-4 py-8 text-center text-gray-400 text-xs">
                    <p className="font-medium">No notifications right now.</p>
                  </div>
                )}
              </div>
              {computedNotifications.length > 0 && (
                <div className="border-t border-gray-100 p-2 bg-gray-50/30">
                  <button 
                    onClick={markAllNotificationsRead}
                    className="w-full text-center text-xs font-bold text-primary hover:text-primary/80 transition-colors py-1 cursor-pointer"
                  >
                    Mark all as read
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button 
            onClick={() => {
              setShowProfileMenu(prev => !prev);
              setShowNotifications(false);
            }}
            className="w-8 h-8 rounded-full overflow-hidden border-2 border-white/60 shadow-sm hover:border-primary/60 transition-colors cursor-pointer"
          >
            <img src={headerAvatarUrl} alt="User profile" className="w-full h-full object-cover" />
          </button>
          
          {/* Profile Dropdown */}
          {showProfileMenu && (
            <div className="absolute right-0 mt-2 w-52 bg-white/90 backdrop-blur-xl rounded-xl shadow-lg border border-gray-100 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200 origin-top-right">
              <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/50">
                <p className="text-sm font-bold text-gray-800">{displayUserName}</p>
                <p className="text-xs text-gray-500 truncate mb-2">{displayUserEmail}</p>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-primary/10 text-primary border border-primary/20">
                    {currentUserRole || 'Admin'}
                  </span>
                </div>
              </div>
              <div className="py-1">
                <button 
                  onClick={() => {
                    setCurrentPage?.('profile');
                    setShowProfileMenu(false);
                  }}
                  className="w-full text-left px-4 py-2 text-sm text-gray-600 hover:bg-primary/10 hover:text-primary transition-colors flex items-center gap-2"
                >
                  <User className="w-4 h-4" /> My Profile
                </button>
                <button 
                  onClick={() => {
                    localStorage.removeItem('authToken');
                    localStorage.removeItem('userId');
                    localStorage.removeItem('userName');
                    localStorage.removeItem('userEmail');
                    localStorage.removeItem('userRole');
                    localStorage.removeItem('isAuthenticated');
                    window.location.href = '/';
                  }}
                  className="w-full text-left px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 transition-colors flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" /> Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Job Selection / Switch Modal */}
      {isEmployee && (showJobModal || isPunchInModalOpen) && createPortal(
        <div data-custom-esc="true" className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-gray-50/50">
              <h3 className="font-bold text-base text-gray-800 flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-primary" />
                {activeJobTracker 
                  ? 'Switch Active Job / Field Duty' 
                  : isPunchedIn 
                    ? 'Select Job or Activity to Continue' 
                    : 'Select Job or Activity for Punch In'}
              </h3>
              <button 
                id="close-punch-modal-btn"
                onClick={handleCloseJobModal} 
                className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100 cursor-pointer"
                title={isPunchedIn && !activeJobTracker ? "Cancel & Punch Out" : "Close"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {isPunchedInOrActive && (() => {
                const activeDutyTitle = activeJobTracker
                  ? (jobs.find(j => j.id === activeJobTracker.jobId)?.title ||
                     resolveActivityTitle(activeJobTracker.jobId, fieldDuties))
                  : null;
                return activeJobTracker ? (
                  <div className="p-3 bg-primary/5 border border-primary/20 rounded-xl text-xs text-gray-700 flex items-start gap-2 animate-in fade-in">
                    <ArrowRightLeft className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      Currently tracking <strong>{activeDutyTitle}</strong>. Choose another job/duty to switch, or click <strong>Cancel</strong> to stay on your current task.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50/90 border border-amber-200/90 rounded-xl text-xs text-amber-800 flex items-start gap-2 animate-in fade-in">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      You are currently <strong>Punched In</strong>. Please select an assigned job or field duty to continue your shift. If you close this modal <strong>(X)</strong>, you will be <strong>punched out automatically</strong>.
                    </p>
                  </div>
                );
              })()}

              <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider">
                {activeJobTracker ? 'Select New Job or Duty:' : 'Select Assigned Job or Field Duty'}
              </label>
              <select 
                id="punch-job-select"
                value={selectedJobId} 
                onChange={(e) => setSelectedJobId(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 text-gray-800 bg-white cursor-pointer"
              >
                <option value="" disabled>Select Job or Duty...</option>
                <optgroup label="📋 Assigned In-Office Jobs">
                  {jobs
                    .filter(j => j.type !== 'Printing' && j.type?.toLowerCase() !== 'printing' && j.status !== 'Done' && j.status !== 'Completed' && j.status !== 'Under Review' && j.status !== 'Awaiting Design' && j.id !== activeJobTracker?.jobId)
                    .filter(j => {
                      if (currentUserRole === 'Admin' || currentUserRole === 'Manager') return true;
                      const staffId = currentUser?.id || staff.find(s => s.email?.toLowerCase() === (currentUser?.email || '').toLowerCase())?.id;
                      const staffName = currentUser?.name || staff.find(s => s.id === staffId)?.name || '';
                      return (
                        (staffId && (j.teamId === staffId || j.assignedStaffId === staffId || j.assigned_staff_id === staffId)) ||
                        (staffName && j.createdBy && j.createdBy.toLowerCase() === staffName.toLowerCase()) ||
                        (currentUser?.email && j.assignedStaffEmail && j.assignedStaffEmail.toLowerCase() === currentUser.email.toLowerCase())
                      );
                    })
                    .map(job => (
                      <option key={job.id} value={job.id}>{job.title} ({job.status})</option>
                    ))
                  }
                </optgroup>
                {activeJobTracker?.jobId !== RESEARCH_ACTIVITY_ID && (
                  <optgroup label="🔬 In-Office Research & Learning">
                    <option value={RESEARCH_ACTIVITY_ID}>{RESEARCH_ACTIVITY_TITLE}</option>
                  </optgroup>
                )}
                <optgroup label="🚚 Out-of-Office / Courier Duty">
                  {(fieldDuties || []).map(duty => (
                    <option key={duty.id} value={duty.id}>{duty.name}</option>
                  ))}
                </optgroup>
              </select>

              {isTrackingResearch && (
                <div className="space-y-1.5 bg-indigo-50/70 p-3 rounded-xl border border-indigo-200">
                  <label className="block text-xs font-bold text-indigo-900 uppercase tracking-wider">
                    What research did you make? <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={switchResearchNote}
                    onChange={(e) => {
                      setSwitchResearchNote(e.target.value);
                      if (punchError && e.target.value.trim()) setPunchError(null);
                    }}
                    placeholder="Briefly describe the research you completed before switching tasks..."
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-none"
                  />
                </div>
              )}

              {selectedJobId && isResearchActivity(selectedJobId, fieldDuties) && (
                <div className="p-2.5 bg-indigo-50/80 border border-indigo-200/80 rounded-xl text-[11px] text-indigo-900 leading-relaxed">
                  🔬 While tracking <strong>Research</strong>, you&apos;ll be prompted to record what research you made when switching tasks or punching out.
                </div>
              )}

              {!isPunchedIn && !activeJobTracker && geoRestrictionsEnabled && (
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider">
                    Location PIN Code (6 digits)
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={punchPincode}
                      onChange={(e) => setPunchPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="e.g. 380009"
                      className="w-full pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl text-sm font-mono font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-primary/50 text-gray-800 bg-white"
                    />
                  </div>
                </div>
              )}

              {punchError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold flex items-start gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{punchError}</span>
                </div>
              )}
              
              <div className="p-3 bg-amber-50/80 border border-amber-200/70 rounded-xl text-xs text-amber-800 flex items-start gap-2">
                <span className="shrink-0 text-base">💡</span>
                <p className="leading-relaxed">
                  Selecting <strong>Courier Drop/Pickup</strong> or <strong>Outdoor Duty</strong> keeps your working hours calculating continuously even while you are away from your computer, and logs the duty in your work logs.
                </p>
              </div>
            </div>
            <div className="flex gap-2 p-4 bg-gray-50 border-t border-gray-100 justify-end">
              <button 
                id="cancel-punch-modal-btn"
                type="button"
                onClick={handleCloseJobModal}
                className={`px-4 py-2 text-sm font-semibold rounded-xl transition-colors cursor-pointer ${
                  isPunchedIn && !activeJobTracker 
                    ? 'text-rose-600 hover:bg-rose-50 border border-rose-200' 
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {isPunchedIn && !activeJobTracker ? 'Cancel & Punch Out' : 'Cancel'}
              </button>
              <button 
                id="confirm-punch-modal-btn"
                type="button"
                onClick={activeJobTracker ? handleSwitchJob : confirmPunchIn}
                disabled={!selectedJobId || (Boolean(activeJobTracker) && isTrackingResearch && !switchResearchNote.trim())}
                className="px-5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowRightLeft className="w-4 h-4" />
                {activeJobTracker ? 'Switch Duty' : isPunchedIn ? 'Confirm & Start Job' : 'Confirm Punch In'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Research Summary Modal on Punch Out */}
      {showResearchPunchOutModal && activeJobTracker && (
        <ResearchNotesModal
          activityTitle={resolveActivityTitle(activeJobTracker.jobId, fieldDuties)}
          elapsedSeconds={elapsedJobTime}
          confirmLabel="Save Research & Punch Out"
          onConfirm={async (note) => {
            setShowResearchPunchOutModal(false);
            await handlePunchOut(note);
          }}
          onCancel={() => setShowResearchPunchOutModal(false)}
        />
      )}

      {/* Manager Geo PIN Verification Modal for Punch In */}
      {showManagerPinModal && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-gray-100 animate-in zoom-in-95 duration-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-800 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" /> Verify Location PIN to Punch In
              </h3>
              <button
                type="button"
                onClick={() => { setShowManagerPinModal(false); setPunchError(null); }}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1.5">6-Digit Location PIN Code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={punchPincode}
                onChange={(e) => setPunchPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 380009"
                className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-mono font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
            {punchError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{punchError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => { setShowManagerPinModal(false); setPunchError(null); }}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeManagerPunchIn(punchPincode.trim())}
                disabled={!punchPincode.trim()}
                className="px-4 py-2 text-xs font-bold bg-primary hover:bg-primary/90 text-white rounded-xl disabled:opacity-50 cursor-pointer"
              >
                Confirm Punch In
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Late Punch-In Penalty/Warning Modal */}
      {lateWarningAlert && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-amber-200 relative overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mb-4 shadow-inner">
              <AlertTriangle className="w-6 h-6" />
            </div>
            
            <h3 className="text-xl font-bold text-gray-800 mb-1">⚠️ Late Punch-In Notice</h3>
            <p className="text-xs text-amber-700 font-semibold mb-4 bg-amber-50 p-2.5 rounded-xl border border-amber-200/60">
              Office Hours Start: <strong>{staff.find((s: any) => s.id === (currentUser?.id || '') || (s.email && s.email.toLowerCase() === currentUser?.email?.toLowerCase()))?.officeStartTime || (currentUser as any)?.officeStartTime || officeStartTime}</strong> | Buffer Allowed: <strong>{lateBufferMinutes} mins</strong>
            </p>

            <div className="space-y-3 text-xs text-gray-600 bg-gray-50 p-3.5 rounded-xl border border-gray-100 mb-5">
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-500">Late Duration:</span>
                <span className="font-bold text-amber-700">{lateWarningAlert.lateMins} minutes late</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-500">Penalty Action:</span>
                <span className="font-bold uppercase tracking-wider text-rose-600">
                  {lateWarningAlert.action === 'deduction' ? `Deduction (₹${lateWarningAlert.penalty})` : lateWarningAlert.action === 'half_day' ? 'Half Day Marked' : 'Warning Alert'}
                </span>
              </div>
              <div className="border-t border-gray-200 pt-2 text-[11px] text-gray-500 italic">
                "{lateWarningAlert.note}"
              </div>
            </div>

            <button
              onClick={() => setLateWarningAlert(null)}
              className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-md transition-all cursor-pointer"
            >
              Acknowledge & Continue
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* In-App Floating Notification Toast Popups */}
      {activeToasts.length > 0 && createPortal(
        <div className="fixed top-16 right-5 z-[99999] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none p-2 sm:p-0">
          {activeToasts.map((toast) => {
            const isJob = toast.type === 'job';
            const isLate = toast.type === 'late';
            const isLeave = toast.type === 'leave';

            const typeLabel = isLate 
              ? '⚠️ ATTENDANCE' 
              : isJob 
              ? (toast.title.includes('Review') ? '🔍 REVIEW' : '💼 JOB TASK') 
              : isLeave 
              ? '📋 LEAVE' 
              : '📊 REPORT';

            const accentColor = isLate 
              ? 'border-rose-300 bg-rose-50 text-rose-700' 
              : isJob 
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700' 
              : isLeave 
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700' 
              : 'border-violet-300 bg-violet-50 text-violet-700';

            return (
              <div
                key={toast.id}
                onClick={() => handleToastClick(toast)}
                className="pointer-events-auto bg-white/95 backdrop-blur-xl border border-gray-200/90 rounded-2xl shadow-2xl p-3.5 hover:shadow-primary/10 transition-all duration-300 transform animate-in slide-in-from-top-3 fade-in cursor-pointer group hover:scale-[1.01]"
                style={{ boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)' }}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${accentColor}`}>
                      {typeLabel}
                    </span>
                    <span className="text-[10px] text-gray-400 font-semibold">{toast.time}</span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(toast.id);
                    }}
                    className="text-gray-400 hover:text-gray-700 hover:bg-gray-100 p-1 rounded-full transition-colors cursor-pointer"
                    title="Dismiss notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${
                    isLate ? 'bg-rose-100 text-rose-600' :
                    isJob ? 'bg-indigo-100 text-indigo-600' :
                    isLeave ? 'bg-emerald-100 text-emerald-600' :
                    'bg-violet-100 text-violet-600'
                  }`}>
                    {isLate ? <AlertTriangle className="w-4 h-4" /> :
                     isJob ? <Briefcase className="w-4 h-4" /> :
                     isLeave ? <Calendar className="w-4 h-4" /> :
                     <Sparkles className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-gray-900 group-hover:text-primary transition-colors line-clamp-1">
                      {toast.title}
                    </p>
                    <p className="text-[11px] text-gray-600 line-clamp-2 mt-0.5 leading-snug">
                      {toast.message}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-gray-100/80 flex items-center justify-between text-[11px]">
                  <span className="text-gray-400 font-medium text-[10px]">Click to view details</span>
                  <span className="font-bold text-primary flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    Open <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </header>
  );
}
