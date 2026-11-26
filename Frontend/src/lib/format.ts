import type { Status } from './types';

const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "3 h", "2 d 4 h": compact durations for SLA columns. */
export function duration(hours: number): string {
  const h = Math.max(0, Math.round(hours));
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  const r = h % 24;
  return r ? `${d} d ${r} h` : `${d} d`;
}

export function hoursUntil(iso: string, now = Date.now()): number {
  return (new Date(iso).getTime() - now) / 3_600_000;
}

export function distance(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

export const STATUS_LABEL: Record<Status, string> = {
  open: 'Reported',
  assigned: 'Assigned',
  in_progress: 'Being fixed',
  resolved: 'Fixed, awaiting check',
  verified: 'Fixed and confirmed',
  reopened: 'Reopened',
  rejected: 'Closed without action',
};

/** Tailwind text colour class per status (tokens from DESIGN.md). */
export const STATUS_TONE: Record<Status, string> = {
  open: 'text-st-open',
  assigned: 'text-st-work',
  in_progress: 'text-st-work',
  resolved: 'text-st-resolved',
  verified: 'text-st-verified',
  reopened: 'text-st-reopened',
  rejected: 'text-st-rejected',
};

export const STATUS_HEX: Record<Status, string> = {
  open: '#b45309',
  assigned: '#1d4ed8',
  in_progress: '#1d4ed8',
  resolved: '#a21caf',
  verified: '#15803d',
  reopened: '#c2410c',
  rejected: '#6b7280',
};

export const EVENT_LABEL: Record<string, string> = {
  reported: 'Reported',
  report_added: 'Another citizen reported it',
  report_approved: 'Report approved after review',
  assign: 'Assigned',
  start: 'Work started',
  resolve: 'Marked fixed',
  resolve_refused: 'Repair photo refused',
  confirm: 'Confirmed fixed',
  dispute: 'Disputed: not fixed',
  approve_fix: 'Repair approved by officer',
  reject_fix: 'Repair rejected by officer',
  auto_verify: 'Closed: no dispute in time',
  reject: 'Closed without action',
  restore: 'Reopened by officer',
  escalated: 'Escalated',
};

export const EVIDENCE_FLAG_LABEL: Record<string, string> = {
  outside_geofence: 'Photo taken away from the site',
  same_as_before: 'Matches the original photo',
  reused_elsewhere: 'Photo already used for another issue',
  exif_location_mismatch: 'Photo location differs from the site',
  vision_not_fixed: 'Image check: problem may still be visible',
  vision_unavailable: 'Image check was not available',
};

export const REJECT_LABEL: Record<string, string> = {
  spam: 'Spam or fake',
  duplicate: 'Duplicate of another issue',
  out_of_jurisdiction: 'Not this ward’s responsibility',
  not_actionable: 'Not actionable',
};
