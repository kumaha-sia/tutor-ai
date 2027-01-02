/* Kontrak API LERIVO yang dikonsumsi admin dashboard.
   Field opsional/alias dipertahankan toleran seperti versi vanilla:
   backend boleh menambah field tanpa memecah UI. */

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  /** MFA admin (toggle per admin): aktif, sesi ini wajib verifikasi,
   *  dan apakah sesi ini sudah terverifikasi. Absen di backend lama. */
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
  [key: string]: unknown;
}

export interface Me {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
  [key: string]: unknown;
}

/* ---------- MFA admin (/v1/admin/mfa) ----------
   Secret enroll dan recovery codes hanya tampil sekali dari server;
   tidak ada endpoint untuk membacanya lagi. */

export interface MfaStatus {
  enabled: boolean;
  pending: boolean;
  pendingExpiresAt: string | null;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
  lockedUntil: string | null;
  sessionVerified?: boolean;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
  [key: string]: unknown;
}

export interface MfaEnrollResponse {
  secret: string;
  otpauthUri: string;
  expiresAt: string;
}

export interface MfaConfirmResponse {
  enabled: boolean;
  recoveryCodes: string[];
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
}

export interface MfaVerifyResponse {
  ok: boolean;
  method: "totp" | "recovery" | string;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
}

export interface MfaDisableResponse {
  enabled: boolean;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
}

export interface MfaRecoveryCodesResponse {
  recoveryCodes: string[];
}

/* ---------- overview ---------- */

export interface OverviewDailyRaw {
  date?: string;
  day?: string;
  spendDate?: string;
  voiceMinutes?: number;
  voice_minutes?: number;
  voiceSeconds?: number;
  activeUsers?: number;
  active_users?: number;
  users?: number;
  estimatedCostMicroUsd?: number;
  estCostMicroUsd?: number;
  costMicroUsd?: number;
  estimatedApiCostMicroUsd?: number;
  [key: string]: unknown;
}

export interface AdminUser {
  id: string;
  name?: string;
  displayName?: string;
  email?: string;
  plan?: string;
  planSlug?: string;
  planId?: string;
  role?: string;
  voiceMinutesTotal?: number;
  voiceMinutes?: number;
  lastActiveAt?: string;
  joinedAt?: string;
  createdAt?: string;
  [key: string]: unknown;
}

/** Alert pasif overview (docs/bmad/78): dihitung server dari tabel
    nyata; terlihat saat dashboard dibuka, bukan paging. */
export interface AdminAlert {
  code: string;
  severity: "critical" | "warning";
  message: string;
  count: number;
  window: string;
  targetPage: string;
}

/** Respons GET /v1/admin/overview — KPI boleh di root/totals/kpis/summary. */
export interface Overview {
  totals?: Record<string, unknown>;
  kpis?: Record<string, unknown>;
  summary?: Record<string, unknown>;
  overview?: Record<string, unknown>;
  stats?: Record<string, unknown>;
  daily?: OverviewDailyRaw[];
  series?: OverviewDailyRaw[];
  days?: OverviewDailyRaw[];
  recentUsers?: AdminUser[];
  latestUsers?: AdminUser[];
  alerts?: AdminAlert[];
  [key: string]: unknown;
}

export interface DailyPoint {
  date: string;
  voiceMinutes: number;
  activeUsers: number;
  costMicro: number | undefined;
}

/* ---------- users ---------- */

export interface UsersResponse {
  items?: AdminUser[];
  users?: AdminUser[];
  results?: AdminUser[];
  total?: number;
  totalCount?: number;
  count?: number;
  [key: string]: unknown;
}

export interface GrantPlanResponse {
  until?: string;
  grantedSeconds?: number;
  [key: string]: unknown;
}

export interface RevokePlanResponse {
  revoked?: number;
  [key: string]: unknown;
}

/* ---------- providers ---------- */

export interface Provider {
  providerKey: string;
  priority: number;
  enabled: boolean;
  model?: string;
  voice?: string;
  costPerMinuteMicroUsd?: number;
  dailyBudgetMicroUsd?: number;
  onBudgetExceeded?: string;
  ready?: boolean;
  readyForLive?: boolean;
  adapterRegistered?: boolean;
  apiKeyConfigured?: boolean;
  apiKeyMasked?: string;
  spentTodayMicroUsd?: number;
  reservedTodayMicroUsd?: number;
  budgetWarning?: boolean;
  [key: string]: unknown;
}

export interface CapabilityGroup {
  capability: string;
  providers: Provider[];
  [key: string]: unknown;
}

export interface ProvidersResponse {
  capabilities?: CapabilityGroup[];
  [key: string]: unknown;
}

export interface FlatProvider extends Provider {
  capability: string;
}

export interface UpdateProviderBody {
  priority: number;
  enabled: boolean;
  model: string;
  voice: string;
  costPerMinuteMicroUsd: number;
  dailyBudgetMicroUsd: number;
  onBudgetExceeded: string;
}

export interface UpdateProviderResponse {
  killedActiveSessions?: number;
  [key: string]: unknown;
}

export interface SetApiKeyResponse {
  apiKeyMasked?: string;
  [key: string]: unknown;
}

/* ---------- audit & support (cursor pagination) ---------- */

export interface AuditItem {
  createdAt?: string;
  actorId?: string;
  action?: string;
  target?: string;
  detail?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AuditResponse {
  items?: AuditItem[];
  nextCursor?: string;
  [key: string]: unknown;
}

export interface SupportMessage {
  email?: string;
  userId?: string;
  status?: string;
  createdAt?: string;
  message?: string;
  [key: string]: unknown;
}

export interface SupportResponse {
  items?: SupportMessage[];
  nextCursor?: string;
  [key: string]: unknown;
}

/* ---------- curriculum (docs/bmad/43-44) ---------- */

export interface CurriculumCounts {
  modules: number;
  lessons: number;
  questions: number;
  vocabulary: number;
  pronunciation: number;
  assessmentQuestions: number;
}

export interface CurriculumIssue {
  path: string;
  message: string;
}

export interface CurriculumFileStatus {
  exists: boolean;
  name?: string;
  valid: boolean;
  issueCount: number;
  issues: CurriculumIssue[];
  counts?: CurriculumCounts;
  hash?: string;
}

export interface CurriculumDatabaseStatus {
  courseSlugs: string[];
  lessons: number;
  questions: number;
  vocabulary: number;
  pronunciation: number;
  assessmentTypeSlug: string;
  assessmentTypeReady: boolean;
  assessmentQuestions: number;
}

export interface CurriculumLastImport {
  sourceFile: string;
  contentHash: string;
  version: number;
  counts: CurriculumCounts;
  importedAt: string;
}

export interface CurriculumLevelStatus {
  level: string;
  file: CurriculumFileStatus;
  database: CurriculumDatabaseStatus;
  lastImport: CurriculumLastImport | null;
  inSync: boolean;
}

export interface CurriculumStatusResponse {
  dir: string;
  levels: CurriculumLevelStatus[];
}

export interface CurriculumValidateResponse {
  level: string;
  file: string;
  valid: boolean;
  issues: CurriculumIssue[];
  counts?: CurriculumCounts;
  hash?: string;
}

export interface CurriculumImportResult {
  level: string;
  courseSlug: string;
  sourceFile: string;
  contentHash: string;
  version: number;
  counts: CurriculumCounts;
  archivedLessons: number;
  removedModules: number;
  archivedVocabulary: number;
  archivedPronunciation: number;
  archivedAssessmentQuestions: number;
  archivedSeedCourse: boolean;
  archivedSeedLessons: number;
  assessmentTypeSlug: string;
}

/* ---------- analytics (docs/bmad/63, 66) ----------
   Kontrak GET /v1/admin/analytics?days=30 — agregat saja, tanpa
   drill-down per pengguna. Funnel/retensi dari tabel operasional
   nyata; events hanya dari consent analytics; push agregat delivery. */

export interface AnalyticsFunnel {
  registered: number;
  onboardingCompleted: number;
  lessonCompleted: number;
  voiceCompleted: number;
  premiumPaid: number;
  premiumActive: number;
}

export interface AnalyticsRetentionBucket {
  eligible: number;
  retained: number;
  /** 0..1 dari server; null/absen bila tidak bisa dihitung. */
  rate?: number | null;
  /** True bila kohort terlalu kecil: rate tidak boleh ditampilkan. */
  suppressed: boolean;
}

export interface AnalyticsEventCount {
  eventName: string;
  count: number;
  users: number;
}

export interface AnalyticsDaily {
  date: string;
  registered: number;
  activeUsers: number;
  lessonCompleted: number;
  voiceCompleted: number;
  premiumPaid: number;
}

export interface AnalyticsPush {
  devices: number;
  activeDevices: number;
  deliveriesByStatus: Record<string, number>;
  byKind: Record<string, number>;
}

/** Pendaftaran per atribusi UTM first-touch (doc 84). Source kosong
    = langsung/tanpa kampanye. */
export interface AnalyticsRegistrationSource {
  source: string;
  medium: string;
  campaign: string;
  registrations: number;
}

export interface AnalyticsResponse {
  generatedAt: string;
  days: number;
  funnel: AnalyticsFunnel;
  registrationsBySource?: AnalyticsRegistrationSource[];
  retention: {
    d1: AnalyticsRetentionBucket;
    d7: AnalyticsRetentionBucket;
    d30: AnalyticsRetentionBucket;
  };
  events: AnalyticsEventCount[];
  daily: AnalyticsDaily[];
  push: AnalyticsPush;
}
