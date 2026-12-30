export const RESEARCH_ACTIVITY_ID = 'in-office-research';
export const RESEARCH_ACTIVITY_TITLE = '🔍 Research';

export function isResearchActivity(jobId?: string | null, fieldDuties?: any[]): boolean {
  if (!jobId) return false;
  if (jobId === RESEARCH_ACTIVITY_ID) return true;
  const duty = (fieldDuties || []).find((d: any) => d.id === jobId);
  return Boolean(duty && String(duty.name || '').toLowerCase().includes('research'));
}

export function resolveActivityTitle(
  jobId?: string | null,
  fieldDuties?: any[],
  fallbackRole?: string
): string {
  if (!jobId) {
    return fallbackRole === 'Manager' ? 'Management & Supervision' : 'General Work';
  }
  if (jobId === RESEARCH_ACTIVITY_ID) return RESEARCH_ACTIVITY_TITLE;
  const duty = (fieldDuties || []).find((d: any) => d.id === jobId);
  if (duty?.name) return duty.name;
  if (jobId === 'activity-courier-drop') return '📦 Courier Drop-off';
  if (jobId === 'activity-courier-collect') return '📦 Courier Collection / Pickup';
  if (jobId === 'activity-outdoor-visit') return '🚗 Client Visit / Outdoor Duty';
  if (jobId === 'manager-shift') return 'Management & Supervision';
  if (jobId.startsWith('activity-') || jobId.startsWith('fd-')) return 'Field Duty';
  return 'General Task';
}

export function formatResearchDailyTask(
  note: string,
  activityTitle: string = RESEARCH_ACTIVITY_TITLE
): string {
  const cleanNote = String(note || '').trim();
  if (!cleanNote) return activityTitle;
  return `${activityTitle}: ${cleanNote}`;
}

export function isResearchTaskEntry(taskText: string): boolean {
  const lower = String(taskText || '').trim().toLowerCase();
  return lower.startsWith('🔍 research') || lower.startsWith('research:');
}

const OUTDOOR_KEYWORDS = [
  'courier',
  'pickup',
  'pick-up',
  'drop-off',
  'dropoff',
  'outdoor',
  'visit',
  'delivery',
  'field duty',
  'out-of-office',
  'site',
  'bank',
];
const DESK_KEYWORDS = ['research', 'lead', 'analysis', 'design', 'admin', 'office'];

export function isOutdoorFieldDuty(jobId?: string | null, fieldDuties?: any[]): boolean {
  if (!jobId) return false;
  if (
    jobId === 'activity-courier-drop' ||
    jobId === 'activity-courier-collect' ||
    jobId === 'activity-outdoor-visit'
  ) {
    return true;
  }
  const duty = (fieldDuties || []).find((d: any) => d.id === jobId);
  if (!duty) return false;
  const name = String(duty.name || '').trim().toLowerCase();
  if (!name || DESK_KEYWORDS.some((kw) => name.includes(kw))) return false;
  return OUTDOOR_KEYWORDS.some((kw) => name.includes(kw));
}
