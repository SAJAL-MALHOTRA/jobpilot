export interface RealJob {
  id: string;
  company: string;
  title: string;
  location: string;
  salary: string;
  remote: boolean;
  indiaFriendly: boolean;
  ycBacked: boolean;
  contactEmail: string;
  link: string;
  sourceUrl: string;
  source: string;
  postedAt: string;
  text: string;
}

export interface FeedSourceMeta {
  title: string;
  url: string;
}

export interface JobsFeedPayload {
  fetchedAt: string;
  sources: FeedSourceMeta[];
  count: number;
  jobs: RealJob[];
}

export interface CandidateResume {
  sourceLabel: string; // e.g., "arjun_resume.pdf", "Pasted text", or sample name
  rawText: string;
  name: string;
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
  score: number; // 0-99
  tier: MatchTier;
  tierLabel: 'Strong fit' | 'Good fit' | 'Stretch';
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
  unlocksCount: number; // how many additional jobs reach Strong/Good if learned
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

export type SavedStatus = 'saved' | 'pitched' | 'interviewing' | 'passed';

export interface SavedJobEntry {
  jobId: string;
  savedAt: string;
  status: SavedStatus;
  notes: string;
}

export type ActiveScreen = 'CHECK' | 'FEED' | 'SAVED';
