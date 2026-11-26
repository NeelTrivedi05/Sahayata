// Mirrors Backend/app/api/schemas.py. Keep in sync when the API changes.

export type Role = 'citizen' | 'engineer' | 'officer' | 'admin';

export type Status =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'verified'
  | 'reopened'
  | 'rejected';

export type Category =
  | 'pothole'
  | 'road_damage'
  | 'streetlight'
  | 'garbage'
  | 'water_leak'
  | 'drainage'
  | 'electrical_hazard'
  | 'other';

export type Action =
  | 'assign'
  | 'start'
  | 'resolve'
  | 'confirm'
  | 'dispute'
  | 'approve_fix'
  | 'reject_fix'
  | 'auto_verify'
  | 'reject'
  | 'restore';

export type RejectReason = 'spam' | 'duplicate' | 'out_of_jurisdiction' | 'not_actionable';

export interface User {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
  karma: number;
  wardCode: string | null;
  hasPassword: boolean;
}

export interface PriorityBreakdown {
  severity: number;
  crowd: number;
  proximity: number;
  age: number;
  reopens: number;
  escalation: number;
  total: number;
  overdue_hours: number;
}

export interface IssueSummary {
  number: number;
  publicId: string;
  category: Category;
  categoryLabel: string;
  department: string;
  status: Status;
  title: string;
  address: string | null;
  lat: number;
  lon: number;
  ward: { code: string; name: string } | null;
  reportCount: number;
  reopenCount: number;
  priority: number;
  priorityBreakdown: Partial<PriorityBreakdown>;
  escalated: boolean;
  underReview: boolean;
  overdue: boolean;
  slaDueAt: string;
  coverPhotoUrl: string | null;
  nearestSite: { name: string; kind: string; distanceM: number } | null;
  assignee: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  verifiedAt: string | null;
}

export interface ReportItem {
  id: string;
  photoUrl: string;
  description: string | null;
  createdAt: string;
  isMine: boolean;
  reporterName: string | null;
  held: boolean | null;
  spamScore: number | null;
  spamFlags: string[] | null;
}

export interface EvidenceItem {
  photoUrl: string;
  note: string | null;
  flags: string[];
  visionVerdict: 'fixed' | 'not_fixed' | 'unclear' | null;
  visionDetail: string | null;
  deviceDistanceM: number | null;
  createdAt: string;
}

export interface IssueEvent {
  action: string;
  fromStatus: Status | null;
  toStatus: Status | null;
  actor: string;
  note: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface IssueDetail extends IssueSummary {
  reports: ReportItem[];
  evidence: EvidenceItem[];
  events: IssueEvent[];
  allowedActions: Action[];
  isReporter: boolean;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface Meta {
  categories: { value: Category; label: string; department: string; slaHours: number }[];
  wards: { code: string; name: string; lat: number; lon: number }[];
  googleClientId: string | null;
  visionEnabled: boolean;
  duplicateRadiusM: number;
  autoVerifyHours: number;
}

export interface Stats {
  byStatus: Record<Exclude<Status, 'rejected'>, number>;
  active: number;
  overdue: number;
  medianResolutionHours30d: number | null;
  verified30d: number;
  firstTimeFixRate30d: number | null;
  byCategory: Record<Category, number>;
  wards: { code: string; name: string; active: number; overdue: number; avgPriority: number | null }[];
  engineers?: { id: string; name: string; active: number; resolved30d: number }[];
}

export interface ReviewItem {
  reportId: string;
  issue: IssueSummary;
  reporterName: string;
  reporterTrust: number;
  spamScore: number;
  flags: string[];
  createdAt: string;
}

export interface SubmitResult {
  outcome: 'created' | 'merged' | 'already_reported';
  held: boolean;
  issue: IssueDetail;
  user: User;
}

export interface DuplicateCandidate {
  number: number;
  distance_m: number;
  similarity: number | null;
}
