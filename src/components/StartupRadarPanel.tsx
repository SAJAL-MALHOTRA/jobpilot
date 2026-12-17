import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Plus,
  Radar,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  fetchShowHnStartups,
  fetchYcHiringStartups,
  type RadarStartup,
} from '../lib/startupRadar';

type RadarSource = 'yc_hiring' | 'show_hn';

export interface StartupRadarPanelProps {
  existingDomains: Set<string>;
  onSaveStartup: (item: RadarStartup) => void;
  onClose: () => void;
}

const radarCache: Partial<Record<RadarSource, RadarStartup[]>> = {};

export const StartupRadarPanel: React.FC<StartupRadarPanelProps> = ({
  existingDomains,
  onSaveStartup,
  onClose,
}) => {
  const [source, setSource] = useState<RadarSource>('yc_hiring');
  const [items, setItems] = useState<RadarStartup[]>(() => radarCache.yc_hiring ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(() => !radarCache.yc_hiring);
  const [error, setError] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const requestSeqRef = useRef(0);

  const runFetch = useCallback(async (target: RadarSource, forceRefresh = false) => {
    const reqId = requestSeqRef.current + 1;
    requestSeqRef.current = reqId;

    const cached = radarCache[target];
    if (!forceRefresh && cached && cached.length > 0) {
      setItems(cached);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const fetched =
        target === 'yc_hiring'
          ? await fetchYcHiringStartups(40)
          : await fetchShowHnStartups(25);
      radarCache[target] = fetched;
      if (requestSeqRef.current !== reqId) return;
      setItems(fetched);
    } catch (err) {
      if (requestSeqRef.current !== reqId) return;
      setItems(radarCache[target] ?? []);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load public startup feed. Check your network and retry.',
      );
    } finally {
      if (requestSeqRef.current === reqId) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (radarCache.yc_hiring && radarCache.yc_hiring.length > 0) return;
    const reqId = requestSeqRef.current + 1;
    requestSeqRef.current = reqId;
    let active = true;

    fetchYcHiringStartups(40)
      .then((fetched) => {
        radarCache.yc_hiring = fetched;
        if (!active || requestSeqRef.current !== reqId) return;
        setItems(fetched);
        setError(null);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active || requestSeqRef.current !== reqId) return;
        setItems(radarCache.yc_hiring ?? []);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load public startup feed. Check your network and retry.',
        );
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSelectSource = (next: RadarSource) => {
    setSource(next);
    void runFetch(next, false);
  };

  const filteredItems = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.companyName} ${item.domain} ${item.tagline} ${item.niche ?? ''} ${item.batchOrDate ?? ''} ${item.location ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [filterQuery, items]);

  return (
    <section
      aria-label="Discover pre-job-board startups"
      className="px-4 py-3.5 rounded-md border space-y-3"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <div className="flex items-center gap-1.5">
            <Radar className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Startup Radar · Pre-job-board discovery
            </h3>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Find freshly funded YC teams and brand-new Show HN launches before they post to public job boards.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 min-h-11 sm:min-h-8 hover:underline"
          style={{ color: 'var(--text-muted)' }}
          aria-label="Close Startup Radar"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </button>
      </div>

      {/* Source Tabs + Keyword Filter + Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          className="inline-flex items-center gap-1.5"
          role="tablist"
          aria-label="Startup radar sources"
        >
          <button
            type="button"
            role="tab"
            aria-selected={source === 'yc_hiring'}
            onClick={() => handleSelectSource('yc_hiring')}
            className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors"
            style={{
              backgroundColor: source === 'yc_hiring' ? 'var(--bg-surface)' : 'transparent',
              borderColor: source === 'yc_hiring' ? 'var(--accent)' : 'var(--border-subtle)',
              color: source === 'yc_hiring' ? 'var(--accent-text)' : 'var(--text-secondary)',
              fontWeight: source === 'yc_hiring' ? 600 : 400,
            }}
          >
            YC Hiring (recent)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={source === 'show_hn'}
            onClick={() => handleSelectSource('show_hn')}
            className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors"
            style={{
              backgroundColor: source === 'show_hn' ? 'var(--bg-surface)' : 'transparent',
              borderColor: source === 'show_hn' ? 'var(--accent)' : 'var(--border-subtle)',
              color: source === 'show_hn' ? 'var(--accent-text)' : 'var(--text-secondary)',
              fontWeight: source === 'show_hn' ? 600 : 400,
            }}
          >
            Show HN (new launches)
          </button>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:max-w-sm sm:justify-end">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter keyword, batch, domain…"
              aria-label="Filter discovered startups"
              className="jp-input pl-8 py-1.5 min-h-11 sm:min-h-8 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void runFetch(source, true)}
            className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] shrink-0 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Loading / Error / Results */}
      {isLoading ? (
        <div
          className="border-y py-4 space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
          aria-busy="true"
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {source === 'yc_hiring'
              ? 'Loading recent YC companies hiring…'
              : 'Loading latest Show HN product launches…'}
          </p>
          <div className="space-y-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-11 rounded-md border animate-pulse"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              />
            ))}
          </div>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--warn-fg)',
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void runFetch(source, true)}
            className="font-medium hover:underline"
            style={{ color: 'var(--accent-text)' }}
          >
            Retry
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div
          className="border-y py-5 text-center text-xs"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          {filterQuery.trim()
            ? 'No discovered startups match that keyword.'
            : 'No startups returned from this feed right now.'}
        </div>
      ) : (
        <ul
          className="divide-y border-y max-h-80 overflow-y-auto"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {filteredItems.map((item) => {
            const isSaved = existingDomains.has(item.domain);
            return (
              <li
                key={item.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.companyName}
                    </span>
                    <a
                      href={item.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-mono-data hover:underline"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      <span>{item.domain}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {item.batchOrDate && (
                      <span
                        className="font-mono-data"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        · {item.batchOrDate}
                      </span>
                    )}
                    {item.teamSize && (
                      <span
                        className="font-mono-data"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        · {item.teamSize} people
                      </span>
                    )}
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{item.source === 'yc_hiring' ? 'YC' : 'HN'}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                  <p
                    className="line-clamp-2 leading-snug"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {item.tagline}
                  </p>
                  {(item.niche || item.location) && (
                    <div className="truncate" style={{ color: 'var(--text-muted)' }}>
                      {[item.niche, item.location].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex items-center">
                  {isSaved ? (
                    <span
                      className="inline-flex items-center gap-1 min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--ok-fg)',
                      }}
                    >
                      <span>Saved ✓</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSaveStartup(item)}
                      className="inline-flex items-center gap-1 min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save lead</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Fetched directly from public YC-OSS &amp; HN Algolia feeds in your browser · Saving adds to your local leads list.
      </p>
    </section>
  );
};
