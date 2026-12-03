import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import type { ReactNode } from 'react';

export type DateFormat = 'DD-MM-YYYY' | 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'MMM DD, YYYY';
export type TimeFormat = '12h' | '24h';
export type PenaltyAction = 'warning' | 'deduction' | 'half_day';

interface SettingsState {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  overtimeAlerts: boolean;
  overtimeHoursLimit: number;
  autoPunchOut: boolean;
  autoPunchOutHoursLimit: number;
  emailNotifications: boolean;
  slackIntegration: boolean;
  autoConvertLeads: boolean;
  inactivityTimeoutEnabled: boolean;
  inactivityTimeoutMinutes: number;
  officeStartTime: string;
  lateBufferMinutes: number;
  enableLatePenalty: boolean;
  latePenaltyAction: PenaltyAction;
  latePenaltyAmount: number;
}

interface SettingsContextType extends SettingsState {
  setDateFormat: (format: DateFormat) => void;
  setTimeFormat: (format: TimeFormat) => void;
  setOvertimeAlerts: (val: boolean) => void;
  setOvertimeHoursLimit: (val: number) => void;
  setAutoPunchOut: (val: boolean) => void;
  setAutoPunchOutHoursLimit: (val: number) => void;
  setEmailNotifications: (val: boolean) => void;
  setSlackIntegration: (val: boolean) => void;
  setAutoConvertLeads: (val: boolean) => void;
  setInactivityTimeoutEnabled: (val: boolean) => void;
  setInactivityTimeoutMinutes: (val: number) => void;
  setOfficeStartTime: (val: string) => void;
  setLateBufferMinutes: (val: number) => void;
  setEnableLatePenalty: (val: boolean) => void;
  setLatePenaltyAction: (val: PenaltyAction) => void;
  setLatePenaltyAmount: (val: number) => void;
  refreshSettings: () => Promise<void>;
}

const DEFAULT_SETTINGS: SettingsState = {
  dateFormat: 'DD-MM-YYYY',
  timeFormat: '12h',
  overtimeAlerts: true,
  overtimeHoursLimit: 40,
  autoPunchOut: false,
  autoPunchOutHoursLimit: 12,
  emailNotifications: true,
  slackIntegration: false,
  autoConvertLeads: true,
  inactivityTimeoutEnabled: true,
  inactivityTimeoutMinutes: 15,
  officeStartTime: '09:00',
  lateBufferMinutes: 15,
  enableLatePenalty: true,
  latePenaltyAction: 'warning',
  latePenaltyAmount: 50,
};

const readBool = (key: string, fallback: boolean): boolean => {
  const saved = localStorage.getItem(key);
  if (saved === null) return fallback;
  return saved === 'true';
};

const readNum = (key: string, fallback: number, min: number, max?: number): number => {
  const saved = localStorage.getItem(key);
  if (saved === null) return fallback;
  const n = Number(saved);
  if (isNaN(n)) return fallback;
  const floored = Math.max(min, n);
  return max !== undefined ? Math.min(max, floored) : floored;
};

const clampNum = (val: number, fallback: number, min: number, max?: number): number => {
  if (typeof val !== 'number' || isNaN(val)) return fallback;
  const clampedMin = Math.max(min, val);
  return max !== undefined ? Math.min(max, clampedMin) : clampedMin;
};

const loadInitialSettings = (): SettingsState => ({
  dateFormat: (localStorage.getItem('dateFormat') as DateFormat) || DEFAULT_SETTINGS.dateFormat,
  timeFormat: (localStorage.getItem('timeFormat') as TimeFormat) || DEFAULT_SETTINGS.timeFormat,
  overtimeAlerts: readBool('overtimeAlerts', DEFAULT_SETTINGS.overtimeAlerts),
  overtimeHoursLimit: readNum('overtimeHoursLimit', DEFAULT_SETTINGS.overtimeHoursLimit, 1, 168),
  autoPunchOut: readBool('autoPunchOut', DEFAULT_SETTINGS.autoPunchOut),
  autoPunchOutHoursLimit: readNum('autoPunchOutHoursLimit', DEFAULT_SETTINGS.autoPunchOutHoursLimit, 1, 24),
  emailNotifications: readBool('emailNotifications', DEFAULT_SETTINGS.emailNotifications),
  slackIntegration: readBool('slackIntegration', DEFAULT_SETTINGS.slackIntegration),
  autoConvertLeads: readBool('autoConvertLeads', DEFAULT_SETTINGS.autoConvertLeads),
  inactivityTimeoutEnabled: readBool('inactivityTimeoutEnabled', DEFAULT_SETTINGS.inactivityTimeoutEnabled),
  inactivityTimeoutMinutes: readNum('inactivityTimeoutMinutes', DEFAULT_SETTINGS.inactivityTimeoutMinutes, 1, 180),
  officeStartTime: localStorage.getItem('officeStartTime') || DEFAULT_SETTINGS.officeStartTime,
  lateBufferMinutes: readNum('lateBufferMinutes', DEFAULT_SETTINGS.lateBufferMinutes, 0, 120),
  enableLatePenalty: readBool('enableLatePenalty', DEFAULT_SETTINGS.enableLatePenalty),
  latePenaltyAction: (localStorage.getItem('latePenaltyAction') as PenaltyAction) || DEFAULT_SETTINGS.latePenaltyAction,
  latePenaltyAmount: readNum('latePenaltyAmount', DEFAULT_SETTINGS.latePenaltyAmount, 0),
});

const persistToLocalStorage = (s: SettingsState) => {
  try {
    (Object.keys(s) as (keyof SettingsState)[]).forEach((k) => {
      localStorage.setItem(String(k), String(s[k]));
    });
  } catch {}
};

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settingsState, setSettingsState] = useState<SettingsState>(loadInitialSettings);
  const pendingPatchRef = useRef<Partial<SettingsState>>({});
  const saveTimerRef = useRef<number | null>(null);
  const lastLocalSaveAtRef = useRef<number>(0);

  const applyServerSettings = useCallback((raw: any) => {
    if (!raw || typeof raw !== 'object') return;
    setSettingsState((prev) => {
      const next: SettingsState = {
        dateFormat: raw.dateFormat || prev.dateFormat,
        timeFormat: raw.timeFormat === '24h' ? '24h' : (raw.timeFormat === '12h' ? '12h' : prev.timeFormat),
        overtimeAlerts: raw.overtimeAlerts !== undefined ? Boolean(raw.overtimeAlerts) : prev.overtimeAlerts,
        overtimeHoursLimit: raw.overtimeHoursLimit !== undefined
          ? clampNum(Number(raw.overtimeHoursLimit), prev.overtimeHoursLimit, 1, 168)
          : prev.overtimeHoursLimit,
        autoPunchOut: raw.autoPunchOut !== undefined ? Boolean(raw.autoPunchOut) : prev.autoPunchOut,
        autoPunchOutHoursLimit: raw.autoPunchOutHoursLimit !== undefined
          ? clampNum(Number(raw.autoPunchOutHoursLimit), prev.autoPunchOutHoursLimit, 1, 24)
          : prev.autoPunchOutHoursLimit,
        emailNotifications: raw.emailNotifications !== undefined ? Boolean(raw.emailNotifications) : prev.emailNotifications,
        slackIntegration: raw.slackIntegration !== undefined ? Boolean(raw.slackIntegration) : prev.slackIntegration,
        autoConvertLeads: raw.autoConvertLeads !== undefined ? Boolean(raw.autoConvertLeads) : prev.autoConvertLeads,
        inactivityTimeoutEnabled: raw.inactivityTimeoutEnabled !== undefined ? Boolean(raw.inactivityTimeoutEnabled) : prev.inactivityTimeoutEnabled,
        inactivityTimeoutMinutes: raw.inactivityTimeoutMinutes !== undefined
          ? clampNum(Number(raw.inactivityTimeoutMinutes), prev.inactivityTimeoutMinutes, 1, 180)
          : prev.inactivityTimeoutMinutes,
        officeStartTime: raw.officeStartTime || prev.officeStartTime,
        lateBufferMinutes: raw.lateBufferMinutes !== undefined
          ? clampNum(Number(raw.lateBufferMinutes), prev.lateBufferMinutes, 0, 120)
          : prev.lateBufferMinutes,
        enableLatePenalty: raw.enableLatePenalty !== undefined ? Boolean(raw.enableLatePenalty) : prev.enableLatePenalty,
        latePenaltyAction: (raw.latePenaltyAction === 'deduction' || raw.latePenaltyAction === 'half_day' || raw.latePenaltyAction === 'warning')
          ? raw.latePenaltyAction
          : prev.latePenaltyAction,
        latePenaltyAmount: raw.latePenaltyAmount !== undefined
          ? clampNum(Number(raw.latePenaltyAmount), prev.latePenaltyAmount, 0)
          : prev.latePenaltyAmount,
      };
      persistToLocalStorage(next);
      return next;
    });
  }, []);

  const refreshSettings = useCallback(async () => {
    const token = localStorage.getItem('authToken');
    const isAuth = localStorage.getItem('isAuthenticated') === 'true';
    if (!token || !isAuth) return;
    if (Date.now() - lastLocalSaveAtRef.current < 800) return;
    try {
      const res = await fetch('/api/settings', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        applyServerSettings(data);
      }
    } catch {}
  }, [applyServerSettings]);

  useEffect(() => {
    refreshSettings();
    const onRefreshed = () => { refreshSettings(); };
    const onWsEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.type === 'data_sync' && (!detail.module || detail.module === 'settings')) {
        refreshSettings();
      }
    };
    window.addEventListener('app_data_refreshed', onRefreshed);
    window.addEventListener('app_ws_event', onWsEvent);
    return () => {
      window.removeEventListener('app_data_refreshed', onRefreshed);
      window.removeEventListener('app_ws_event', onWsEvent);
    };
  }, [refreshSettings]);

  const flushServerPatch = useCallback(async () => {
    const patch = { ...pendingPatchRef.current };
    pendingPatchRef.current = {};
    if (Object.keys(patch).length === 0) return;
    const token = localStorage.getItem('authToken');
    const isAuth = localStorage.getItem('isAuthenticated') === 'true';
    if (!token || !isAuth) return;
    lastLocalSaveAtRef.current = Date.now();
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        applyServerSettings(data);
      }
    } catch {}
  }, [applyServerSettings]);

  const updateSetting = useCallback(<K extends keyof SettingsState>(key: K, value: SettingsState[K]) => {
    setSettingsState((prev) => {
      const next = { ...prev, [key]: value };
      persistToLocalStorage(next);
      return next;
    });
    pendingPatchRef.current = { ...pendingPatchRef.current, [key]: value };
    lastLocalSaveAtRef.current = Date.now();
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushServerPatch();
    }, 250);
  }, [flushServerPatch]);

  return (
    <SettingsContext.Provider value={{
      ...settingsState,
      setDateFormat: (v) => updateSetting('dateFormat', v),
      setTimeFormat: (v) => updateSetting('timeFormat', v),
      setOvertimeAlerts: (v) => updateSetting('overtimeAlerts', Boolean(v)),
      setOvertimeHoursLimit: (v) => updateSetting('overtimeHoursLimit', Math.round(clampNum(v, settingsState.overtimeHoursLimit, 1, 168))),
      setAutoPunchOut: (v) => updateSetting('autoPunchOut', Boolean(v)),
      setAutoPunchOutHoursLimit: (v) => updateSetting('autoPunchOutHoursLimit', Math.round(clampNum(v, settingsState.autoPunchOutHoursLimit, 1, 24))),
      setEmailNotifications: (v) => updateSetting('emailNotifications', Boolean(v)),
      setSlackIntegration: (v) => updateSetting('slackIntegration', Boolean(v)),
      setAutoConvertLeads: (v) => updateSetting('autoConvertLeads', Boolean(v)),
      setInactivityTimeoutEnabled: (v) => updateSetting('inactivityTimeoutEnabled', Boolean(v)),
      setInactivityTimeoutMinutes: (v) => updateSetting('inactivityTimeoutMinutes', Math.round(clampNum(v, settingsState.inactivityTimeoutMinutes, 1, 180))),
      setOfficeStartTime: (v) => updateSetting('officeStartTime', v || '09:00'),
      setLateBufferMinutes: (v) => updateSetting('lateBufferMinutes', Math.round(clampNum(v, settingsState.lateBufferMinutes, 0, 120))),
      setEnableLatePenalty: (v) => updateSetting('enableLatePenalty', Boolean(v)),
      setLatePenaltyAction: (v) => updateSetting('latePenaltyAction', v),
      setLatePenaltyAmount: (v) => updateSetting('latePenaltyAmount', clampNum(v, settingsState.latePenaltyAmount, 0)),
      refreshSettings,
    }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}
