export type RemoteEligibility =
  | 'worldwide'
  | 'india_onsite'
  | 'india_overlap'
  | 'us_only'
  | 'regional_only'
  | 'onsite';

export type VisaSignal = 'sponsorship' | 'citizenship_required' | 'unknown';

export interface RealJob {
  id: string;
  company: string;
  title: string;
  location: string;
  salary: string;
  remote: boolean;
  indiaOnSite?: boolean;
  indiaFriendly: boolean;
  ycBacked: boolean;
  contactEmail: string;
  link: string;
  sourceUrl: string;
  source: string;
  sourceType?: 'hn' | 'ats';
  postedAt: string;
  /** Immutable first-seen timestamp tracked across daily feed snapshots for freshness & ghost-job detection */
  firstSeenAt?: string;
  /** Number of times this (company, title) reappeared with a new posting ID */
  repostedCount?: number;
  /** Deterministic remote/geo eligibility classification parsed from location and posting text */
  remoteEligibility?: RemoteEligibility;
  /** Deterministic visa / sponsorship / citizenship requirement signal parsed from posting text */
  visaSignal?: VisaSignal;
  skills?: string[];
  requiredSkills?: string[];
  niceToHaveSkills?: string[];
  minYoe?: number | null;
  maxYoe?: number | null;
  text: string;
}

export interface FeedSourceMeta {
  title: string;
  url: string;
}

export interface FeedStats {
  total: number;
  hnCount: number;
  atsCount: number;
  atsBoardsActive: number;
  indiaCount: number;
  remoteCount: number;
}

export interface JobsFeedPayload {
  fetchedAt: string;
  sources: FeedSourceMeta[];
  stats?: FeedStats;
  count: number;
  jobs: RealJob[];
}

export interface CandidateResume {
  sourceLabel: string;
  rawText: string;
  name: string;
  /** Optional user-entered sign-off name persisted across cold pitches and follow-ups */
  senderName?: string;
  email: string | null;
  skills: string[];
  roles: string[];
  locations: string[];
  yearsOfExperience: number | null;
  githubUrl: string | null;
  metricSnippets: string[];
  wordCount: number;
  parsedAt: string;
}

export type MatchTier = 'strong' | 'good' | 'stretch';

export interface JobMatchResult {
  job: RealJob;
  score: number;
  tier: MatchTier;
  tierLabel: 'Strong fit' | 'Good fit' | 'Stretch';
  /** True when the posting lists no concrete stack keywords (displayed as "Unlisted stack · Role fit", not a %) */
  unlistedStack?: boolean;
  jobSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  roleMatched: boolean;
  reasonLine: string;
}

export interface MissingSkillStat {
  skill: string;
  demandCount: number;
  demandPct: number;
  unlocksCount: number;
}

export interface RoleFitEvidence {
  role: string;
  matchingJobsCount: number;
  evidenceSkills: string[];
  note: string;
}

export interface SignalCheckItem {
  label: string;
  passed: boolean;
  detail: string;
}

export interface RealityCheckReport {
  editionNumber: string;
  verdictHeadline: string;
  verdictSubline: string;
  shareOneLiner: string;
  totalJobsScanned: number;
  relevantPoolCount: number;
  strongFitCount: number;
  goodFitCount: number;
  remoteFitCount: number;
  directEmailFitCount: number;
  topRoles: RoleFitEvidence[];
  topMissingSkills: MissingSkillStat[];
  nextStepTitle: string;
  nextStepBody: string;
  signalAudit: SignalCheckItem[];
  matches: JobMatchResult[];
}

export type SavedStatus = 'saved' | 'applied' | 'pitched' | 'replied' | 'interviewing' | 'passed';

export type OutreachChannel = 'cold_pitch' | 'portal' | 'both';

export interface SavedJobEntry {
  jobId: string;
  savedAt: string;
  status: SavedStatus;
  notes: string;
  channel?: OutreachChannel;
  sentAt?: string;
  repliedAt?: string;
  followUpCount?: number;
  /** Optional fields for external portal applications logged manually for reply-rate comparison */
  manualCompany?: string;
  manualTitle?: string;
}

export type ApplicationKind = 'internship' | 'job';

export type ApplicationChannel = 'portal' | 'cold pitch' | 'referral' | 'campus';

export type ApplicationStatus =
  | 'saved'
  | 'applied'
  | 'oa_pending'
  | 'oa_cleared'
  | 'interview_pending'
  | 'interviewed'
  | 'offer'
  | 'rejected'
  | 'withdrawn';

export type ApplicationConfirmation = 'confirmed' | 'unconfirmed';

export type ReplyAttribution = ApplicationChannel | 'ambiguous';

export interface ApplicationRecord {
  id: string;
  company: string;
  role: string;
  kind: ApplicationKind;
  link?: string;
  sourceJobId?: string;
  /** Optional link back to a locally imported StartupLead when outreach originated from a company lead */
  sourceLeadId?: string;
  channel: ApplicationChannel;
  appliedOn: string;
  status: ApplicationStatus;
  statusChangedOn: string;
  nextFollowUpOn?: string;
  responseOn?: string;
  note?: string;
  /** Explicit send/apply confirmation; click-derived v1/v2 records migrate as 'unconfirmed' */
  confirmation?: ApplicationConfirmation;
  /** Full ISO timestamp updated on every create or edit for deterministic sync/merge */
  updatedAt?: string;
  /** Explicit reply attribution when dual-channel attempts exist for the same opening */
  replyAttribution?: ReplyAttribution;
  /** Preserved metadata for backwards compatibility with #/saved */
  legacyStatus?: SavedStatus;
  legacyChannel?: OutreachChannel;
  savedAt?: string;
  sentAt?: string;
  repliedAt?: string;
  followUpCount?: number;
}

export interface ApplicationStore {
  version: number;
  items: ApplicationRecord[];
  /** Tombstones (`attemptId -> deletedAtIso`) so stale JSON snapshots cannot resurrect deleted attempts */
  deletedIds?: Record<string, string>;
}

export type StartupLeadAtsProvider = 'greenhouse' | 'lever' | 'ashby';

export type StartupLeadCheckStatus = 'ok' | 'not_found' | 'error';

export type ContactEmailSource = 'verified' | 'guessed' | 'manual' | 'unknown';

export type ContactConfidence = 'high' | 'low' | 'n/a' | 'unknown';

/**
 * Enriched contact imported from an Apollo / Excel workbook (`team_emails` or company sheet) or entered manually.
 * Preserves provenance (`verified` vs. `guessed`) so unverified pattern guesses are clearly labeled.
 */
export interface StartupLeadContact {
  id: string;
  fullName: string;
  title: string;
  email: string;
  /** 0=Founder, 1=CEO, 2=CTO, 3=Recruiting/People, 4=Team */
  tier: number;
  source: ContactEmailSource;
  confidence?: ContactConfidence;
  validation?: string;
  importedAt: string;
}

/**
 * Live opening fetched directly from a followed startup's public ATS board.
 * Stored strictly on the StartupLead so followed company boards never pollute public jobs.json or resume match scores.
 */
export interface StartupLeadOpening {
  id: string;
  title: string;
  location: string;
  url: string;
  isInternship: boolean;
  postedAt?: string;
  isNew?: boolean;
}

/**
 * Local-only company lead imported from upstream Wellfound / Internship-Automation CSV or JSON exports.
 * Intentionally separate from RealJob so company leads without posted roles never enter the public feed or match scores.
 */
export interface StartupLead {
  id: string;
  companyName: string;
  /** Bare lowercase hostname without scheme, www., or path — primary deduplication key */
  domain: string;
  website?: string;
  teamSize?: string;
  niche?: string;
  location?: string;
  stage?: string;
  funding?: string;
  description?: string;
  wellfoundProfileUrl?: string;
  dateScraped?: string;
  wellfoundCompanyId?: string;
  importedAt: string;
  updatedAt: string;
  /** User-editable inquiry context preserved across repeat imports */
  targetRole?: string;
  contactEmail?: string;
  highlight?: string;
  note?: string;
  /** Ranked contacts imported from Excel/CSV workbooks (Founder -> CEO -> CTO -> Recruiting) */
  contacts?: StartupLeadContact[];
  selectedContactId?: string;
  /** Tracker ApplicationRecord ID once the user explicitly confirms sending an inquiry */
  linkedAttemptId?: string;
  /** Follow this startup: confirmed careers page or public ATS board metadata */
  careersUrl?: string;
  atsProvider?: StartupLeadAtsProvider;
  atsSlug?: string;
  isFollowing?: boolean;
  lastCheckedAt?: string;
  checkStatus?: StartupLeadCheckStatus;
  checkMessage?: string;
  openings?: StartupLeadOpening[];
  seenOpeningIds?: string[];
  newOpeningCount?: number;
}

export interface StartupLeadStore {
  version: number;
  items: StartupLead[];
}

export interface TrackerPrefill {
  company: string;
  role: string;
  kind: ApplicationKind;
  link?: string;
  sourceJobId?: string;
  /** Optional link back to a locally imported StartupLead when outreach originated from a company lead */
  sourceLeadId?: string;
  channel: ApplicationChannel;
  nonce: number;
}

export type ActiveScreen =
  | 'CHECK'
  | 'FEED'
  | 'TAILOR'
  | 'PREP'
  | 'OFFERS'
  | 'SAVED'
  | 'TRACKER'
  | 'INDEX'
  | 'FOUNDERS';
