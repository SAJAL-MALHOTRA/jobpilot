import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CandidateResume, JobMatchResult } from '../types';
import { buildHiringContactLinks } from '../lib/pitchBuilder';
import { buildTailoredResume } from '../lib/tailorEngine';
import { getEligibilityBadge, getFreshnessSignal, getVisaBadge } from '../lib/jobTruth';
import { MatchBreakdown } from './MatchBreakdown';
import { PitchComposer } from './PitchComposer';
import {
  Button,
  Chip,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Tabs,
} from './ui';
import {
  X,
  ExternalLink,
  Check,
  Copy,
  Mail,
  MapPin,
  Calendar,
  SlidersHorizontal,
  ArrowRight,
  Users,
  ClipboardList,
} from 'lucide-react';

export type JobDetailViewTab = 'post' | 'pitch' | 'bullets';

interface JobDetailSheetProps {
  match: JobMatchResult | null;
  candidate: CandidateResume | null;
  senderName?: string;
  onChangeSenderName?: (nextName: string) => void;
  isPro?: boolean;
  onOpenPricing?: () => void;
  isSaved: boolean;
  hasConfirmedPitch?: boolean;
  hasConfirmedPortal?: boolean;
  onToggleSave: (jobId: string) => void;
  onTrackJob?: (job: JobMatchResult['job']) => void;
  onMarkPitched?: (jobId: string, opts?: { isFollowUp?: boolean }) => void;
  onOpenPortalLink?: (jobId: string) => void;
  onMarkPortalApplied?: (jobId: string) => void;
  onOpenTailorForJob?: (jobId: string) => void;
  onClose: () => void;
  initialView?: JobDetailViewTab;
  fetchedAt?: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderTextWithLinks(text: string): React.ReactNode {
  const paragraphs = text.split(/\n{2,}/);
  const urlSplit = /(https?:\/\/[^\s)>,]+)/g;

  return paragraphs.map((para, pIdx) => {
    const parts = para.split(urlSplit);
    return (
      <p
        key={pIdx}
        className="text-sm leading-relaxed whitespace-pre-line"
        style={{ color: 'var(--text-secondary)' }}
      >
        {parts.map((part, idx) => {
          if (/^https?:\/\//.test(part)) {
            const clean = part.replace(/[.,;:!?]+$/, '');
            const trailing = part.slice(clean.length);
            return (
              <React.Fragment key={idx}>
                <a
                  href={clean}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 break-all"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {clean}
                </a>
                {trailing}
              </React.Fragment>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

export const JobDetailSheet: React.FC<JobDetailSheetProps> = ({
  match,
  candidate,
  senderName = '',
  onChangeSenderName,
  isPro = true,
  onOpenPricing,
  isSaved,
  hasConfirmedPitch = false,
  hasConfirmedPortal = false,
  onToggleSave,
  onTrackJob,
  onMarkPitched,
  onOpenPortalLink,
  onMarkPortalApplied,
  onOpenTailorForJob,
  onClose,
  initialView = 'post',
  fetchedAt,
}) => {
  const [view, setView] = useState<JobDetailViewTab>(initialView);
  const [copied, setCopied] = useState<'email' | 'bullets' | null>(null);
  const [pitchFocusNonce, setPitchFocusNonce] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tabpanelRef = useRef<HTMLDivElement>(null);

  const tailorPreview = useMemo(() => {
    if (!match || !candidate) return null;
    return buildTailoredResume(candidate, match.job, [], true);
  }, [match, candidate]);

  useEffect(() => {
    if (initialView === 'pitch' && match) {
      const timer = window.setTimeout(() => {
        if (scrollContainerRef.current && tabpanelRef.current) {
          scrollContainerRef.current.scrollTo({
            top: Math.max(0, tabpanelRef.current.offsetTop - 16),
            behavior: 'smooth',
          });
        }
        setPitchFocusNonce((n) => n + 1);
      }, 120);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [initialView, match]);

  if (!match) return null;

  const { job } = match;
  const freshness = getFreshnessSignal(job, fetchedAt);
  const eligibility = getEligibilityBadge(job);
  const visa = getVisaBadge(job);
  const preferColdPitch = Boolean(
    job.contactEmail || job.sourceType === 'hn' || !job.link,
  );
  const contactLinks = buildHiringContactLinks(job);

  const scrollSheetToTabpanel = () => {
    window.requestAnimationFrame(() => {
      if (scrollContainerRef.current && tabpanelRef.current) {
        scrollContainerRef.current.scrollTo({
          top: Math.max(0, tabpanelRef.current.offsetTop - 16),
          behavior: 'smooth',
        });
      }
    });
  };

  const handleTabChange = (next: JobDetailViewTab) => {
    setView(next);
    if (next === 'pitch') {
      scrollSheetToTabpanel();
      setPitchFocusNonce((n) => n + 1);
    }
  };

  const handleJumpToPitch = () => {
    setView('pitch');
    scrollSheetToTabpanel();
    setPitchFocusNonce((n) => n + 1);
  };

  const handleCopyEmail = async () => {
    if (!job.contactEmail) return;
    try {
      await navigator.clipboard.writeText(job.contactEmail);
      setCopied('email');
      toast.success(`Copied ${job.contactEmail}`);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const handleCopyTailoredBullets = async () => {
    if (!tailorPreview) return;
    try {
      const text = [
        tailorPreview.tailoredSummary,
        '',
        ...tailorPreview.rankedBullets.slice(0, 5).map((b) => `- ${b.text}`),
      ].join('\n');
      await navigator.clipboard.writeText(text);
      setCopied('bullets');
      toast.success(`Copied fact-locked bullets for ${job.company}`);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  return (
    <Sheet open={Boolean(match)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right">
        {/* Top Sheet Bar */}
        <div
          className="shrink-0 px-5 sm:px-7 py-3.5 border-b flex items-center justify-between gap-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Chip>{job.source}</Chip>
            {job.ycBacked && <Chip variant="warn">YC</Chip>}
            {job.remote && <Chip>Remote</Chip>}
          </div>
          <SheetClose asChild>
            <Button variant="ghost" size="sm" className="!px-2" aria-label="Close detail sheet">
              <X className="w-4 h-4" />
            </Button>
          </SheetClose>
        </div>

        {/* Scrollable Content */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-4"
        >
          {/* Header Block */}
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {job.company}
              </div>
              <SheetTitle
                className="font-editorial text-xl sm:text-2xl font-bold leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                {job.title}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {job.company} job details, direct outreach draft, and tailored resume bullets
              </SheetDescription>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {job.location}
                </span>
              )}
              {job.salary && <Chip>{job.salary}</Chip>}
              <span className="inline-flex items-center gap-1.5 font-mono-data">
                <Calendar className="w-3.5 h-3.5" />
                {formatDate(job.postedAt)}
              </span>
              {freshness.label && <Chip variant={freshness.tone}>{freshness.label}</Chip>}
              {eligibility && <Chip variant={eligibility.tone}>{eligibility.label}</Chip>}
              {visa && <Chip variant={visa.tone}>{visa.label}</Chip>}
            </div>

            {/* Primary Actions via Radix Slot (Button asChild) */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {preferColdPitch && view !== 'pitch' && (
                <Button variant="primary" size="sm" onClick={handleJumpToPitch}>
                  <Mail className="w-3.5 h-3.5" />
                  <span>Cold Pitch</span>
                </Button>
              )}

              {job.link && (
                <Button variant={preferColdPitch ? 'secondary' : 'primary'} size="sm" asChild>
                  <a
                    href={job.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onOpenPortalLink?.(job.id)}
                  >
                    <span>Apply on Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </Button>
              )}

              {job.link && onMarkPortalApplied && (
                <Button
                  variant={hasConfirmedPortal ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={() => onMarkPortalApplied(job.id)}
                >
                  {hasConfirmedPortal ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok-fg)' }} />
                  ) : (
                    <ClipboardList className="w-3.5 h-3.5" />
                  )}
                  <span>{hasConfirmedPortal ? 'Portal applied' : 'Log portal applied'}</span>
                </Button>
              )}

              <Button
                variant="secondary"
                size="sm"
                onClick={() => (onTrackJob ? onTrackJob(job) : onToggleSave(job.id))}
              >
                {isSaved ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <ClipboardList className="w-3.5 h-3.5" />
                )}
                <span>{isSaved ? 'Tracked' : 'Track this'}</span>
              </Button>

              <Button variant="ghost" size="sm" asChild>
                <a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">
                  <span>{job.sourceType === 'ats' ? `Source: ${job.source}` : 'Source on HN'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </Button>
            </div>
          </div>

          {/* 3-Tab Action Workspace: Role & Fit · Cold Pitch · Tailor Bullets */}
          <Tabs
            ariaLabel="Role post, cold pitch, or tailored bullets"
            panelId="job-sheet-tabpanel"
            value={view}
            onChange={handleTabChange}
            options={[
              { id: 'post', label: 'Role & Fit' },
              { id: 'pitch', label: 'Cold Pitch' },
              { id: 'bullets', label: 'Tailor Bullets' },
            ]}
          />

          <div id="job-sheet-tabpanel" ref={tabpanelRef} role="tabpanel" className="scroll-mt-4">
            {view === 'post' && (
              <div className="space-y-4 pb-8">
                {/* Shared Match Breakdown (only when resume is loaded) */}
                {candidate && <MatchBreakdown match={match} />}

                {/* Direct Email OR 1-Click Hiring-Manager Finder Banner */}
                {job.contactEmail ? (
                  <div
                    className="px-4 py-3 border-l-2 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--ok-fg)',
                    }}
                  >
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      <Mail className="w-4 h-4 shrink-0" style={{ color: 'var(--ok-fg)' }} />
                      <span style={{ color: 'var(--text-secondary)' }}>Listed hiring email in post:</span>
                      <span className="font-mono-data font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                        {job.contactEmail}
                      </span>
                    </div>
                    <Button variant="secondary" size="sm" onClick={handleCopyEmail}>
                      {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied === 'email' ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                ) : (
                  <div
                    className="px-4 py-3 border-l-2 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--accent)',
                    }}
                  >
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      <Users className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {job.sourceType === 'ats' ? 'No email in ATS post' : 'No email in HN post'} — find the hiring manager at <strong style={{ color: 'var(--text-primary)' }}>{job.company}</strong>:
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" size="sm" asChild>
                        <a href={contactLinks.linkedinPeopleUrl} target="_blank" rel="noopener noreferrer">
                          <span>LinkedIn Managers</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </Button>
                      <Button variant="ghost" size="sm" asChild>
                        <a href={contactLinks.xSearchUrl} target="_blank" rel="noopener noreferrer">
                          <span>X Search</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </Button>
                    </div>
                  </div>
                )}

                {renderTextWithLinks(job.text)}
              </div>
            )}

            {view === 'pitch' && (
              <PitchComposer
                key={job.id}
                idPrefix="job-sheet"
                match={match}
                candidate={candidate}
                senderName={senderName}
                onChangeSenderName={onChangeSenderName}
                isPro={isPro}
                onOpenPricing={onOpenPricing}
                onMarkPitched={onMarkPitched}
                hasConfirmedPitch={hasConfirmedPitch}
                stickyActions
                rows={10}
                focusGuardNonce={pitchFocusNonce}
              />
            )}

            {view === 'bullets' && (
              <div className="space-y-4 pb-8">
                {!candidate || !tailorPreview ? (
                  <div
                    className="rounded-lg border p-5 space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Drop or paste your CV on the home screen to see your real resume bullets ranked and
                      fact-locked for <strong style={{ color: 'var(--text-primary)' }}>{job.company}</strong>.
                    </p>
                    {onOpenTailorForJob && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onClose();
                          onOpenTailorForJob(job.id);
                        }}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Open ATS Resume Tailor</span>
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      className="rounded-lg border p-4 space-y-1.5"
                      style={{
                        backgroundColor: 'var(--bg-recessed)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="font-mono-data text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        Fact-locked role summary
                      </div>
                      <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {tailorPreview.tailoredSummary}
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Top resume bullets prioritized for {job.company}
                        </span>
                        <span className="font-mono-data text-[11px]" style={{ color: 'var(--ok-fg)' }}>
                          0 invented claims
                        </span>
                      </div>

                      {tailorPreview.rankedBullets.length === 0 ? (
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Paste bullet-pointed experience lines in your CV to rank them against this role.
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--border-subtle)] border rounded-lg overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                          {tailorPreview.rankedBullets.slice(0, 4).map((b, idx) => (
                            <div key={idx} className="p-3.5 space-y-2" style={{ backgroundColor: 'var(--bg-surface)' }}>
                              <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                                {b.text}
                              </p>
                              {b.matchedKeywords.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {b.matchedKeywords.slice(0, 4).map((kw) => (
                                    <Chip key={kw} variant="ok">{kw}</Chip>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button variant="primary" size="sm" onClick={handleCopyTailoredBullets}>
                        {copied === 'bullets' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied === 'bullets' ? 'Copied bullets' : 'Copy tailored bullets'}</span>
                      </Button>
                      {onOpenTailorForJob && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            onClose();
                            onOpenTailorForJob(job.id);
                          }}
                        >
                          <span>Full ATS Tailor &amp; PDF</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};
