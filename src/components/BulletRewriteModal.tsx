import React, { useEffect, useMemo, useState } from 'react';
import type { CandidateResume } from '../types';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Plus,
  ShieldCheck,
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSelectExtracted = (index: number) => {
    setSelectedIndex(index);
    setActionText(extractedBullets[index] ?? '');
    setCopied(false);
  };

  const toggleTech = (skill: string) => {
    setSelectedTechs((prev) =>
      prev.includes(skill) ? prev.filter((item) => item !== skill) : [...prev, skill].slice(0, 4),
    );
    setCopied(false);
  };

  const assembledBullet = useMemo(
    () => assembleXYZBullet(actionText, outcomeMetric, techDecision, selectedTechs),
    [actionText, outcomeMetric, techDecision, selectedTechs],
  );

  const fluffHits = useMemo(() => detectFluffWords(assembledBullet), [assembledBullet]);
  const wordCount = assembledBullet ? assembledBullet.split(/\s+/).filter(Boolean).length : 0;

  const hasX = actionText.trim().length > 0;
  const hasY = outcomeMetric.trim().length > 0;
  const hasZ = techDecision.trim().length > 0 || selectedTechs.length > 0;

  const handleCopy = async () => {
    if (!assembledBullet) return;
    try {
      await navigator.clipboard.writeText(assembledBullet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked in non-secure context
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bullet-workbench-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl my-auto rounded-3xl bg-white border border-slate-200/80 shadow-2xl overflow-hidden animate-paper-reveal">
        {/* Modal Header */}
        <div className="px-6 sm:px-8 py-6 bg-white border-b border-slate-200/80 flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
              <FileEdit className="w-3.5 h-3.5" />
              <span>Fact-locked X-Y-Z bullet workbench</span>
            </div>
            <h2
              id="bullet-workbench-title"
              className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 leading-tight"
            >
              Rewrite one resume bullet with zero fluff.
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              We never invent metrics or embellish titles. Answer two factual questions to assemble a founder-readable
              Google X-Y-Z line.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
            aria-label="Close bullet workbench"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 sm:p-8 space-y-6 max-h-[78vh] overflow-y-auto bg-white">
          {/* Step 0: Pick or paste an existing bullet */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">
                  X
                </span>
                <span>What you built or owned</span>
              </span>

              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('pick');
                    if (extractedBullets[selectedIndex]) {
                      setActionText(extractedBullets[selectedIndex]);
                    }
                  }}
                  disabled={extractedBullets.length === 0}
                  className={`px-3 py-1 rounded-lg font-medium transition-all ${
                    sourceMode === 'pick'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 disabled:opacity-40'
                  }`}
                >
                  From your CV ({extractedBullets.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('paste')}
                  className={`px-3 py-1 rounded-lg font-medium transition-all ${
                    sourceMode === 'paste'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Paste any bullet
                </button>
              </div>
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
                      className={`text-left px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed transition-all ${
                        active
                          ? 'border-blue-300 bg-blue-50/70 text-slate-900 font-medium'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                      }`}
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
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 outline-none resize-none leading-relaxed transition-all"
            />
          </section>

          {/* Step 1: Question 1 — Concrete outcome or metric */}
          <section className="space-y-3 pt-5 border-t border-slate-200/80">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="xyz-outcome-input"
                className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"
              >
                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">
                  Y
                </span>
                <span>What concrete outcome or metric moved?</span>
              </label>
              <span className="text-xs text-slate-400">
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
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all"
            />

            <p className="text-xs text-slate-500 leading-relaxed">
              Examples of verifiable outcomes:{' '}
              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                cut p95 latency from 820ms to 190ms
              </span>
              ,{' '}
              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                served 12k monthly users
              </span>
              ,{' '}
              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                reduced deploy time from 18m to 4m
              </span>
              .
            </p>
          </section>

          {/* Step 2: Question 2 — Specific tech / architectural decision */}
          <section className="space-y-3 pt-5 border-t border-slate-200/80">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="xyz-method-input"
                className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"
              >
                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">
                  Z
                </span>
                <span>What specific tech or architectural decision drove it?</span>
              </label>
              <span className="text-xs text-slate-400">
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
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-700 hover:bg-blue-50/50'
                      }`}
                    >
                      {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 text-slate-400" />}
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
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all"
            />

            {topMissingSkill && (
              <p className="text-xs text-slate-600 bg-amber-50/70 border border-amber-200/70 rounded-xl px-3.5 py-2.5 leading-snug">
                Market note: your #1 gap right now is{' '}
                <strong className="text-amber-800 font-semibold">{topMissingSkill}</strong> — only mention it here if
                you genuinely shipped production code with it.
              </p>
            )}
          </section>

          {/* Live X-Y-Z Assembled Preview */}
          <section className="p-5 sm:p-6 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-semibold text-slate-900">
                  Assembled X-Y-Z bullet
                </span>
                <div className="flex items-center gap-1 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      hasX
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    X
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      hasY
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    Y
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      hasZ
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    Z
                  </span>
                </div>
              </div>

              <span className="text-xs text-slate-500 tabular-nums">
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
                {wordCount > 32 ? ' · aim for under 30' : ''}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white border border-slate-200/80 min-h-[68px] flex items-center shadow-xs">
              {assembledBullet ? (
                <p className="text-sm sm:text-[15px] text-slate-900 leading-relaxed font-medium">
                  {assembledBullet}
                </p>
              ) : (
                <p className="text-xs text-slate-400">
                  Pick a bullet or type what you built above to preview the assembled line.
                </p>
              )}
            </div>

            {/* AI Fluff Audit Strip */}
            {assembledBullet && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  fluffHits.length > 0
                    ? 'bg-amber-50 border-amber-200/80 text-amber-800'
                    : 'bg-emerald-50 border-emerald-200/70 text-emerald-700'
                }`}
              >
                {fluffHits.length > 0 ? (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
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
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold">Clean signal — zero AI fluff detected.</span>
                      <span className="text-emerald-700/80">
                        Fact-locked to your exact inputs.
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Stays in your browser · zero server upload</span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!assembledBullet}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
                >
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
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export const BulletRewriteModal: React.FC<BulletRewriteModalProps> = ({
  isOpen,
  onClose,
  candidate,
  topMissingSkill,
}) => {
  if (!isOpen) return null;

  return (
    <BulletRewriteWorkbench
      key={`${candidate.parsedAt}-${topMissingSkill ?? ''}`}
      onClose={onClose}
      candidate={candidate}
      topMissingSkill={topMissingSkill}
    />
  );
};
