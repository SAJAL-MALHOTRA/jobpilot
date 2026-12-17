import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  clearAiConfig,
  DEFAULT_AI_CONFIG,
  describeAiMode,
  detectChromeNanoSupport,
  OPENAI_COMPAT_PRESETS,
  readAiConfig,
  testAiConnection,
  writeAiConfig,
  type AiConfig,
  type AiProviderMode,
} from '../lib/aiProvider';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui';
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export interface AiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MODE_OPTIONS: {
  id: AiProviderMode;
  title: string;
  subtitle: string;
  tag: string;
}[] = [
  {
    id: 'off',
    title: 'Off (Deterministic default)',
    subtitle: 'Zero AI calls. Pure local regex, exact skill overlap, and fact-locked templates.',
    tag: '0 KB uploaded',
  },
  {
    id: 'chrome-nano',
    title: 'Chrome Built-in AI (Gemini Nano)',
    subtitle: 'Runs on-device inside desktop Chrome with no API key required.',
    tag: 'On-device',
  },
  {
    id: 'ollama',
    title: 'Local Ollama',
    subtitle: 'Connect to your own model running on localhost (e.g. llama3.2:3b, qwen2.5:3b).',
    tag: 'Local only',
  },
  {
    id: 'gemini',
    title: 'Google Gemini Flash (BYOK)',
    subtitle: 'Paste your own free-tier Gemini API key. Calls Google directly from your browser.',
    tag: 'Direct BYOK',
  },
  {
    id: 'openai-compat',
    title: 'Groq / OpenRouter / OpenAI (BYOK)',
    subtitle: 'Any OpenAI-compatible chat completions endpoint with your own key.',
    tag: 'Direct BYOK',
  },
];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({ isOpen, onClose }) => {
  const [draft, setDraft] = useState<AiConfig>(() => readAiConfig());
  const [nanoStatus, setNanoStatus] = useState<'checking' | 'available' | 'downloadable' | 'unavailable'>('checking');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void detectChromeNanoSupport().then((status) => {
      if (active) setNanoStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleSelectMode = (mode: AiProviderMode) => {
    setTestResult(null);
    setDraft((prev) => {
      if (mode === 'ollama') {
        return {
          ...prev,
          mode,
          baseUrl: prev.baseUrl.includes('localhost') || prev.baseUrl.includes('127.0.0.1')
            ? prev.baseUrl
            : 'http://localhost:11434',
          model: prev.model.startsWith('gemini-') || prev.model.startsWith('gpt-')
            ? 'llama3.2:3b'
            : prev.model || 'llama3.2:3b',
        };
      }
      if (mode === 'gemini') {
        return {
          ...prev,
          mode,
          model: prev.model.startsWith('gemini-') ? prev.model : 'gemini-2.0-flash',
        };
      }
      if (mode === 'openai-compat') {
        const preset = OPENAI_COMPAT_PRESETS[0];
        return {
          ...prev,
          mode,
          baseUrl: prev.baseUrl.startsWith('https://') ? prev.baseUrl : preset.baseUrl,
          model: prev.model.startsWith('gemini-') ? preset.defaultModel : prev.model || preset.defaultModel,
        };
      }
      return { ...prev, mode };
    });
  };

  const handleSave = () => {
    writeAiConfig(draft);
    const meta = describeAiMode(draft);
    toast.success(
      draft.mode === 'off'
        ? 'AI Assist turned off — back to pure deterministic mode'
        : `Saved AI Assist (${meta.shortLabel})`,
    );
    onClose();
  };

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testAiConnection(draft);
      setTestResult(res);
    } finally {
      setIsTesting(false);
    }
  };

  const handleDisableAndWipe = () => {
    clearAiConfig();
    setDraft({ ...DEFAULT_AI_CONFIG });
    setTestResult(null);
    toast.success('Cleared AI settings and API key from this browser');
  };

  const privacy = describeAiMode(draft);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[90vh] flex flex-col overflow-hidden p-0">
        <div
          className="px-5 py-4 border-b flex items-start justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-1">
            <DialogTitle className="font-editorial text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <span>AI Assist (Optional)</span>
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Deterministic matching always stays the core. Opt in to polish cold pitches, tighten bullets with fact-locking, and critique interview answers.
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="sm" aria-label="Close AI Assist settings" className="!px-2">
              <X className="w-4 h-4" />
            </Button>
          </DialogClose>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1 min-h-0">
          {/* Honest Privacy Indicator */}
          <div
            className="px-3.5 py-2.5 rounded-md border flex items-start gap-2.5 text-xs"
            style={{
              backgroundColor: privacy.isLocalOnly ? 'var(--ok-bg)' : 'var(--bg-recessed)',
              borderColor: privacy.isLocalOnly ? 'var(--ok-border)' : 'var(--border-subtle)',
              color: privacy.isLocalOnly ? 'var(--ok-fg)' : 'var(--text-secondary)',
            }}
          >
            {privacy.isLocalOnly ? (
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-text)' }} />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold" style={{ color: privacy.isLocalOnly ? 'var(--ok-fg)' : 'var(--text-primary)' }}>
                {privacy.privacyNote}
              </div>
              <p className="opacity-90">
                Every AI pitch or bullet rewrite passes a local Fact-Lock check that flags invented metrics and AI clichés before you send.
              </p>
            </div>
          </div>

          {/* Provider Radio Selection */}
          <div className="space-y-2" role="radiogroup" aria-label="Choose AI provider mode">
            {MODE_OPTIONS.map((opt) => {
              const selected = draft.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectMode(opt.id)}
                  className="w-full text-left px-3.5 py-3 rounded-lg border transition-colors hover:bg-[var(--bg-hover)] space-y-1"
                  style={{
                    backgroundColor: selected ? 'var(--bg-surface)' : 'var(--bg-recessed)',
                    borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {opt.title}
                    </span>
                    <span
                      className="font-mono-data text-xs shrink-0"
                      style={{ color: selected ? 'var(--accent-text)' : 'var(--text-muted)' }}
                    >
                      {opt.id === 'chrome-nano' && nanoStatus !== 'checking'
                        ? nanoStatus === 'available'
                          ? 'Ready'
                          : nanoStatus === 'downloadable'
                            ? 'Downloadable'
                            : 'Unavailable'
                        : opt.tag}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {opt.subtitle}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Mode-specific configuration fields */}
          {draft.mode === 'chrome-nano' && (
            <div
              className="px-3.5 py-3 rounded-md border text-xs space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <div className="font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                <Cpu className="w-3.5 h-3.5" />
                <span>
                  Browser status:{' '}
                  {nanoStatus === 'available'
                    ? 'Gemini Nano ready on-device'
                    : nanoStatus === 'downloadable'
                      ? 'Supported — Chrome will download the model locally on first use'
                      : 'Not detected in this browser (requires desktop Chrome with Prompt API enabled)'}
                </span>
              </div>
              {nanoStatus === 'unavailable' && (
                <p>
                  You can use <strong>Local Ollama</strong> (still 0 KB uploaded) or a free <strong>Gemini Flash</strong> key instead.
                </p>
              )}
            </div>
          )}

          {draft.mode === 'ollama' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ai-ollama-url" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Ollama base URL
                </label>
                <input
                  id="ai-ollama-url"
                  type="url"
                  value={draft.baseUrl}
                  onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                  placeholder="http://localhost:11434"
                  className="jp-input text-xs font-mono-data"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ai-ollama-model" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Model name
                </label>
                <input
                  id="ai-ollama-model"
                  type="text"
                  value={draft.model}
                  onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                  placeholder="llama3.2:3b"
                  className="jp-input text-xs font-mono-data"
                />
              </div>
              <p className="sm:col-span-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Start Ollama with <code className="font-mono-data">OLLAMA_ORIGINS=* ollama serve</code> so your browser tab can talk directly to localhost.
              </p>
            </div>
          )}

          {draft.mode === 'gemini' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7 space-y-1">
                  <label htmlFor="ai-gemini-key" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Gemini API key (stored locally only)
                  </label>
                  <input
                    id="ai-gemini-key"
                    type="password"
                    value={draft.apiKey}
                    onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                    placeholder="AIza…"
                    autoComplete="off"
                    className="jp-input text-xs font-mono-data"
                  />
                </div>
                <div className="sm:col-span-5 space-y-1">
                  <label htmlFor="ai-gemini-model" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Model
                  </label>
                  <select
                    id="ai-gemini-model"
                    value={draft.model}
                    onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                    className="jp-input text-xs font-mono-data"
                  >
                    <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                    <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                  </select>
                </div>
              </div>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-text)' }}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Get a free-tier key from Google AI Studio</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {draft.mode === 'openai-compat' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Quick preset:</span>
                {OPENAI_COMPAT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        baseUrl: preset.baseUrl,
                        model: preset.defaultModel,
                      }))
                    }
                    className="px-2.5 py-1 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: draft.baseUrl === preset.baseUrl ? 'var(--accent)' : 'var(--border-subtle)',
                      color: draft.baseUrl === preset.baseUrl ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ai-compat-url" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Base URL
                  </label>
                  <input
                    id="ai-compat-url"
                    type="url"
                    value={draft.baseUrl}
                    onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                    placeholder="https://api.groq.com/openai/v1"
                    className="jp-input text-xs font-mono-data"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ai-compat-model" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Model
                  </label>
                  <input
                    id="ai-compat-model"
                    type="text"
                    value={draft.model}
                    onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                    placeholder="llama-3.3-70b-versatile"
                    className="jp-input text-xs font-mono-data"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="ai-compat-key" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    API key (stored locally only)
                  </label>
                  <input
                    id="ai-compat-key"
                    type="password"
                    value={draft.apiKey}
                    onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                    placeholder="gsk_… or sk-…"
                    autoComplete="off"
                    className="jp-input text-xs font-mono-data"
                  />
                </div>
              </div>
            </div>
          )}

          {testResult && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2"
              style={{
                backgroundColor: testResult.ok ? 'var(--ok-bg)' : 'var(--danger-bg)',
                borderColor: testResult.ok ? 'var(--ok-border)' : 'var(--danger-border)',
                color: testResult.ok ? 'var(--ok-fg)' : 'var(--danger-fg)',
              }}
            >
              {testResult.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        <div
          className="px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2">
            {draft.mode !== 'off' && (
              <Button variant="secondary" size="sm" onClick={() => void handleTest()} disabled={isTesting}>
                <span>{isTesting ? 'Testing…' : 'Test connection'}</span>
              </Button>
            )}
            {(draft.apiKey || draft.mode !== 'off') && (
              <Button variant="ghost" size="sm" onClick={handleDisableAndWipe}>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Wipe key</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave}>
              Save settings
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
