// Opt-in, Zero-Backend AI Provider & Deterministic Fact-Lock Verifier.
// Default mode is strictly 'off' (100% deterministic, 0 KB uploaded).
// Supported opt-in modes:
//   1. 'chrome-nano'   — Chrome Built-in Prompt API (100% on-device, 0 KB uploaded)
//   2. 'ollama'        — Local Ollama at http://localhost:11434 (100% local)
//   3. 'gemini'        — BYOK Google Gemini Flash (direct browser -> Google)
//   4. 'openai-compat' — BYOK Groq / OpenRouter / OpenAI-compatible (direct browser -> provider)

import type { CandidateResume } from '../types';
import type { PrepQuestion } from './interviewEngine';

export const AI_CONFIG_STORAGE_KEY = 'jobpilot_ai_config_v1';
export const AI_CONFIG_CHANGED_EVENT = 'jobpilot:ai-config-changed';
export const OPEN_AI_SETTINGS_EVENT = 'jobpilot:open-ai-settings';

export type AiProviderMode = 'off' | 'chrome-nano' | 'ollama' | 'gemini' | 'openai-compat';

export interface AiConfig {
  mode: AiProviderMode;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  mode: 'off',
  apiKey: '',
  baseUrl: 'http://localhost:11434',
  model: 'gemini-2.0-flash',
};

export interface AiPresetMeta {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
}

export const OPENAI_COMPAT_PRESETS: AiPresetMeta[] = [
  {
    id: 'groq',
    label: 'Groq (Fast free tier)',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
];

export function readAiConfig(): AiConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_AI_CONFIG };
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const mode: AiProviderMode =
      parsed.mode === 'chrome-nano' ||
      parsed.mode === 'ollama' ||
      parsed.mode === 'gemini' ||
      parsed.mode === 'openai-compat'
        ? parsed.mode
        : 'off';
    return {
      mode,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : DEFAULT_AI_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_AI_CONFIG.model,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function writeAiConfig(next: AiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    if (next.mode === 'off' && !next.apiKey.trim()) {
      localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    } else {
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(next));
    }
    window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGED_EVENT, { detail: next }));
  } catch {
    // ignore storage errors
  }
}

export function clearAiConfig(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGED_EVENT, { detail: DEFAULT_AI_CONFIG }));
  } catch {
    // ignore
  }
}

export function requestOpenAiSettings(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_AI_SETTINGS_EVENT));
}

export function isAiReady(config: AiConfig): boolean {
  if (config.mode === 'off') return false;
  if (config.mode === 'chrome-nano') return true;
  if (config.mode === 'ollama') return Boolean(config.baseUrl.trim() && config.model.trim());
  if (config.mode === 'gemini') return Boolean(config.apiKey.trim() && config.model.trim());
  if (config.mode === 'openai-compat') {
    return Boolean(config.apiKey.trim() && config.baseUrl.trim() && config.model.trim());
  }
  return false;
}

export function describeAiMode(config: AiConfig): {
  shortLabel: string;
  privacyNote: string;
  isLocalOnly: boolean;
} {
  switch (config.mode) {
    case 'chrome-nano':
      return {
        shortLabel: 'On-device AI',
        privacyNote: 'Runs locally inside Chrome (Gemini Nano) · 0 KB uploaded',
        isLocalOnly: true,
      };
    case 'ollama':
      return {
        shortLabel: 'Local Ollama',
        privacyNote: `Runs locally on ${config.baseUrl || 'localhost:11434'} · 0 KB leaves your machine`,
        isLocalOnly: true,
      };
    case 'gemini':
      return {
        shortLabel: 'Gemini BYOK',
        privacyNote: 'Direct browser -> Google Gemini API using your key · never touches JobPilot',
        isLocalOnly: false,
      };
    case 'openai-compat':
      return {
        shortLabel: 'BYOK API',
        privacyNote: `Direct browser -> ${config.baseUrl.replace(/^https?:\/\//i, '').split('/')[0] || 'provider'} using your key · never touches JobPilot`,
        isLocalOnly: false,
      };
    default:
      return {
        shortLabel: 'Off',
        privacyNote: 'Pure deterministic local engine · 0 KB uploaded',
        isLocalOnly: true,
      };
  }
}

// ============================================================================
// CHROME BUILT-IN PROMPT API DETECTION
// ============================================================================

interface ChromeLanguageModelSession {
  prompt: (input: string) => Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelApi {
  availability?: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  capabilities?: () => Promise<{ available?: 'readily' | 'after-download' | 'no' }>;
  create: (opts?: { systemPrompt?: string; temperature?: number }) => Promise<ChromeLanguageModelSession>;
}

function getChromeLanguageModelApi(): ChromeLanguageModelApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    LanguageModel?: ChromeLanguageModelApi;
    ai?: { languageModel?: ChromeLanguageModelApi };
  };
  if (w.LanguageModel && typeof w.LanguageModel.create === 'function') {
    return w.LanguageModel;
  }
  if (w.ai?.languageModel && typeof w.ai.languageModel.create === 'function') {
    return w.ai.languageModel;
  }
  return null;
}

export async function detectChromeNanoSupport(): Promise<'available' | 'downloadable' | 'unavailable'> {
  const api = getChromeLanguageModelApi();
  if (!api) return 'unavailable';
  try {
    if (typeof api.availability === 'function') {
      const status = await api.availability();
      if (status === 'available') return 'available';
      if (status === 'downloadable' || status === 'downloading') return 'downloadable';
      return 'unavailable';
    }
    if (typeof api.capabilities === 'function') {
      const cap = await api.capabilities();
      if (cap.available === 'readily') return 'available';
      if (cap.available === 'after-download') return 'downloadable';
    }
  } catch {
    return 'unavailable';
  }
  return 'unavailable';
}

// ============================================================================
// CORE COMPLETION ADAPTER (ZERO JOBPILOT SERVER)
// ============================================================================

function extractFirstJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

async function runTextCompletion(
  config: AiConfig,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  if (!isAiReady(config)) {
    throw new Error('AI assist is not configured yet. Open AI Assist settings to connect a local or BYOK model.');
  }

  if (config.mode === 'chrome-nano') {
    const api = getChromeLanguageModelApi();
    if (!api) {
      throw new Error('Chrome Built-in AI (Gemini Nano) is not available in this browser. Try Local Ollama or Gemini BYOK.');
    }
    const session = await api.create({ systemPrompt, temperature: 0.25 });
    try {
      return await session.prompt(userPrompt);
    } finally {
      session.destroy?.();
    }
  }

  if (config.mode === 'ollama') {
    const base = config.baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.model || 'llama3.2:3b',
        stream: false,
        format: 'json',
        options: { temperature: 0.2 },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(35_000),
    });
    if (!res.ok) {
      throw new Error(`Ollama returned HTTP ${res.status}. Make sure Ollama is running with OLLAMA_ORIGINS=* enabled.`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const text = data.message?.content ?? '';
    if (!text.trim()) throw new Error('Ollama returned an empty response.');
    return text;
  }

  if (config.mode === 'gemini') {
    const model = config.model.trim() || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        res.status === 400 || res.status === 401 || res.status === 403
          ? 'Gemini API key was rejected. Check your key in AI Assist settings.'
          : `Gemini returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`,
      );
    }
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!text.trim()) throw new Error('Gemini returned an empty response.');
    return text;
  }

  // OpenAI-compatible (Groq / OpenRouter / OpenAI)
  const base = config.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model.trim(),
      temperature: 0.25,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401 || res.status === 403
        ? 'API key was rejected by provider. Check your key and base URL in AI Assist settings.'
        : `Provider returned HTTP ${res.status}. Check model name and CORS support.`,
    );
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new Error('Provider returned an empty response.');
  return text;
}

async function runJsonCompletion<T>(
  config: AiConfig,
  systemPrompt: string,
  userPrompt: string,
): Promise<T> {
  const raw = await runTextCompletion(config, systemPrompt, userPrompt);
  const cleaned = extractFirstJsonObject(raw);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error('Model did not return valid JSON. Try again or pick a stronger model.');
  }
}

export async function testAiConnection(config: AiConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await runJsonCompletion<{ status?: string }>(
      config,
      'Return strictly valid JSON: {"status": "ok"}',
      'Ping test. Reply with {"status": "ok"}.',
    );
    if (res && typeof res === 'object') {
      return { ok: true, message: `Connected (${describeAiMode(config).shortLabel})` };
    }
    return { ok: true, message: 'Connected' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Connection failed',
    };
  }
}

// ============================================================================
// DETERMINISTIC FACT-LOCK & ANTI-SLOP VERIFIER
// ============================================================================

const BANNED_AI_SLOP_PATTERNS: { label: string; re: RegExp }[] = [
  { label: 'thrilled', re: /\bthrilled\b/i },
  { label: 'passionate about', re: /\bpassionate\s+about\b/i },
  { label: 'delve', re: /\bdelv(?:e|ed|ing|es)\b/i },
  { label: 'leverage', re: /\bleverag(?:e|ed|ing|es)\b/i },
  { label: 'synergy', re: /\bsynerg(?:y|ies|istic)\b/i },
  { label: 'fast-paced', re: /\bfast[\s-]paced\b/i },
  { label: 'cutting-edge', re: /\bcutting[\s-]edge\b/i },
  { label: 'game-changer', re: /\bgame[\s-]changer\b/i },
  { label: 'hope this email finds you well', re: /hope this (?:email|message|note) finds you well/i },
  { label: 'excited to apply', re: /\bexcited to apply\b/i },
  { label: 'rockstar', re: /\brockstar\b/i },
  { label: 'seamlessly', re: /\bseamlessly\b/i },
];

const METRIC_TOKEN_RE =
  /(?:\$\d[\d,.]*[kmb]?|₹\d[\d,.]*[kmb]?|\b\d+(?:\.\d+)?(?:\s?(?:%|x\b|ms\b|s\b|k\b|m\b|b\b|req\/s|rps|qps|lpa\b)|\+))/gi;

function extractMetricTokens(text: string): string[] {
  const matches = text.match(METRIC_TOKEN_RE) ?? [];
  return Array.from(new Set(matches.map((m) => m.replace(/\s+/g, '').toLowerCase())));
}

export interface FactLockVerification {
  verified: boolean;
  ungroundedNumbers: string[];
  slopHits: string[];
  wordCount: number;
}

/**
 * Verifies that AI-rewritten text neither invents new numeric metrics absent from the source facts
 * nor injects recognizable ChatGPT clichés.
 */
export function verifyFactLockedOutput(
  outputText: string,
  allowedSourceText: string,
): FactLockVerification {
  const sourceTokens = new Set(extractMetricTokens(allowedSourceText));
  const sourceRawLower = allowedSourceText.toLowerCase();
  const outputTokens = extractMetricTokens(outputText);

  const ungroundedNumbers: string[] = [];
  for (const tok of outputTokens) {
    // Allow trivial small counts like "10" / "15" minutes in a call ask if clearly time-chat related
    if (sourceTokens.has(tok)) continue;
    const digitsOnly = tok.replace(/[^0-9.]/g, '');
    if (digitsOnly && sourceRawLower.includes(digitsOnly)) continue;
    ungroundedNumbers.push(tok);
  }

  const slopHits: string[] = [];
  for (const rule of BANNED_AI_SLOP_PATTERNS) {
    if (rule.re.test(outputText)) {
      slopHits.push(rule.label);
    }
  }

  const wordCount = outputText.trim() ? outputText.trim().split(/\s+/).length : 0;

  return {
    verified: ungroundedNumbers.length === 0 && slopHits.length === 0,
    ungroundedNumbers,
    slopHits,
    wordCount,
  };
}

// ============================================================================
// HIGH-SIGNAL WORKFLOW 1: FACT-LOCKED OUTREACH POLISHER
// ============================================================================

export async function polishOutreachDraftWithAi(
  config: AiConfig,
  params: {
    subject: string;
    body: string;
    candidate: CandidateResume | null;
    isInternshipInquiry?: boolean;
  },
): Promise<{
  subject: string;
  body: string;
  verification: FactLockVerification;
}> {
  const systemPrompt = [
    'You are an engineering founder helping a developer tighten a cold outreach note.',
    'STRICT RULES:',
    '1. NEVER invent metrics, numbers, years of experience, companies, skills, or links that are not in the draft or candidate facts.',
    '2. Keep the body under 90 words, plain text, mobile-readable, zero bullet walls.',
    '3. Preserve the exact sign-off name or [Your name] placeholder and any real URLs.',
    '4. NEVER use AI clichés: thrilled, passionate about, delve, leverage, synergy, fast-paced, cutting-edge, game-changer, hope this email finds you well, excited to apply, rockstar, seamlessly.',
    '5. Return strictly valid JSON: {"subject": string, "body": string}.',
  ].join('\n');

  const candidateFacts = params.candidate
    ? [
        `Candidate skills: ${params.candidate.skills.slice(0, 12).join(', ')}`,
        params.candidate.metricSnippets.length > 0
          ? `Verified CV highlights:\n- ${params.candidate.metricSnippets.slice(0, 3).join('\n- ')}`
          : '',
        params.candidate.githubUrl ? `GitHub: ${params.candidate.githubUrl}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : 'No full CV loaded — rely strictly on the existing draft text.';

  const userPrompt = [
    params.isInternshipInquiry
      ? 'Tighten this direct internship inquiry so it reads like a real builder writing to a founder.'
      : 'Tighten this cold outreach note so it reads like a sharp engineer writing directly to a hiring manager.',
    `Current subject: ${params.subject}`,
    `Current body:\n${params.body}`,
    `Allowed source facts (do NOT invent anything outside these):\n${candidateFacts}`,
  ].join('\n\n');

  const result = await runJsonCompletion<{ subject?: string; body?: string }>(
    config,
    systemPrompt,
    userPrompt,
  );

  const nextSubject = (result.subject ?? params.subject).trim() || params.subject;
  const nextBody = (result.body ?? params.body).trim() || params.body;
  const allowedSource = `${params.subject}\n${params.body}\n${params.candidate?.rawText ?? ''}`;
  const verification = verifyFactLockedOutput(`${nextSubject}\n${nextBody}`, allowedSource);

  return {
    subject: nextSubject,
    body: nextBody,
    verification,
  };
}

// ============================================================================
// HIGH-SIGNAL WORKFLOW 2: FACT-LOCKED BULLET POLISHER
// ============================================================================

export async function polishBulletWithAi(
  config: AiConfig,
  params: {
    draftBullet: string;
    originalBullet: string;
    candidate: CandidateResume;
    targetSkill?: string;
  },
): Promise<{
  rewritten: string;
  verification: FactLockVerification;
}> {
  const systemPrompt = [
    'You are a staff software engineer tightening a single resume bullet.',
    'STRICT RULES:',
    '1. Output ONE concise, high-impact resume bullet (18 to 32 words, single sentence, no leading bullet symbol).',
    '2. NEVER invent metrics, percentages, user counts, tools, or outcomes not present in the source bullet or CV.',
    '3. Avoid fluff words (delve, leveraged, spearheaded, synergy, passionate, orchestrated, utilized, robust, seamless, cutting-edge).',
    '4. Return strictly valid JSON: {"rewritten": string}.',
  ].join('\n');

  const userPrompt = [
    `Original bullet: ${params.originalBullet}`,
    `Current draft: ${params.draftBullet}`,
    params.targetSkill ? `Context skill (include ONLY if genuinely in the source bullet/CV): ${params.targetSkill}` : '',
    `Candidate verified skills: ${params.candidate.skills.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const result = await runJsonCompletion<{ rewritten?: string }>(
    config,
    systemPrompt,
    userPrompt,
  );

  const rewritten = (result.rewritten ?? '').replace(/^[\s•\-–—*]+/, '').trim();
  if (!rewritten) {
    throw new Error('Model returned an empty bullet.');
  }

  const allowedSource = `${params.originalBullet}\n${params.draftBullet}\n${params.candidate.rawText}`;
  const verification = verifyFactLockedOutput(rewritten, allowedSource);
  return { rewritten, verification };
}

// ============================================================================
// HIGH-SIGNAL WORKFLOW 3: RUBRIC-GROUNDED INTERVIEW ANSWER CRITIQUE
// ============================================================================

export interface InterviewCritiqueResult {
  verdict: 'Strong' | 'Close — tighten gaps' | 'Needs more depth';
  hitSignals: string[];
  missedSignals: string[];
  strongerOpening: string;
}

export async function critiqueInterviewAnswerWithAi(
  config: AiConfig,
  params: {
    question: PrepQuestion;
    userAnswer: string;
    companyName: string;
  },
): Promise<InterviewCritiqueResult> {
  const systemPrompt = [
    'You are a senior startup engineering interviewer grading a candidate practice answer strictly against the provided 3-point rubric.',
    'Be direct, concrete, and brief. Do not flatter.',
    'Return strictly valid JSON matching:',
    '{"verdict": "Strong" | "Close — tighten gaps" | "Needs more depth", "hitSignals": string[], "missedSignals": string[], "strongerOpening": string}',
  ].join('\n');

  const userPrompt = [
    `Company: ${params.companyName}`,
    `Skill: ${params.question.skill} (${params.question.difficulty})`,
    `Question: ${params.question.prompt}`,
    `What interviewers test: ${params.question.whatTheyTest}`,
    `Rubric points:\n- ${params.question.strongAnswerPoints.join('\n- ')}`,
    `Red flag to avoid: ${params.question.redFlag}`,
    `Candidate's practice answer:\n${params.userAnswer.trim()}`,
  ].join('\n\n');

  const result = await runJsonCompletion<Partial<InterviewCritiqueResult>>(
    config,
    systemPrompt,
    userPrompt,
  );

  const verdict: InterviewCritiqueResult['verdict'] =
    result.verdict === 'Strong' || result.verdict === 'Close — tighten gaps'
      ? result.verdict
      : 'Needs more depth';

  return {
    verdict,
    hitSignals: Array.isArray(result.hitSignals)
      ? result.hitSignals.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 4)
      : [],
    missedSignals: Array.isArray(result.missedSignals)
      ? result.missedSignals.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 4)
      : [],
    strongerOpening:
      typeof result.strongerOpening === 'string' ? result.strongerOpening.trim() : '',
  };
}
