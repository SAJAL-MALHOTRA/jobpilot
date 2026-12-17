import type {
  ContactConfidence,
  ContactEmailSource,
  StartupLead,
  StartupLeadAtsProvider,
  StartupLeadCheckStatus,
  StartupLeadContact,
  StartupLeadOpening,
  StartupLeadStore,
} from '../types';
import { readXlsxWorkbook } from './xlsxLite';

export const STARTUP_LEAD_STORE_KEY = 'jobpilot_v3_startup_leads';
export const STARTUP_LEAD_STORE_VERSION = 1;

export type TeamSizeBucket = '1-10' | '11-50' | '51-200' | '200+' | 'unknown';

const VALID_ATS_PROVIDERS = new Set<StartupLeadAtsProvider>(['greenhouse', 'lever', 'ashby']);
const VALID_CHECK_STATUSES = new Set<StartupLeadCheckStatus>(['ok', 'not_found', 'error']);
const VALID_CONTACT_SOURCES = new Set<ContactEmailSource>(['verified', 'guessed', 'manual', 'unknown']);
const VALID_CONTACT_CONFIDENCES = new Set<ContactConfidence>(['high', 'low', 'n/a', 'unknown']);

/**
 * Classifies free-form team-size strings (`1-10`, `11-50`, `25`, `51-200`, `500+`) into practical filter buckets.
 */
export function getTeamSizeBucket(teamSize?: string): TeamSizeBucket {
  if (!teamSize || !teamSize.trim()) return 'unknown';
  const nums = teamSize.match(/\d+/g)?.map(Number).filter((n) => !Number.isNaN(n)) ?? [];
  if (nums.length === 0) return 'unknown';
  const upper = nums.length >= 2 ? Math.max(nums[0], nums[1]) : nums[0];
  if (upper <= 10) return '1-10';
  if (upper <= 50) return '11-50';
  if (upper <= 200) return '51-200';
  return '200+';
}

const VALID_HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const YMD_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.replace(/[\r\n]+/g, ' ').trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

/**
 * Matches upstream `wfscrape/export.py:bare_domain`:
 * bare host, lowercased, no scheme, no `www.`, no path, no trailing dot.
 */
export function normalizeCompanyDomain(raw: unknown): string {
  const text = cleanCell(raw);
  if (!text) return '';
  if (/^(?:javascript|data|mailto|tel|file):/i.test(text)) return '';

  const withScheme = text.includes('://') ? text : `https://${text.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    let host = parsed.hostname.trim().toLowerCase().replace(/\.+$/, '');
    if (host.startsWith('www.')) {
      host = host.slice(4);
    }
    if (!host || !VALID_HOSTNAME_RE.test(host)) return '';
    return host;
  } catch {
    return '';
  }
}

export function normalizeSafeHttpUrl(raw: unknown): string | undefined {
  const text = cleanCell(raw);
  if (!text) return undefined;
  if (/^(?:javascript|data|mailto|tel|file):/i.test(text)) return undefined;
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    if (!parsed.hostname.includes('.')) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function normalizeDatePart(raw: unknown): string | undefined {
  const text = cleanCell(raw);
  if (!text) return undefined;
  const ymd = text.match(YMD_DATE_RE);
  if (ymd) return ymd[0];
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().slice(0, 10);
}

export function createStartupLeadId(normalizedDomain: string): string {
  const slug = normalizedDomain.replace(/[^a-z0-9.-]/g, '').slice(0, 48);
  return `lead_${slug}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, quoted fields, embedded commas/newlines, and escaped quotes (`""`).
 */
export function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export interface StartupLeadImportDuplicate {
  rowNumber: number;
  companyName: string;
  domain: string;
  reason: 'existing' | 'in_file';
}

export interface StartupLeadImportInvalid {
  rowNumber: number;
  summary: string;
  reason: string;
}

export type StartupLeadImportFormat = 'csv' | 'tsv' | 'json' | 'jsonl' | 'xlsx';

export interface StartupLeadImportPreview {
  format: StartupLeadImportFormat;
  fileName: string;
  totalRows: number;
  valid: StartupLead[];
  duplicates: StartupLeadImportDuplicate[];
  invalid: StartupLeadImportInvalid[];
  fatalError?: string;
}

const KNOWN_UPSTREAM_KEYS = new Set([
  'company_name',
  'website',
  'domain',
  'team_size',
  'niche',
  'wellfound_profile_url',
  'date_scraped',
  'wellfound_company_id',
]);

function pickField(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in record && record[key] !== undefined && record[key] !== null) {
      return record[key];
    }
  }
  return undefined;
}

function normalizeHeaderKey(header: string): string {
  return header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, '_');
}

function classifyRawRows(
  rows: unknown[],
  format: StartupLeadImportFormat,
  fileName: string,
  existingLeads: StartupLead[],
  rowNumberOffset: number,
): StartupLeadImportPreview {
  const existingDomains = new Set(
    existingLeads.map((l) => normalizeCompanyDomain(l.domain || l.website)).filter(Boolean),
  );
  const existingSourceIds = new Set(
    existingLeads.map((l) => cleanCell(l.wellfoundCompanyId).toLowerCase()).filter(Boolean),
  );
  const seenInFile = new Set<string>();
  const seenSourceIdsInFile = new Set<string>();
  const valid: StartupLead[] = [];
  const duplicates: StartupLeadImportDuplicate[] = [];
  const invalid: StartupLeadImportInvalid[] = [];
  const nowIso = new Date().toISOString();

  rows.forEach((entry, idx) => {
    const rowNumber = idx + rowNumberOffset;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      invalid.push({
        rowNumber,
        summary: `Row ${rowNumber}`,
        reason: 'Expected an object with company_name and website/domain.',
      });
      return;
    }

    const rec = entry as Record<string, unknown>;
    const companyName = cleanCell(pickField(rec, 'company_name', 'company', 'name'));
    const rawWebsite = cleanCell(pickField(rec, 'website', 'website_url', 'url'));
    const rawDomain = cleanCell(pickField(rec, 'domain'));
    const domain = normalizeCompanyDomain(rawDomain) || normalizeCompanyDomain(rawWebsite);
    const wellfoundCompanyId =
      cleanCell(pickField(rec, 'wellfound_company_id', 'source_id')) || undefined;
    const normalizedSourceId = wellfoundCompanyId ? wellfoundCompanyId.toLowerCase() : '';

    if (!companyName) {
      invalid.push({
        rowNumber,
        summary: rawDomain || rawWebsite || `Row ${rowNumber}`,
        reason: 'Missing company_name.',
      });
      return;
    }

    if (!domain) {
      invalid.push({
        rowNumber,
        summary: companyName,
        reason: rawDomain || rawWebsite
          ? `Invalid domain/website (${rawDomain || rawWebsite}).`
          : 'Missing valid domain or website.',
      });
      return;
    }

    if (existingDomains.has(domain) || (normalizedSourceId && existingSourceIds.has(normalizedSourceId))) {
      duplicates.push({
        rowNumber,
        companyName,
        domain,
        reason: 'existing',
      });
      return;
    }

    if (seenInFile.has(domain) || (normalizedSourceId && seenSourceIdsInFile.has(normalizedSourceId))) {
      duplicates.push({
        rowNumber,
        companyName,
        domain,
        reason: 'in_file',
      });
      return;
    }

    seenInFile.add(domain);
    if (normalizedSourceId) seenSourceIdsInFile.add(normalizedSourceId);

    const website = normalizeSafeHttpUrl(rawWebsite) ?? `https://${domain}`;
    const teamSize = cleanCell(pickField(rec, 'team_size', 'employee_count', 'employees', 'exact_member_count')) || undefined;
    const niche = cleanCell(pickField(rec, 'niche', 'industry')) || undefined;
    const location = cleanCell(pickField(rec, 'location', 'hq', 'headquarters')) || undefined;
    const stage = cleanCell(pickField(rec, 'stage', 'funding_stage')) || undefined;
    const funding = cleanCell(pickField(rec, 'funding', 'total_funding')) || undefined;
    const description = cleanCell(pickField(rec, 'description', 'company_description', 'summary')) || undefined;
    const wellfoundProfileUrl = normalizeSafeHttpUrl(
      pickField(rec, 'wellfound_profile_url', 'wellfound_url'),
    );
    const dateScraped = normalizeDatePart(pickField(rec, 'date_scraped', 'discovered_at'));

    valid.push({
      id: createStartupLeadId(domain),
      companyName,
      domain,
      website,
      teamSize,
      niche,
      location,
      stage,
      funding,
      description,
      wellfoundProfileUrl,
      dateScraped,
      wellfoundCompanyId,
      importedAt: nowIso,
      updatedAt: nowIso,
    });
  });

  return {
    format,
    fileName,
    totalRows: rows.length,
    valid,
    duplicates,
    invalid,
  };
}

/**
 * Parses and validates an upstream Wellfound / Internship-Automation CSV or JSON export
 * without mutating localStorage.
 */
export function previewStartupLeadImport(
  rawText: string,
  fileName: string,
  existingLeads: StartupLead[],
): StartupLeadImportPreview {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const lowerName = fileName.toLowerCase();
  const looksJson =
    lowerName.endsWith('.json') || cleaned.startsWith('[') || cleaned.startsWith('{');

  if (!cleaned) {
    return {
      format: looksJson ? 'json' : 'csv',
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: 'The selected file is empty.',
    };
  }

  if (looksJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return {
        format: 'json',
        fileName,
        totalRows: 0,
        valid: [],
        duplicates: [],
        invalid: [],
        fatalError: 'File is not valid JSON.',
      };
    }

    let list: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.rows)) list = obj.rows;
      else if (Array.isArray(obj.companies)) list = obj.companies;
      else if (Array.isArray(obj.leads)) list = obj.leads;
    }

    if (!list) {
      return {
        format: 'json',
        fileName,
        totalRows: 0,
        valid: [],
        duplicates: [],
        invalid: [],
        fatalError: 'JSON export must be an array of startup company objects.',
      };
    }

    if (list.length === 0) {
      return {
        format: 'json',
        fileName,
        totalRows: 0,
        valid: [],
        duplicates: [],
        invalid: [],
        fatalError: 'JSON export contains 0 rows.',
      };
    }

    return classifyRawRows(list, 'json', fileName, existingLeads, 1);
  }

  // CSV format (upstream `write_scrape_csv` writes UTF-8 with BOM and SCRAPE_COLUMNS headers)
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length === 0) {
    return {
      format: 'csv',
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: 'CSV file contains no rows.',
    };
  }

  const headers = matrix[0].map(normalizeHeaderKey);
  const hasRecognizedHeader = headers.some((h) => KNOWN_UPSTREAM_KEYS.has(h) || h === 'company' || h === 'name');
  if (!hasRecognizedHeader) {
    return {
      format: 'csv',
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError:
        'CSV header row is missing expected columns (company_name, website, domain).',
    };
  }

  const dataRows = matrix.slice(1);
  if (dataRows.length === 0) {
    return {
      format: 'csv',
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: 'CSV contains only a header row and no startup leads.',
    };
  }

  const objects: Record<string, unknown>[] = dataRows.map((cells) => {
    const rec: Record<string, unknown> = {};
    headers.forEach((h, colIdx) => {
      if (h) rec[h] = cells[colIdx] ?? '';
    });
    return rec;
  });

  // Row 1 is the CSV header, so first data row is line 2
  return classifyRawRows(objects, 'csv', fileName, existingLeads, 2);
}

function parseTsvMatrix(rawText: string): string[][] {
  return rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.split('\t').map((cell) => cell.trim()))
    .filter((row) => row.some((c) => c !== ''));
}

function previewMatrixRows(
  matrix: string[][],
  format: 'csv' | 'tsv' | 'xlsx',
  fileName: string,
  existingLeads: StartupLead[],
): StartupLeadImportPreview {
  if (matrix.length === 0) {
    return {
      format,
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: `${format.toUpperCase()} file contains no rows.`,
    };
  }
  const headers = matrix[0].map(normalizeHeaderKey);
  const hasRecognizedHeader = headers.some(
    (h) => KNOWN_UPSTREAM_KEYS.has(h) || h === 'company' || h === 'name',
  );
  if (!hasRecognizedHeader) {
    return {
      format,
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: `${format.toUpperCase()} header row is missing expected columns (company_name, website, domain).`,
    };
  }
  const dataRows = matrix.slice(1);
  if (dataRows.length === 0) {
    return {
      format,
      fileName,
      totalRows: 0,
      valid: [],
      duplicates: [],
      invalid: [],
      fatalError: `${format.toUpperCase()} contains only a header row and no startup leads.`,
    };
  }
  const objects: Record<string, unknown>[] = dataRows.map((cells) => {
    const rec: Record<string, unknown> = {};
    headers.forEach((h, colIdx) => {
      if (h) rec[h] = cells[colIdx] ?? '';
    });
    return rec;
  });
  return classifyRawRows(objects, format, fileName, existingLeads, 2);
}

/**
 * Full file-aware startup lead import preview supporting CSV, TSV, JSON, JSONL, and Excel (.xlsx).
 */
export async function previewStartupLeadFileImport(
  file: File,
  existingLeads: StartupLead[],
): Promise<StartupLeadImportPreview> {
  const fileName = file.name;
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.xlsx')) {
    try {
      const wb = await readXlsxWorkbook(await file.arrayBuffer());
      const mainSheet =
        wb.sheets.find((s) => {
          const n = normalizeHeaderKey(s.name);
          return n !== 'team_emails' && n !== 'employees' && n !== 'run_summary';
        }) ?? wb.sheets[0];
      if (!mainSheet) {
        return {
          format: 'xlsx',
          fileName,
          totalRows: 0,
          valid: [],
          duplicates: [],
          invalid: [],
          fatalError: 'Workbook contains no readable worksheets.',
        };
      }
      return previewMatrixRows(mainSheet.rows, 'xlsx', fileName, existingLeads);
    } catch (err) {
      return {
        format: 'xlsx',
        fileName,
        totalRows: 0,
        valid: [],
        duplicates: [],
        invalid: [],
        fatalError: err instanceof Error ? err.message : 'Could not parse .xlsx workbook.',
      };
    }
  }

  const rawText = await file.text();
  if (lower.endsWith('.tsv')) {
    return previewMatrixRows(parseTsvMatrix(rawText), 'tsv', fileName, existingLeads);
  }
  if (lower.endsWith('.jsonl') || lower.endsWith('.ndjson')) {
    const lines = rawText
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      return {
        format: 'jsonl',
        fileName,
        totalRows: 0,
        valid: [],
        duplicates: [],
        invalid: [],
        fatalError: 'JSONL file is empty.',
      };
    }
    const parsedRows: unknown[] = [];
    for (const line of lines) {
      try {
        parsedRows.push(JSON.parse(line));
      } catch {
        parsedRows.push(null);
      }
    }
    return classifyRawRows(parsedRows, 'jsonl', fileName, existingLeads, 1);
  }

  return previewStartupLeadImport(rawText, fileName, existingLeads);
}

export function createManualStartupLead(input: {
  companyName: string;
  websiteOrDomain: string;
  teamSize?: string;
  niche?: string;
}): StartupLead | null {
  const companyName = cleanCell(input.companyName);
  const domain = normalizeCompanyDomain(input.websiteOrDomain);
  if (!companyName || !domain) return null;
  const nowIso = new Date().toISOString();
  return {
    id: createStartupLeadId(domain),
    companyName,
    domain,
    website: normalizeSafeHttpUrl(input.websiteOrDomain) ?? `https://${domain}`,
    teamSize: cleanCell(input.teamSize) || undefined,
    niche: cleanCell(input.niche) || undefined,
    importedAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Curated sample startups with real public CORS-enabled ATS boards so first-time users
 * can test Follow ATS + Ranked Contacts + Internship Inquiry in 2 seconds without preparing a CSV.
 */
export function createSampleStartupLeads(): StartupLead[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: createStartupLeadId('linear.app'),
      companyName: 'Linear',
      domain: 'linear.app',
      website: 'https://linear.app',
      teamSize: '51-200',
      niche: 'Developer Tools · Product Management',
      location: 'Remote (US & Europe)',
      stage: 'Series B',
      atsProvider: 'ashby',
      atsSlug: 'linear',
      careersUrl: 'https://jobs.ashbyhq.com/linear',
      isFollowing: true,
      importedAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: createStartupLeadId('supabase.com'),
      companyName: 'Supabase',
      domain: 'supabase.com',
      website: 'https://supabase.com',
      teamSize: '51-200',
      niche: 'Open-Source Postgres & Backend Platform',
      location: 'Remote (Global)',
      stage: 'Series C',
      atsProvider: 'ashby',
      atsSlug: 'supabase',
      careersUrl: 'https://jobs.ashbyhq.com/supabase',
      isFollowing: true,
      importedAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: createStartupLeadId('modal.com'),
      companyName: 'Modal',
      domain: 'modal.com',
      website: 'https://modal.com',
      teamSize: '11-50',
      niche: 'Serverless AI & Cloud Infrastructure',
      location: 'New York / Stockholm',
      stage: 'Series A',
      atsProvider: 'ashby',
      atsSlug: 'modal',
      careersUrl: 'https://jobs.ashbyhq.com/modal',
      isFollowing: true,
      importedAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

/**
 * Merges validated new leads into the existing StartupLeadStore.
 * Strictly skips any normalized domain already present so existing edits, notes, and outreach links are preserved.
 */
export function mergeStartupLeads(
  existing: StartupLead[],
  incoming: StartupLead[],
): { items: StartupLead[]; addedCount: number; skippedDuplicates: number } {
  const existingDomains = new Set(
    existing.map((l) => normalizeCompanyDomain(l.domain || l.website)).filter(Boolean),
  );
  const existingSourceIds = new Set(
    existing.map((l) => cleanCell(l.wellfoundCompanyId).toLowerCase()).filter(Boolean),
  );
  const toAdd: StartupLead[] = [];
  let skippedDuplicates = 0;

  for (const lead of incoming) {
    const domain = normalizeCompanyDomain(lead.domain || lead.website);
    const sourceId = cleanCell(lead.wellfoundCompanyId).toLowerCase();
    if (!domain || !lead.companyName.trim()) continue;
    if (existingDomains.has(domain) || (sourceId && existingSourceIds.has(sourceId))) {
      skippedDuplicates += 1;
      continue;
    }
    existingDomains.add(domain);
    if (sourceId) existingSourceIds.add(sourceId);
    toAdd.push({ ...lead, domain });
  }

  return {
    items: [...toAdd, ...existing],
    addedCount: toAdd.length,
    skippedDuplicates,
  };
}

function normalizeStoredOpening(raw: unknown): StartupLeadOpening | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = cleanCell(obj.id);
  const title = cleanCell(obj.title);
  const url = normalizeSafeHttpUrl(obj.url);
  if (!id || !title || !url) return null;
  return {
    id,
    title,
    location: cleanCell(obj.location) || 'Location unlisted',
    url,
    isInternship: Boolean(obj.isInternship),
    postedAt:
      typeof obj.postedAt === 'string' && !Number.isNaN(Date.parse(obj.postedAt))
        ? obj.postedAt
        : undefined,
    isNew: Boolean(obj.isNew),
  };
}

function normalizeStoredContact(raw: unknown): StartupLeadContact | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = cleanCell(obj.id);
  const email = cleanCell(obj.email).toLowerCase();
  if (!id || !email || !email.includes('@')) return null;
  const source =
    typeof obj.source === 'string' && VALID_CONTACT_SOURCES.has(obj.source as ContactEmailSource)
      ? (obj.source as ContactEmailSource)
      : 'unknown';
  const confidence =
    typeof obj.confidence === 'string' &&
    VALID_CONTACT_CONFIDENCES.has(obj.confidence as ContactConfidence)
      ? (obj.confidence as ContactConfidence)
      : undefined;
  return {
    id,
    fullName: cleanCell(obj.fullName),
    title: cleanCell(obj.title),
    email,
    tier: typeof obj.tier === 'number' && Number.isFinite(obj.tier) ? obj.tier : 4,
    source,
    confidence,
    validation: cleanCell(obj.validation) || undefined,
    importedAt:
      typeof obj.importedAt === 'string' && !Number.isNaN(Date.parse(obj.importedAt))
        ? obj.importedAt
        : new Date().toISOString(),
  };
}

function normalizeStoredLead(raw: Record<string, unknown>): StartupLead | null {
  const id = cleanCell(raw.id);
  const companyName = cleanCell(raw.companyName);
  const domain = normalizeCompanyDomain(raw.domain) || normalizeCompanyDomain(raw.website);
  if (!id || !companyName || !domain) return null;

  const nowIso = new Date().toISOString();
  const importedAt = typeof raw.importedAt === 'string' && !Number.isNaN(Date.parse(raw.importedAt))
    ? raw.importedAt
    : nowIso;
  const updatedAt = typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
    ? raw.updatedAt
    : importedAt;

  const atsProvider =
    typeof raw.atsProvider === 'string' && VALID_ATS_PROVIDERS.has(raw.atsProvider as StartupLeadAtsProvider)
      ? (raw.atsProvider as StartupLeadAtsProvider)
      : undefined;
  const checkStatus =
    typeof raw.checkStatus === 'string' && VALID_CHECK_STATUSES.has(raw.checkStatus as StartupLeadCheckStatus)
      ? (raw.checkStatus as StartupLeadCheckStatus)
      : undefined;
  const openings = Array.isArray(raw.openings)
    ? raw.openings.map(normalizeStoredOpening).filter((o): o is StartupLeadOpening => o !== null)
    : undefined;
  const seenOpeningIds = Array.isArray(raw.seenOpeningIds)
    ? raw.seenOpeningIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(-400)
    : undefined;

  const contacts = Array.isArray(raw.contacts)
    ? raw.contacts.map(normalizeStoredContact).filter((c): c is StartupLeadContact => c !== null)
    : undefined;

  return {
    id,
    companyName,
    domain,
    website: normalizeSafeHttpUrl(raw.website) ?? `https://${domain}`,
    teamSize: cleanCell(raw.teamSize) || undefined,
    niche: cleanCell(raw.niche) || undefined,
    location: cleanCell(raw.location) || undefined,
    stage: cleanCell(raw.stage) || undefined,
    funding: cleanCell(raw.funding) || undefined,
    description: cleanCell(raw.description) || undefined,
    wellfoundProfileUrl: normalizeSafeHttpUrl(raw.wellfoundProfileUrl),
    dateScraped: normalizeDatePart(raw.dateScraped),
    wellfoundCompanyId: cleanCell(raw.wellfoundCompanyId) || undefined,
    importedAt,
    updatedAt,
    targetRole: cleanCell(raw.targetRole) || undefined,
    contactEmail: cleanCell(raw.contactEmail) || undefined,
    highlight: typeof raw.highlight === 'string' && raw.highlight.trim() ? raw.highlight.trim() : undefined,
    note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined,
    contacts: contacts && contacts.length > 0 ? contacts : undefined,
    selectedContactId: cleanCell(raw.selectedContactId) || undefined,
    linkedAttemptId: cleanCell(raw.linkedAttemptId) || undefined,
    careersUrl: normalizeSafeHttpUrl(raw.careersUrl),
    atsProvider,
    atsSlug: cleanCell(raw.atsSlug) || undefined,
    isFollowing: typeof raw.isFollowing === 'boolean' ? raw.isFollowing : undefined,
    lastCheckedAt:
      typeof raw.lastCheckedAt === 'string' && !Number.isNaN(Date.parse(raw.lastCheckedAt))
        ? raw.lastCheckedAt
        : undefined,
    checkStatus,
    checkMessage: cleanCell(raw.checkMessage) || undefined,
    openings,
    seenOpeningIds,
    newOpeningCount: typeof raw.newOpeningCount === 'number' ? raw.newOpeningCount : undefined,
  };
}

export function migrateStartupLeadStore(raw: unknown): StartupLeadStore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: STARTUP_LEAD_STORE_VERSION, items: [] };
  }
  const obj = raw as { items?: unknown };
  if (!Array.isArray(obj.items)) {
    return { version: STARTUP_LEAD_STORE_VERSION, items: [] };
  }
  const seenDomains = new Set<string>();
  const seenSourceIds = new Set<string>();
  const items: StartupLead[] = [];
  for (const item of obj.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const normalized = normalizeStoredLead(item as Record<string, unknown>);
    if (!normalized) continue;
    const sourceId = normalized.wellfoundCompanyId?.toLowerCase();
    if (seenDomains.has(normalized.domain) || (sourceId && seenSourceIds.has(sourceId))) continue;
    seenDomains.add(normalized.domain);
    if (sourceId) seenSourceIds.add(sourceId);
    items.push(normalized);
  }
  return { version: STARTUP_LEAD_STORE_VERSION, items };
}

export function readStartupLeadStore(): StartupLeadStore {
  if (typeof window === 'undefined') {
    return { version: STARTUP_LEAD_STORE_VERSION, items: [] };
  }
  try {
    const rawText = localStorage.getItem(STARTUP_LEAD_STORE_KEY);
    if (!rawText) return { version: STARTUP_LEAD_STORE_VERSION, items: [] };
    return migrateStartupLeadStore(JSON.parse(rawText));
  } catch {
    return { version: STARTUP_LEAD_STORE_VERSION, items: [] };
  }
}

export function writeStartupLeadStore(store: StartupLeadStore): void {
  try {
    localStorage.setItem(
      STARTUP_LEAD_STORE_KEY,
      JSON.stringify({
        version: STARTUP_LEAD_STORE_VERSION,
        items: store.items,
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}
