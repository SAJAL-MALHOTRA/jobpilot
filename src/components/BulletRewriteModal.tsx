import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { CandidateResume } from '../types';
import {
  AI_CONFIG_CHANGED_EVENT,
  isAiReady,
  polishBulletWithAi,
  readAiConfig,
  requestOpenAiSettings,
  type AiConfig,
  type FactLockVerification,
} from '../lib/aiProvider';
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Tabs,
} from './ui';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

export interface BulletRewriteModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidate: CandidateResume;
  topMissingSkill?: string;
}

interface FluffHit {
  word: string;
  suggestion: string;
}

const BANNED_FLUFF_RULES: { word: string; re: RegExp; suggestion: string }[] = [
  { word: 'delve', re: /\bdelv(?:e|ed|ing|es)\b/i, suggestion: 'investigated / analyzed' },
  { word: 'leveraged', re: /\bleverag(?:e|ed|ing|es)\b/i, suggestion: 'used / built with' },
  { word: 'spearheaded', re: /\bspearhead(?:ed|ing|s)?\b/i, suggestion: 'led / built' },
  { word: 'synergy', re: /\bsynerg(?:y|ies|istic)\b/i, suggestion: 'describe the exact team outcome' },
  { word: 'passionate', re: /\bpassionate\b/i, suggestion: 'remove — show shipped work instead' },
  { word: 'orchestrated', re: /\borchestrat(?:e|ed|ing)\b/i, suggestion: 'coordinated / automated' },
  { word: 'revolutionized', re: /\brevolutioniz(?:e|ed|ing)\b/i, suggestion: 'rebuilt / replaced' },
  { word: 'cutting-edge', re: /\bcutting[\s-]edge\b/i, suggestion: 'name the actual tech' },
  { word: 'utilized', re: /\butiliz(?:e|ed|ing)\b/i, suggestion: 'used' },
  { word: 'seamless', re: /\bseamless(?:ly)?\b/i, suggestion: 'zero-downtime / automated' },
  { word: 'robust', re: /\brobust\b/i, suggestion: 'name the uptime or test coverage' },
  { word: 'dynamic', re: /\bdynamic\b/i, suggestion: 'be specific about what changed' },
];

const ACTION_VERB_RE =
  /\b(built|shipped|reduced|improved|cut|scaled|designed|architected|led|launched|migrated|automated|increased|saved|grew|handled|processed|deployed|owned|implemented|developed|created|maintained|refactored|optimized|wrote|engineered|integrated)\b/i;

const METRIC_RE =
  /\b\d+(?:\.\d+)?\s?(?:%|x\b|ms\b|s\b|k\b|m\b|b\b|req\/s|rps|qps|users|customers|engineers|lpa|million|billion|thousand)|\$\d[\d,.]*[kmb]?|₹\d[\d,.]*/i;

const OUTCOME_VERB_START_RE =
  /^(?:cut|cutting|reduced|reducing|improved|improving|served|serving|saved|saving|increased|increasing|grew|growing|handled|handling|processed|processing|dropped|dropping|lowered|lowering|scaled|scaling|achieved|achieving|reached|reaching|eliminated|eliminating|boosted|boosting|sped|speeding)\b/i;

function extractCandidateBullets(rawText: string): string[] {
  const lines = rawText
    .split(/[\n•▪◦]+/)
    .map((line) => line.replace(/^[\s\-*–—\d.)]+/, '').replace(/\s+/g, ' ').trim())
    .filter((line) => {
      if (line.length < 25 || line.length > 200) return false;
      if (/^https?:\/\//i.test(line)) return false;
      if (/@[a-z0-9.-]+\.[a-z]{2,}/i.test(line)) return false;
      if (/^[A-Z\s&/|]{4,40}$/.test(line)) return false;
      // Skip pure comma-separated skill lists (e.g. "React, Node.js, Docker, AWS")
      const commaCount = (line.match(/,/g) ?? []).length;
      const wordCount = line.split(/\s+/).length;
      if (commaCount >= 4 && commaCount / Math.max(1, wordCount) > 0.35 && !ACTION_VERB_RE.test(line)) {
        return false;
      }
      return true;
    });

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const line of lines) {
    const key = line.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(line);
    }
  }

  // Prioritize lines with action verbs or metrics so the best bullets surface first
  return unique
    .sort((a, b) => {
      const scoreA = (ACTION_VERB_RE.test(a) ? 2 : 0) + (METRIC_RE.test(a) ? 1 : 0);
      const scoreB = (ACTION_VERB_RE.test(b) ? 2 : 0) + (METRIC_RE.test(b) ? 1 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 8);
}

function detectFluffWords(text: string): FluffHit[] {
  const hits: FluffHit[] = [];
  for (const rule of BANNED_FLUFF_RULES) {
    if (rule.re.test(text)) {
      hits.push({ word: rule.word, suggestion: rule.suggestion });
    }
  }
  return hits;
}

function stripTerminalPunctuation(text: string): string {
  return text.trim().replace(/[.!?;:,]+$/, '').trim();
}

function capitalizeFirst(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowerFirstIfSafe(text: string): string {
  if (!text) return '';
  // Preserve acronyms (e.g., AWS, SQL, API)
  if (/^[A-Z]{2,}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function assembleXYZBullet(
  rawAction: string,
  outcomeMetric: string,
  techDecision: string,
  selectedTechs: string[],
): string {
  const x = stripTerminalPunctuation(rawAction.replace(/^[\s\-*•]+/, ''));
  const y = stripTerminalPunctuation(outcomeMetric);
  const decisionClean = stripTerminalPunctuation(techDecision);

  const extraTechs = selectedTechs.filter(
    (tech) => !decisionClean.toLowerCase().includes(tech.toLowerCase()),
  );

  let z = '';
  if (decisionClean && extraTechs.length > 0) {
    z = `${decisionClean} with ${extraTechs.join(', ')}`;
  } else if (decisionClean) {
    z = decisionClean;
  } else if (extraTechs.length > 0) {
    z = `using ${extraTechs.join(', ')}`;
  }

  const formatMethodClause = (clause: string): string => {
    const trimmed = clause.trim();
    if (/^(?:by|using|via|through|with)\b/i.test(trimmed)) {
      return lowerFirstIfSafe(trimmed);
    }
    return `by ${lowerFirstIfSafe(trimmed)}`;
  };

  const formatOutcomeClause = (clause: string): string => {
    const trimmed = clause.trim();
    if (OUTCOME_VERB_START_RE.test(trimmed)) {
      return lowerFirstIfSafe(trimmed);
    }
    return `measured by ${lowerFirstIfSafe(trimmed)}`;
  };

  if (!x && !y && !z) return '';

  let assembled = '';
  if (x && y && z) {
    assembled = `${capitalizeFirst(x)} — ${formatOutcomeClause(y)}, ${formatMethodClause(z)}.`;
  } else if (x && y) {
    assembled = `${capitalizeFirst(x)} — ${formatOutcomeClause(y)}.`;
  } else if (x && z) {
    assembled = `${capitalizeFirst(x)}, ${formatMethodClause(z)}.`;
  } else if (y && z) {
    assembled = `${capitalizeFirst(y)} ${formatMethodClause(z)}.`;
  } else if (x) {
    assembled = `${capitalizeFirst(x)}.`;
  } else if (y) {
    assembled = `${capitalizeFirst(y)}.`;
  } else {
    assembled = `${capitalizeFirst(z)}.`;
  }

  return assembled.replace(/\s+/g, ' ').replace(/\.\.+$/, '.');
}

interface WorkbenchInnerProps {
  onClose: () => void;
  candidate: CandidateResume;
  topMissingSkill?: string;
}

const BulletRewriteWorkbench: React.FC<WorkbenchInnerProps> = ({
  onClose,
  candidate,
  topMissingSkill,
}) => {
  const extractedBullets = useMemo(
    () => extractCandidateBullets(candidate.rawText),
    [candidate.rawText],
  );

  const [sourceMode, setSourceMode] = useState<'pick' | 'paste'>(
    extractedBullets.length > 0 ? 'pick' : 'paste',
  );
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [actionText, setActionText] = useState<string>(extractedBullets[0] ?? '');
  const [outcomeMetric, setOutcomeMetric] = useState<string>('');
  const [techDecision, setTechDecision] = useState<string>('');
  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [copied, setCopied] = useState<boolean>(false);
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => readAiConfig());
  const [isPolishing, setIsPolishing] = useState<boolean>(false);
  const [aiOverride, setAiOverride] = useState<{
    text: string;
    verification: FactLockVerification;
  } | null>(null);

  useEffect(() => {
    const onConfigChanged = () => setAiConfig(readAiConfig());
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
  }, []);

  const handleSelectExtracted = (index: number) => {
    setSelectedIndex(index);
    setActionText(extractedBullets[index] ?? '');
    setAiOverride(null);
    setCopied(false);
  };

  const toggleTech = (skill: string) => {
    setSelectedTechs((prev) =>
      prev.includes(skill) ? prev.filter((item) => item !== skill) : [...prev, skill].slice(0, 4),
    );
    setAiOverride(null);
    setCopied(false);
  };

  const assembledBullet = useMemo(
    () => assembleXYZBullet(actionText, outcomeMetric, techDecision, selectedTechs),
    [actionText, outcomeMetric, techDecision, selectedTechs],
  );

  const displayedBullet = aiOverride?.text ?? assembledBullet;
  const fluffHits = useMemo(() => detectFluffWords(displayedBullet), [displayedBullet]);
  const wordCount = displayedBullet ? displayedBullet.split(/\s+/).filter(Boolean).length : 0;

  const hasX = actionText.trim().length > 0;
  const hasY = outcomeMetric.trim().length > 0;
  const hasZ = techDecision.trim().length > 0 || selectedTechs.length > 0;

  const handlePolishWithAi = async () => {
    if (!assembledBullet) return;
    const current = readAiConfig();
    if (!isAiReady(current)) {
      requestOpenAiSettings();
      return;
    }
    setIsPolishing(true);
    try {
      const res = await polishBulletWithAi(current, {
        draftBullet: assembledBullet,
        originalBullet: extractedBullets[selectedIndex] ?? actionText,
        candidate,
        targetSkill: topMissingSkill,
      });
      setAiOverride({ text: res.rewritten, verification: res.verification });
      toast.success(
        res.verification.verified
          ? 'Polished bullet · fact-locked with zero invented metrics'
          : 'Polished bullet — review unverified metrics below',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not polish bullet with AI');
    } finally {
      setIsPolishing(false);
    }
  };

  const handleCopy = async () => {
    if (!displayedBullet) return;
    try {
      await navigator.clipboard.writeText(displayedBullet);
      setCopied(true);
      toast.success('Rewritten bullet copied');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  return (
    <>
      {/* Modal Header */}
      <div
        className="px-6 py-5 border-b flex items-start justify-between gap-4"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="space-y-1.5 min-w-0">
          <Badge variant="accent">
            <FileEdit className="w-3 h-3" />
            <span>Fact-locked X-Y-Z bullet workbench</span>
          </Badge>
          <DialogTitle className="text-xl sm:text-2xl">
            Rewrite one resume bullet with zero fluff.
          </DialogTitle>
          <DialogDescription>
            We never invent metrics or embellish titles. Answer two factual questions to assemble a founder-readable
            Google X-Y-Z line.
          </DialogDescription>
        </div>

        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Close bullet workbench"
          >
            <X className="w-4 h-4" />
          </Button>
        </DialogClose>
      </div>

      {/* Scrollable Body */}
      <div
        className="p-6 space-y-6 max-h-[76vh] overflow-y-auto"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        {/* Step 0: Pick or paste an existing bullet */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-2 text-sm font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Badge variant="accent">X</Badge>
              <span>What you built or owned</span>
            </span>

            {extractedBullets.length > 0 ? (
              <Tabs
                ariaLabel="Bullet source mode"
                value={sourceMode}
                onChange={(val) => {
                  setSourceMode(val);
                  if (val === 'pick' && extractedBullets[selectedIndex]) {
                    setActionText(extractedBullets[selectedIndex]);
                  }
                }}
                options={[
                  { id: 'pick', label: 'From your CV', count: extractedBullets.length },
                  { id: 'paste', label: 'Paste any bullet' },
                ]}
              />
            ) : (
              <Badge variant="neutral">Paste any bullet</Badge>
            )}
          </div>

          {sourceMode === 'pick' && extractedBullets.length > 0 && (
            <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto pr-1">
              {extractedBullets.map((line, idx) => {
                const active = idx === selectedIndex && actionText === line;
                return (
                  <button
                    key={`${idx}-${line.slice(0, 24)}`}
                    type="button"
                    onClick={() => handleSelectExtracted(idx)}
                    className="text-left px-3.5 py-2.5 rounded-md border text-xs leading-relaxed transition-colors"
                    style={
                      active
                        ? {
                            borderColor: 'var(--accent)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--text-primary)',
                            fontWeight: 500,
                          }
                        : {
                            borderColor: 'var(--border-subtle)',
                            backgroundColor: 'var(--bg-recessed)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {line}
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            rows={2}
            value={actionText}
            onChange={(e) => {
              setActionText(e.target.value);
              setCopied(false);
            }}
            placeholder="e.g. Rebuilt the checkout webhook worker for enterprise billing"
            className="jp-input resize-none leading-relaxed"
          />
        </section>

        {/* Step 1: Question 1 — Concrete outcome or metric */}
        <section className="space-y-3 pt-5 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label
              htmlFor="xyz-outcome-input"
              className="inline-flex items-center gap-2 text-sm font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Badge variant="accent">Y</Badge>
              <span>What concrete outcome or metric moved?</span>
            </label>
            <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Only real numbers you can defend
            </span>
          </div>

          <input
            id="xyz-outcome-input"
            type="text"
            value={outcomeMetric}
            onChange={(e) => {
              setOutcomeMetric(e.target.value);
              setCopied(false);
            }}
            placeholder="e.g. cut p95 latency from 820ms to 190ms · served 12k monthly users"
            className="jp-input"
          />

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Examples of verifiable outcomes:{' '}
            <Badge className="mx-0.5">cut p95 latency from 820ms to 190ms</Badge>{' '}
            <Badge className="mx-0.5">served 12k monthly users</Badge>{' '}
            <Badge className="mx-0.5">reduced deploy time from 18m to 4m</Badge>
          </p>
        </section>

        {/* Step 2: Question 2 — Specific tech / architectural decision */}
        <section className="space-y-3 pt-5 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label
              htmlFor="xyz-method-input"
              className="inline-flex items-center gap-2 text-sm font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Badge variant="accent">Z</Badge>
              <span>What specific tech or architectural decision drove it?</span>
            </label>
            <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Pick up to 4 chips from your CV
            </span>
          </div>

          {candidate.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {candidate.skills.map((skill) => {
                const active = selectedTechs.includes(skill);
                return (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => toggleTech(skill)}
                    className="jp-chip transition-colors"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-ink)',
                            borderColor: 'var(--accent)',
                          }
                        : undefined
                    }
                  >
                    {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 opacity-60" />}
                    <span>{skill}</span>
                  </button>
                );
              })}
            </div>
          )}

          <input
            id="xyz-method-input"
            type="text"
            value={techDecision}
            onChange={(e) => {
              setTechDecision(e.target.value);
              setCopied(false);
            }}
            placeholder="e.g. introducing Redis read-through caching and composite PostgreSQL indexes"
            className="jp-input"
          />

          {topMissingSkill && (
            <p
              className="text-xs rounded-md border px-3.5 py-2.5 leading-snug"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-fg)',
              }}
            >
              Market note: your #1 gap right now is{' '}
              <strong className="font-semibold">{topMissingSkill}</strong> — only mention it here if you genuinely
              shipped production code with it.
            </p>
          )}
        </section>

        {/* Live X-Y-Z Assembled Preview */}
        <section
          className="p-5 rounded-md border space-y-4"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Assembled X-Y-Z bullet
              </span>
              <div className="flex items-center gap-1">
                <Badge variant={hasX ? 'ok' : 'neutral'}>X</Badge>
                <Badge variant={hasY ? 'ok' : 'neutral'}>Y</Badge>
                <Badge variant={hasZ ? 'ok' : 'neutral'}>Z</Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {aiOverride && (
                <button
                  type="button"
                  onClick={() => setAiOverride(null)}
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Revert X-Y-Z</span>
                </button>
              )}
              <button
                type="button"
                disabled={!assembledBullet || isPolishing}
                onClick={() => void handlePolishWithAi()}
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline disabled:opacity-45"
                style={{ color: 'var(--accent-text)' }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isPolishing
                    ? 'Polishing…'
                    : isAiReady(aiConfig)
                      ? 'Polish with AI'
                      : 'Polish with AI (Setup)'}
                </span>
              </button>
              <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
                {wordCount > 32 ? ' · aim for under 30' : ''}
              </span>
            </div>
          </div>

          <div
            className="p-4 rounded-md border min-h-[68px] flex items-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {displayedBullet ? (
              <p className="text-sm sm:text-[15px] leading-relaxed font-medium" style={{ color: 'var(--text-primary)' }}>
                {displayedBullet}
              </p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Pick a bullet or type what you built above to preview the assembled line.
              </p>
            )}
          </div>

          {aiOverride && !aiOverride.verification.verified && aiOverride.verification.ungroundedNumbers.length > 0 && (
            <div
              role="alert"
              className="p-3 rounded-md border text-xs flex items-start gap-2"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-fg)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Fact-Lock check flagged unverified numbers in AI rewrite ({aiOverride.verification.ungroundedNumbers.join(', ')}). Revert or confirm before copying.
              </span>
            </div>
          )}

          {/* AI Fluff Audit Strip */}
          {displayedBullet && (
            <div
              className="p-3.5 rounded-md border text-xs flex items-start gap-2.5"
              style={
                fluffHits.length > 0
                  ? {
                      backgroundColor: 'var(--warn-bg)',
                      borderColor: 'var(--warn-border)',
                      color: 'var(--warn-fg)',
                    }
                  : {
                      backgroundColor: 'var(--ok-bg)',
                      borderColor: 'var(--ok-border)',
                      color: 'var(--ok-fg)',
                    }
              }
            >
              {fluffHits.length > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      Banned AI fluff detected ({fluffHits.length}) — founders skim past these:
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {fluffHits.map((hit) => (
                        <span key={hit.word} className="font-medium">
                          “{hit.word}” → {hit.suggestion}
                        </span>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold">Clean signal — zero AI fluff detected.</span>
                    <span>Fact-locked to your exact inputs.</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--ok-fg)' }} />
              <span>Stays in your browser · zero server upload</span>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={onClose}>
                Done
              </Button>
              <Button variant="primary" size="sm" onClick={handleCopy} disabled={!displayedBullet}>
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Bullet copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy bullet</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </>
  );
};

export const BulletRewriteModal: React.FC<BulletRewriteModalProps> = ({
  isOpen,
  onClose,
  candidate,
  topMissingSkill,
}) => (
  <Dialog
    open={isOpen}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <DialogContent className="max-w-3xl">
      <BulletRewriteWorkbench
        key={`${candidate.parsedAt}-${topMissingSkill ?? ''}`}
        onClose={onClose}
        candidate={candidate}
        topMissingSkill={topMissingSkill}
      />
    </DialogContent>
  </Dialog>
);
