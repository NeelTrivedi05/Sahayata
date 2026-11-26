import type {
  Action,
  IssueDetail,
  IssueSummary,
  Meta,
  Page,
  RejectReason,
  ReviewItem,
  Stats,
  SubmitResult,
  User,
} from './types';

/** Error returned by the API: `{ error: { code, message, ...extra } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...init });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach Sahayata. Check your connection.');
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as { error?: Record<string, unknown> } | null)?.error ?? {};
    const { code, message, ...extra } = err;
    throw new ApiError(
      res.status,
      typeof code === 'string' ? code : 'error',
      typeof message === 'string' ? message : 'Something went wrong. Try again.',
      extra,
    );
  }
  return body as T;
}

const json = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

const form = (data: Record<string, string | Blob | undefined | null>): RequestInit => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(data)) if (v !== undefined && v !== null) fd.append(k, v);
  return { method: 'POST', body: fd };
};

export interface IssueQuery {
  status?: string[];
  category?: string[];
  ward?: string;
  bbox?: [number, number, number, number];
  near?: [number, number];
  radius?: number;
  scope?: 'all' | 'mine' | 'assigned' | 'review';
  sort?: 'priority' | 'recent' | 'nearest';
  limit?: number;
  offset?: number;
}

function qs(q: IssueQuery): string {
  const p = new URLSearchParams();
  q.status?.forEach((s) => p.append('status', s));
  q.category?.forEach((c) => p.append('category', c));
  if (q.ward) p.set('ward', q.ward);
  if (q.bbox) p.set('bbox', q.bbox.map((n) => n.toFixed(5)).join(','));
  if (q.near) p.set('near', q.near.join(','));
  if (q.radius) p.set('radius', String(q.radius));
  if (q.scope) p.set('scope', q.scope);
  if (q.sort) p.set('sort', q.sort);
  if (q.limit) p.set('limit', String(q.limit));
  if (q.offset) p.set('offset', String(q.offset));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export interface ReportPayload {
  photo: Blob;
  category: string;
  lat: number;
  lon: number;
  title?: string;
  description?: string;
  address?: string;
  attachTo?: number;
  forceNew?: boolean;
}

export const api = {
  me: () => request<{ user: User | null }>('/api/auth/me'),
  register: (d: { fullName: string; email: string; password: string }) =>
    request<User>('/api/auth/register', json('POST', d)),
  login: (d: { email: string; password: string }) =>
    request<User>('/api/auth/login', json('POST', d)),
  google: (credential: string) => request<User>('/api/auth/google', json('POST', { credential })),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  meta: () => request<Meta>('/api/meta'),
  stats: (ward?: string) => request<Stats>(`/api/stats${ward ? `?ward=${encodeURIComponent(ward)}` : ''}`),
  issues: (q: IssueQuery = {}) => request<Page<IssueSummary>>(`/api/issues${qs(q)}`),
  issue: (n: number) => request<IssueDetail>(`/api/issues/${n}`),
  similar: (n: number) => request<IssueSummary[]>(`/api/issues/${n}/similar`),

  suggest: (photo: Blob) =>
    request<{ available: boolean; category: string | null; title: string | null }>(
      '/api/reports/suggest',
      form({ photo }),
    ),
  submitReport: (p: ReportPayload) =>
    request<SubmitResult>(
      '/api/reports',
      form({
        photo: p.photo,
        category: p.category,
        lat: String(p.lat),
        lon: String(p.lon),
        title: p.title,
        description: p.description,
        address: p.address,
        attachTo: p.attachTo !== undefined ? String(p.attachTo) : undefined,
        forceNew: p.forceNew ? 'true' : undefined,
      }),
    ),

  act: (n: number, action: Action, d: { note?: string; assigneeId?: string; reason?: RejectReason } = {}) =>
    request<IssueDetail>(`/api/issues/${n}/actions/${action}`, json('POST', d)),
  resolve: (n: number, d: { photo: Blob; deviceLat: number; deviceLon: number; note?: string }) =>
    request<IssueDetail>(
      `/api/issues/${n}/resolve`,
      form({ photo: d.photo, deviceLat: String(d.deviceLat), deviceLon: String(d.deviceLon), note: d.note }),
    ),
  escalate: (n: number, note?: string) =>
    request<IssueDetail>(`/api/issues/${n}/escalate`, json('POST', { note })),

  review: () => request<ReviewItem[]>('/api/review'),
  approveReview: (reportId: string) =>
    request<IssueSummary>(`/api/review/${reportId}/approve`, { method: 'POST' }),
  engineers: (ward?: string) =>
    request<User[]>(`/api/staff/engineers${ward ? `?ward=${encodeURIComponent(ward)}` : ''}`),
};
