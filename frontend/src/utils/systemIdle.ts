export type BrowserIdlePermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export function isElectronRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const api = (window as any).electronAPI;
  return Boolean(api && typeof api.getSystemIdleTime === 'function');
}

export function isBrowserIdleDetectorSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).IdleDetector === 'function';
}

export async function getBrowserIdlePermissionState(): Promise<BrowserIdlePermissionState> {
  if (isElectronRuntime() || !isBrowserIdleDetectorSupported()) {
    return 'unsupported';
  }
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name: 'idle-detection' as PermissionName });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Some browsers throw on unknown PermissionName; fallback to prompt
  }
  return 'prompt';
}

export async function requestBrowserIdlePermission(): Promise<BrowserIdlePermissionState> {
  if (isElectronRuntime() || !isBrowserIdleDetectorSupported()) {
    return 'unsupported';
  }
  const current = await getBrowserIdlePermissionState();
  if (current === 'granted' || current === 'denied') {
    window.dispatchEvent(new CustomEvent('system_idle_permission_updated', { detail: current }));
    return current;
  }
  try {
    const IdleDetectorCtor = (window as any).IdleDetector;
    if (IdleDetectorCtor && typeof IdleDetectorCtor.requestPermission === 'function') {
      const res = await IdleDetectorCtor.requestPermission();
      const normalized: BrowserIdlePermissionState =
        res === 'granted' || res === 'denied' || res === 'prompt' ? res : 'prompt';
      window.dispatchEvent(new CustomEvent('system_idle_permission_updated', { detail: normalized }));
      return normalized;
    }
  } catch {
    // User dismissed or not called from a user gesture
  }
  return getBrowserIdlePermissionState();
}
