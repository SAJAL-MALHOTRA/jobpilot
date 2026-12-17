import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CandidateResume, JobMatchResult } from '../types';
import {
  buildOutreachSequence,
  countWords,
  resolveEffectiveSenderName,
  type OutreachTouch,
} from '../lib/pitchBuilder';
import { trackEvent } from '../lib/analytics';
import {
  AI_CONFIG_CHANGED_EVENT,
  isAiReady,
  polishOutreachDraftWithAi,
  readAiConfig,
  requestOpenAiSettings,
  type AiConfig,
  type FactLockVerification,
} from '../lib/aiProvider';
import { Button, Chip, Tabs } from './ui';
import { Check, Copy, ExternalLink, Mail, RotateCcw, Send, ShieldCheck, Sparkles } from 'lucide-react';

interface TouchDraft {
  subject: string;
  body: string;
}

const NAME_PLACEHOLDER = '[Your name]';
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function replaceSignoffToken(body: string, prevToken: string, nextToken: string): string {
  const idx = body.lastIndexOf(prevToken);
  if (idx === -1) return body;
  return body.slice(0, idx) + nextToken + body.slice(idx + prevToken.length);
}

export interface OutreachDraftComposerProps {
  idPrefix: string;
  touches: OutreachTouch[];
  recipientEmail?: string;
  day0Hint: string;
  candidate: CandidateResume | null;
  senderName?: string;
  onChangeSenderName?: (nextName: string) => void;
  isPro?: boolean;
  onOpenPricing?: () => void;
  /** Explicit confirmation callback — never fired merely by copying or opening compose. */
  onMarkSent?: (opts?: { isFollowUp?: boolean }) => void;
  /** Whether a confirmed cold-pitch attempt already exists for this target. */
  hasConfirmedSent?: boolean;
  /** Optional analytics source tag */
  analyticsSourceType?: string;
  stickyActions?: boolean;
  rows?: number;
  /** Increment to focus the "Your name" input if `[Your name]` is still present. */
  focusGuardNonce?: number;
}

/**
 * Shared outreach draft editor, sign-off guardrail, Copy / Gmail / Mailto controls,
 * and explicit "Mark pitch sent" confirmation bar.
 * Used by both job-backed PitchComposer and Startup Lead internship inquiries.
 */
export const OutreachDraftComposer: React.FC<OutreachDraftComposerProps> = ({
  idPrefix,
  touches,
  recipientEmail = '',
  day0Hint,
  candidate,
  senderName = '',
  onChangeSenderName,
  isPro = true,
  onOpenPricing,
  onMarkSent,
  hasConfirmedSent = false,
  analyticsSourceType = 'hn',
  stickyActions = false,
  rows = 10,
  focusGuardNonce = 0,
}) => {
  const effectiveInitialName = resolveEffectiveSenderName(candidate, senderName);
  const touchesSignature = useMemo(
    () => touches.map((t) => `${t.subject}\u0000${t.body}`).join('\u0001'),
    [touches],
  );

  const [activeTouchIdx, setActiveTouchIdx] = useState(0);
  const [drafts, setDrafts] = useState<TouchDraft[]>(() =>
    touches.map((t) => ({ subject: t.subject, body: t.body })),
  );
  const [dirtyTouches, setDirtyTouches] = useState<boolean[]>(() => touches.map(() => false));
  const [syncedSignature, setSyncedSignature] = useState(touchesSignature);
  const [syncedSenderName, setSyncedSenderName] = useState(effectiveInitialName);
  const [localName, setLocalName] = useState(effectiveInitialName);
  const [showNameInput, setShowNameInput] = useState(() => !effectiveInitialName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [copiedTouchIdx, setCopiedTouchIdx] = useState<number | null>(null);
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => readAiConfig());
  const [isPolishingAi, setIsPolishingAi] = useState(false);
  const [aiVerification, setAiVerification] = useState<FactLockVerification | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onConfigChanged = () => setAiConfig(readAiConfig());
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
  }, []);

  // Sync upstream template changes (e.g. target role or highlight edited) into untouched tabs only
  if (touchesSignature !== syncedSignature) {
    setSyncedSignature(touchesSignature);
    setDrafts((prev) =>
      touches.map((t, idx) =>
        dirtyTouches[idx] && prev[idx]
          ? prev[idx]
          : { subject: t.subject, body: t.body },
      ),
    );
  }

  if (effectiveInitialName !== syncedSenderName) {
    const prevToken = localName.trim() || NAME_PLACEHOLDER;
    const nextToken = effectiveInitialName || NAME_PLACEHOLDER;
    setSyncedSenderName(effectiveInitialName);
    setLocalName(effectiveInitialName);
    if (effectiveInitialName) setNameError(null);
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        body: replaceSignoffToken(d.body, prevToken, nextToken),
      })),
    );
  }

  const activeTouch = touches[activeTouchIdx] ?? touches[0];
  const activeDraft = drafts[activeTouchIdx] ?? {
    subject: activeTouch?.subject ?? '',
    body: activeTouch?.body ?? '',
  };

  const currentWordCount = countWords(activeDraft.body);
  const hasNamePlaceholder = activeDraft.body.includes(NAME_PLACEHOLDER);
  const showNameGuardrail = hasNamePlaceholder || showNameInput;
  const isLockedProTouch = activeTouchIdx > 0 && !isPro;
  const isActiveTouchDirty = Boolean(dirtyTouches[activeTouchIdx]);

  useEffect(() => {
    if (focusGuardNonce > 0 && hasNamePlaceholder) {
      const timer = window.setTimeout(() => {
        nameInputRef.current?.focus({ preventScroll: true });
      }, 180);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [focusGuardNonce, hasNamePlaceholder]);

  const handleNameChange = (nextRaw: string) => {
    const prevToken = localName.trim() || NAME_PLACEHOLDER;
    const nextToken = nextRaw.trim() || NAME_PLACEHOLDER;
    setSyncedSenderName(nextRaw.trim());
    setLocalName(nextRaw);
    setShowNameInput(true);
    if (nextRaw.trim()) setNameError(null);
    onChangeSenderName?.(nextRaw.trim());
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        body: replaceSignoffToken(d.body, prevToken, nextToken),
      })),
    );
  };

  const updateActiveDraft = (patch: Partial<TouchDraft>) => {
    setDrafts((prev) =>
      prev.map((d, idx) => (idx === activeTouchIdx ? { ...d, ...patch } : d)),
    );
    setDirtyTouches((prev) =>
      prev.map((flag, idx) => (idx === activeTouchIdx ? true : flag)),
    );
    if (patch.body !== undefined && !patch.body.includes(NAME_PLACEHOLDER)) {
      setNameError(null);
    }
  };

  const handleResetActiveDraft = () => {
    if (!activeTouch) return;
    setDrafts((prev) =>
      prev.map((d, idx) =>
        idx === activeTouchIdx ? { subject: activeTouch.subject, body: activeTouch.body } : d,
      ),
    );
    setDirtyTouches((prev) =>
      prev.map((flag, idx) => (idx === activeTouchIdx ? false : flag)),
    );
    setAiVerification(null);
  };

  const handlePolishWithAi = async () => {
    const currentConfig = readAiConfig();
    if (!isAiReady(currentConfig)) {
      requestOpenAiSettings();
      return;
    }
    const previousDraft = { ...activeDraft };
    setIsPolishingAi(true);
    setAiVerification(null);
    try {
      const result = await polishOutreachDraftWithAi(currentConfig, {
        subject: activeDraft.subject,
        body: activeDraft.body,
        candidate,
        isInternshipInquiry: analyticsSourceType === 'startup_lead',
      });
      updateActiveDraft({ subject: result.subject, body: result.body });
      setAiVerification(result.verification);
      toast.success(
        result.verification.verified
          ? 'Polished draft · fact-locked with zero AI clichés'
          : 'Polished draft — review highlighted fact-lock check below',
        {
          action: {
            label: 'Undo',
            onClick: () => {
              updateActiveDraft(previousDraft);
              setAiVerification(null);
            },
          },
        },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not polish draft with AI');
    } finally {
      setIsPolishingAi(false);
    }
  };

  const guardMissingName = (): boolean => {
    if (!activeDraft.body.includes(NAME_PLACEHOLDER)) return false;
    setShowNameInput(true);
    setNameError('Enter your name above so your pitch does not sign off as [Your name].');
    toast.warning('Enter your name to replace [Your name] before sending.');
    window.requestAnimationFrame(() => {
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      nameInputRef.current?.focus();
    });
    return true;
  };

  const handleConfirmPitchSent = () => {
    if (guardMissingName()) return;
    const isFollowUp = activeTouchIdx > 0 && hasConfirmedSent;
    onMarkSent?.({ isFollowUp });
  };

  const handleCopyDraft = async () => {
    if (guardMissingName()) return;
    try {
      await navigator.clipboard.writeText(
        `Subject: ${activeDraft.subject}\n\n${activeDraft.body}`,
      );
      setCopiedTouchIdx(activeTouchIdx);
      trackEvent('pitch_copied', { sourceType: analyticsSourceType });
      const isFollowUp = activeTouchIdx > 0 && hasConfirmedSent;
      toast.success(
        isFollowUp
          ? 'Follow-up draft copied — confirm once you hit Send'
          : 'Draft copied — click Mark pitch sent once you send it',
        onMarkSent
          ? {
              action: {
                label: isFollowUp ? 'Log follow-up sent' : 'Mark pitch sent',
                onClick: () => onMarkSent({ isFollowUp }),
              },
            }
          : undefined,
      );
      window.setTimeout(() => setCopiedTouchIdx(null), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const handleComposeOpen = (e: React.MouseEvent<HTMLAnchorElement>, clientLabel: 'Gmail' | 'Mail') => {
    if (guardMissingName()) {
      e.preventDefault();
      return;
    }
    const isFollowUp = activeTouchIdx > 0 && hasConfirmedSent;
    toast(
      `${clientLabel} draft opened — confirm once you hit Send`,
      onMarkSent
        ? {
            action: {
              label: isFollowUp ? 'Log follow-up sent' : 'Mark pitch sent',
              onClick: () => onMarkSent({ isFollowUp }),
            },
          }
        : undefined,
    );
  };

  const cleanEmail = recipientEmail.trim();
  const validRecipientEmail = SIMPLE_EMAIL_RE.test(cleanEmail) ? cleanEmail : '';

  const mailtoHref = validRecipientEmail
    ? `mailto:${encodeURIComponent(validRecipientEmail)}?subject=${encodeURIComponent(activeDraft.subject)}&body=${encodeURIComponent(activeDraft.body)}`
    : null;

  const gmailHref = validRecipientEmail
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(validRecipientEmail)}&su=${encodeURIComponent(activeDraft.subject)}&body=${encodeURIComponent(activeDraft.body)}`
    : null;

  const touchPanelId = `${idPrefix}-touch-tabpanel`;
  const senderNameId = `${idPrefix}-sender-name`;
  const subjectId = `${idPrefix}-subject-${activeTouchIdx}`;
  const bodyId = `${idPrefix}-body-${activeTouchIdx}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          ariaLabel="Outreach touch day"
          panelId={touchPanelId}
          value={String(activeTouchIdx)}
          onChange={(v) => setActiveTouchIdx(Number(v))}
          options={touches.map((t, idx) => ({
            id: String(idx),
            label: `Day ${t.day}`,
          }))}
        />

        {!isLockedProTouch && (
          <div className="flex items-center gap-2">
            {isActiveTouchDirty && (
              <button
                type="button"
                onClick={handleResetActiveDraft}
                className="inline-flex items-center gap-1 text-xs hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset draft</span>
              </button>
            )}
            <Chip variant={currentWordCount <= 95 ? 'ok' : 'warn'}>
              {currentWordCount} words · {currentWordCount <= 95 ? 'Ideal ≤95' : 'Trim for higher reply rate'}
            </Chip>
          </div>
        )}
      </div>

      <div id={touchPanelId} role="tabpanel" className="space-y-3.5">
        {isLockedProTouch ? (
          <div
            className="p-4 rounded-md border space-y-2.5"
            style={{
              backgroundColor: 'var(--bg-recessed)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Follow-up sequence
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Day 4 and Day 9 manual drafts require a Pro pass when checkout is enabled.
            </p>
            {onOpenPricing && (
              <Button variant="primary" size="sm" onClick={onOpenPricing}>
                View options
              </Button>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {activeTouchIdx === 0 ? day0Hint : activeTouch?.label}
            </p>

            {showNameGuardrail && (
              <div
                className="px-3.5 py-2.5 rounded-md border space-y-1.5"
                style={{
                  backgroundColor: hasNamePlaceholder ? 'var(--warn-bg)' : 'var(--bg-recessed)',
                  borderColor: hasNamePlaceholder ? 'var(--warn-border)' : 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <label
                    htmlFor={senderNameId}
                    className="text-xs font-medium shrink-0"
                    style={{
                      color: hasNamePlaceholder ? 'var(--warn-fg)' : 'var(--text-secondary)',
                    }}
                  >
                    Your name
                  </label>
                  <input
                    ref={nameInputRef}
                    id={senderNameId}
                    type="text"
                    value={localName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Replaces [Your name] across all pitches"
                    aria-invalid={Boolean(nameError)}
                    className="jp-input py-1.5 text-xs flex-1"
                  />
                </div>
                {nameError && (
                  <p role="alert" className="text-xs font-medium" style={{ color: 'var(--warn-fg)' }}>
                    {nameError}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor={subjectId}
                className="block text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                Subject line
              </label>
              <input
                id={subjectId}
                type="text"
                value={activeDraft.subject}
                onChange={(e) => updateActiveDraft({ subject: e.target.value })}
                className="jp-input text-xs font-medium"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor={bodyId}
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Message
                </label>
                <button
                  type="button"
                  disabled={isPolishingAi}
                  onClick={() => void handlePolishWithAi()}
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline disabled:opacity-50"
                  style={{ color: 'var(--accent-text)' }}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isPolishingAi
                      ? 'Polishing…'
                      : isAiReady(aiConfig)
                        ? 'Polish with AI'
                        : 'Polish with AI (Setup)'}
                  </span>
                </button>
              </div>
              <textarea
                id={bodyId}
                rows={rows}
                value={activeDraft.body}
                onChange={(e) => {
                  updateActiveDraft({ body: e.target.value });
                  if (aiVerification) setAiVerification(null);
                }}
                className="jp-input resize-y text-sm leading-relaxed"
              />
              {aiVerification && (
                <div
                  role="status"
                  className="px-3 py-2 rounded-md border text-xs flex flex-wrap items-center gap-2"
                  style={
                    aiVerification.verified
                      ? {
                          backgroundColor: 'var(--ok-bg)',
                          borderColor: 'var(--ok-border)',
                          color: 'var(--ok-fg)',
                        }
                      : {
                          backgroundColor: 'var(--warn-bg)',
                          borderColor: 'var(--warn-border)',
                          color: 'var(--warn-fg)',
                        }
                  }
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  {aiVerification.verified ? (
                    <span>
                      Fact-locked · 0 ungrounded metrics · 0 AI clichés · {aiVerification.wordCount} words
                    </span>
                  ) : (
                    <span>
                      Review before sending:
                      {aiVerification.ungroundedNumbers.length > 0
                        ? ` unverified numbers (${aiVerification.ungroundedNumbers.join(', ')})`
                        : ''}
                      {aiVerification.slopHits.length > 0
                        ? ` clichés (${aiVerification.slopHits.join(', ')})`
                        : ''}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div
              className={
                stickyActions
                  ? 'sticky bottom-0 -mx-5 sm:-mx-7 px-5 sm:px-7 py-2.5 border-t flex flex-wrap items-center gap-2 z-10'
                  : 'flex flex-wrap items-center gap-2 pt-1'
              }
              style={
                stickyActions
                  ? {
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                    }
                  : undefined
              }
            >
              <Button variant="primary" size="sm" onClick={handleCopyDraft}>
                {copiedTouchIdx === activeTouchIdx ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedTouchIdx === activeTouchIdx
                    ? 'Draft copied'
                    : activeTouchIdx === 0
                      ? 'Copy draft'
                      : `Copy Day-${activeTouch?.day ?? 4} draft`}
                </span>
              </Button>

              {gmailHref && (
                <Button variant="secondary" size="sm" asChild>
                  <a
                    href={gmailHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => handleComposeOpen(e, 'Gmail')}
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>{stickyActions ? 'Gmail' : 'Open in Gmail'}</span>
                  </a>
                </Button>
              )}

              {mailtoHref && (
                <Button variant="ghost" size="sm" asChild>
                  <a href={mailtoHref} onClick={(e) => handleComposeOpen(e, 'Mail')} className="truncate max-w-full">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>{stickyActions ? 'Mail' : 'Mail app'}</span>
                  </a>
                </Button>
              )}

              {onMarkSent && (
                <Button
                  variant={hasConfirmedSent && activeTouchIdx === 0 ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={handleConfirmPitchSent}
                  className={stickyActions ? 'ml-auto' : undefined}
                >
                  {hasConfirmedSent && activeTouchIdx === 0 ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok-fg)' }} />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activeTouchIdx > 0 && hasConfirmedSent
                      ? 'Log follow-up sent'
                      : hasConfirmedSent
                        ? 'Pitch sent'
                        : 'Mark pitch sent'}
                  </span>
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export interface PitchComposerProps {
  idPrefix: string;
  match: JobMatchResult;
  candidate: CandidateResume | null;
  senderName?: string;
  onChangeSenderName?: (nextName: string) => void;
  isPro?: boolean;
  onOpenPricing?: () => void;
  /** Explicit confirmation callback — never fired merely by copying or opening compose. */
  onMarkPitched?: (jobId: string, opts?: { isFollowUp?: boolean }) => void;
  /** Whether a confirmed cold-pitch attempt already exists for this job. */
  hasConfirmedPitch?: boolean;
  stickyActions?: boolean;
  rows?: number;
  /** Increment to focus the "Your name" input if `[Your name]` is still present. */
  focusGuardNonce?: number;
}

/**
 * Unified Cold Pitch & Follow-Up Composer shared across LiveFeedView (#/jobs) and JobDetailSheet.
 * Persists user-entered sender name across roles and blocks copying/mailing literal `[Your name]`.
 */
export const PitchComposer: React.FC<PitchComposerProps> = ({
  idPrefix,
  match,
  candidate,
  senderName = '',
  onChangeSenderName,
  isPro = true,
  onOpenPricing,
  onMarkPitched,
  hasConfirmedPitch = false,
  stickyActions = false,
  rows = 10,
  focusGuardNonce = 0,
}) => {
  const hasProofBullet = Boolean(
    candidate && (candidate.metricSnippets.length > 0 || candidate.wordCount >= 45),
  );
  const touches = useMemo(
    () => buildOutreachSequence(match, candidate, senderName),
    [match, candidate, senderName],
  );

  return (
    <OutreachDraftComposer
      idPrefix={idPrefix}
      touches={touches}
      recipientEmail={match.job.contactEmail}
      day0Hint={
        hasProofBullet
          ? 'Grounded in your top role-matched CV bullet. Edit freely before sending.'
          : 'Matched from your quick stack. Add a concrete proof line or edit freely before sending.'
      }
      candidate={candidate}
      senderName={senderName}
      onChangeSenderName={onChangeSenderName}
      isPro={isPro}
      onOpenPricing={onOpenPricing}
      onMarkSent={onMarkPitched ? (opts) => onMarkPitched(match.job.id, opts) : undefined}
      hasConfirmedSent={hasConfirmedPitch}
      analyticsSourceType={match.job.sourceType ?? 'hn'}
      stickyActions={stickyActions}
      rows={rows}
      focusGuardNonce={focusGuardNonce}
    />
  );
};
