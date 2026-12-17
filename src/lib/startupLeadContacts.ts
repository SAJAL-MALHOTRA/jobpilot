import type {
  ContactConfidence,
  ContactEmailSource,
  StartupLead,
  StartupLeadContact,
} from '../types';
import { normalizeCompanyDomain, parseCsvMatrix } from './startupLeadStore';
import { buildXlsxBytes, readXlsxWorkbook, type XlsxSheetData } from './xlsxLite';

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const UPSTREAM_EXPORT_HEADERS = [
  'company_name',
  'website',
  'domain',
  'team_size',
  'niche',
  'wellfound_profile_url',
  'date_scraped',
  'wellfound_company_id',
];

/**
 * Exact port of upstream `Apollo/apollo_tool/selection.py:title_tier`:
 * 0 = Founder/Co-founder, 1 = CEO, 2 = CTO, 3 = Recruiting / People / HR, 4 = Other.
 */
export function rankContactTitleTier(title: string): number {
  const value = (title || '').toLowerCase();
  if (/\bco[- ]?founder\b/.test(value) || /\bfounder\b/.test(value)) {
    return 0;
  }
  if (/\b(ceo|chief executive officer)\b/.test(value) && !value.includes('assistant')) {
    return 1;
  }
  if (/\b(cto|chief technology officer)\b/.test(value)) {
    return 2;
  }
  if (
    /(head of (?:talent|people|hr|recruiting)|talent acquisition|people operations|people ops|recruit|human resources|\bhr\b|chief people|talent)/.test(
      value,
    )
  ) {
    return 3;
  }
  return 4;
}

export function formatContactTierLabel(tier: number): string {
  switch (tier) {
    case 0:
      return 'Founder';
    case 1:
      return 'CEO';
    case 2:
      return 'CTO';
    case 3:
      return 'Recruiting';
    default:
      return 'Team';
  }
}

export function normalizeContactSource(raw: string): ContactEmailSource {
  const v = raw.trim().toLowerCase();
  if (!v) return 'unknown';
  if (v.includes('verified') || v === 'apollo' || v === 'revealed') return 'verified';
  if (v.includes('guess') || v.includes('pattern') || v.includes('inferred')) return 'guessed';
  if (v === 'manual') return 'manual';
  return 'unknown';
}

export function normalizeContactConfidence(raw: string): ContactConfidence | undefined {
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  if (v === 'high') return 'high';
  if (v === 'low') return 'low';
  if (v === 'n/a' || v === 'na') return 'n/a';
  return 'unknown';
}

/**
 * Clear, honest provenance label distinguishing verified mailboxes from pattern guesses
 * (since a domain MX check does not confirm an individual guessed mailbox).
 */
export function formatContactProvenance(contact: Pick<StartupLeadContact, 'source' | 'confidence' | 'validation'>): {
  label: string;
  tone: 'ok' | 'warn' | 'muted';
} {
  if (contact.source === 'verified') {
    return { label: 'Verified', tone: 'ok' };
  }
  if (contact.source === 'guessed') {
    const suffix = contact.confidence === 'low' ? ' · low confidence' : '';
    return { label: `Guessed pattern · unverified mailbox${suffix}`, tone: 'warn' };
  }
  if (contact.source === 'manual') {
    return { label: 'Manual', tone: 'muted' };
  }
  if (contact.confidence === 'low') {
    return { label: 'Unverified · low confidence', tone: 'warn' };
  }
  return { label: 'Imported (unverified)', tone: 'muted' };
}

function sourcePriority(source: ContactEmailSource): number {
  switch (source) {
    case 'verified':
      return 0;
    case 'manual':
      return 1;
    case 'guessed':
      return 2;
    default:
      return 3;
  }
}

export function sortRankedContacts(contacts: StartupLeadContact[]): StartupLeadContact[] {
  return [...contacts].sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const sp = sourcePriority(a.source) - sourcePriority(b.source);
    if (sp !== 0) return sp;
    const aConf = a.confidence === 'high' ? 0 : 1;
    const bConf = b.confidence === 'high' ? 0 : 1;
    if (aConf !== bConf) return aConf - bConf;
    return (a.fullName || a.email).localeCompare(b.fullName || b.email);
  });
}

function canonicalHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickCell(rec: Record<string, string>, ...keys: string[]): string {
  for (const key of keys) {
    const val = rec[key];
    if (val && val.trim()) return val.trim();
  }
  return '';
}

function matrixToRecords(rows: string[][]): Record<string, string>[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map(canonicalHeader);
  return rows.slice(1).map((cells) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) rec[h] = (cells[idx] ?? '').trim();
    });
    return rec;
  });
}

function selectContactSheets(sheets: XlsxSheetData[]): {
  sourceLabel: string;
  records: Record<string, string>[];
} {
  // Upstream Apollo workbooks put full contact provenance in `team_emails`
  const teamSheet = sheets.find((s) => canonicalHeader(s.name) === 'team_emails');
  const employeeSheet = sheets.find((s) => canonicalHeader(s.name) === 'employees');
  const mainSheet = sheets.find((s) => {
    const cname = canonicalHeader(s.name);
    return cname !== 'team_emails' && cname !== 'employees' && cname !== 'run_summary';
  });

  const combined: Record<string, string>[] = [];
  const labels: string[] = [];

  if (teamSheet && teamSheet.rows.length >= 2) {
    combined.push(...matrixToRecords(teamSheet.rows));
    labels.push(teamSheet.name);
  }
  if (employeeSheet && employeeSheet.rows.length >= 2) {
    combined.push(...matrixToRecords(employeeSheet.rows));
    labels.push(employeeSheet.name);
  }
  if (combined.length === 0 && mainSheet && mainSheet.rows.length >= 2) {
    combined.push(...matrixToRecords(mainSheet.rows));
    labels.push(mainSheet.name);
  } else if (mainSheet && mainSheet.rows.length >= 2) {
    // Also pull single-contact company-sheet rows (main sheet email + email_source) as supplemental candidates
    const mainRecs = matrixToRecords(mainSheet.rows).filter((r) => Boolean(pickCell(r, 'email')));
    if (mainRecs.length > 0) {
      combined.push(...mainRecs);
      labels.push(mainSheet.name);
    }
  }

  return {
    sourceLabel: labels.join(' + ') || sheets[0]?.name || 'Sheet1',
    records: combined,
  };
}

export interface ContactImportLeadMatch {
  leadId: string;
  companyName: string;
  domain: string;
  incomingContacts: StartupLeadContact[];
  companyFacts?: {
    location?: string;
    stage?: string;
    funding?: string;
    description?: string;
    teamSize?: string;
  };
  newCount: number;
  updatedCount: number;
  unchangedCount: number;
}

export interface ContactImportPreview {
  fileName: string;
  format: 'xlsx' | 'csv';
  sheetSummary: string;
  totalRowsScanned: number;
  matchedLeads: ContactImportLeadMatch[];
  totalNewContacts: number;
  totalUpdatedContacts: number;
  unmatchedDomains: string[];
  skippedBlankEmails: number;
  fatalError?: string;
}

function createContactId(domain: string, email: string): string {
  const emailHash = email.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  return `cnt_${domain.slice(0, 18)}_${emailHash}`;
}

/**
 * Reads an Apollo / Excel (`.xlsx`) or `.csv` contact file, matches rows against saved `StartupLead`s
 * by normalized company domain (or `wellfound_company_id`), ranks contacts, and previews changes without saving.
 */
export async function previewContactImport(
  file: File,
  existingLeads: StartupLead[],
): Promise<ContactImportPreview> {
  const fileName = file.name;
  const lower = fileName.toLowerCase();
  const isXlsx = lower.endsWith('.xlsx');

  let records: Record<string, string>[] = [];
  let sheetSummary = 'CSV';

  if (isXlsx) {
    try {
      const buffer = await file.arrayBuffer();
      const wb = await readXlsxWorkbook(buffer);
      if (wb.sheets.length === 0) {
        return {
          fileName,
          format: 'xlsx',
          sheetSummary: '',
          totalRowsScanned: 0,
          matchedLeads: [],
          totalNewContacts: 0,
          totalUpdatedContacts: 0,
          unmatchedDomains: [],
          skippedBlankEmails: 0,
          fatalError: 'Workbook contains no readable worksheets.',
        };
      }
      const picked = selectContactSheets(wb.sheets);
      records = picked.records;
      sheetSummary = picked.sourceLabel;
    } catch (err) {
      return {
        fileName,
        format: 'xlsx',
        sheetSummary: '',
        totalRowsScanned: 0,
        matchedLeads: [],
        totalNewContacts: 0,
        totalUpdatedContacts: 0,
        unmatchedDomains: [],
        skippedBlankEmails: 0,
        fatalError: err instanceof Error ? err.message : 'Could not parse .xlsx workbook.',
      };
    }
  } else {
    const text = await file.text();
    const matrix = parseCsvMatrix(text);
    if (matrix.length < 2) {
      return {
        fileName,
        format: 'csv',
        sheetSummary: 'CSV',
        totalRowsScanned: 0,
        matchedLeads: [],
        totalNewContacts: 0,
        totalUpdatedContacts: 0,
        unmatchedDomains: [],
        skippedBlankEmails: 0,
        fatalError: 'CSV file must include a header row and at least one contact row.',
      };
    }
    records = matrixToRecords(matrix);
  }

  if (records.length === 0) {
    return {
      fileName,
      format: isXlsx ? 'xlsx' : 'csv',
      sheetSummary,
      totalRowsScanned: 0,
      matchedLeads: [],
      totalNewContacts: 0,
      totalUpdatedContacts: 0,
      unmatchedDomains: [],
      skippedBlankEmails: 0,
      fatalError: 'No data rows found in the selected file.',
    };
  }

  const leadByDomain = new Map<string, StartupLead>();
  const leadBySourceId = new Map<string, StartupLead>();
  for (const lead of existingLeads) {
    const dom = normalizeCompanyDomain(lead.domain || lead.website);
    if (dom) leadByDomain.set(dom, lead);
    if (lead.wellfoundCompanyId) {
      leadBySourceId.set(lead.wellfoundCompanyId.trim().toLowerCase(), lead);
    }
  }

  const nowIso = new Date().toISOString();
  const candidatesByLeadId = new Map<string, Map<string, StartupLeadContact>>();
  const factsByLeadId = new Map<
    string,
    { location?: string; stage?: string; funding?: string; description?: string; teamSize?: string }
  >();
  const unmatchedDomainSet = new Set<string>();
  let skippedBlankEmails = 0;

  for (const rec of records) {
    const rawEmail = pickCell(rec, 'email', 'work_email', 'contact_email').toLowerCase();
    const emailDomain = rawEmail.includes('@') ? (rawEmail.split('@')[1] ?? '') : '';
    const rowDomain =
      normalizeCompanyDomain(pickCell(rec, 'domain', 'company_domain', 'website')) ||
      normalizeCompanyDomain(emailDomain);
    const rowSourceId = pickCell(rec, 'wellfound_company_id', 'source_id').toLowerCase();

    const matchedLead =
      (rowDomain ? leadByDomain.get(rowDomain) : undefined) ??
      (rowSourceId ? leadBySourceId.get(rowSourceId) : undefined);

    // Harvest optional company facts from Apollo company sheets even if a row has no email
    if (matchedLead) {
      const loc = pickCell(rec, 'location', 'hq', 'headquarters');
      const stage = pickCell(rec, 'stage', 'funding_stage');
      const funding = pickCell(rec, 'funding', 'total_funding');
      const desc = pickCell(rec, 'description', 'company_description', 'summary');
      const members = pickCell(rec, 'exact_member_count', 'company_members', 'employees', 'team_size');
      if (loc || stage || funding || desc || members) {
        const prevFacts = factsByLeadId.get(matchedLead.id) ?? {};
        factsByLeadId.set(matchedLead.id, {
          location: prevFacts.location || loc || undefined,
          stage: prevFacts.stage || stage || undefined,
          funding: prevFacts.funding || funding || undefined,
          description: prevFacts.description || desc || undefined,
          teamSize: prevFacts.teamSize || members || undefined,
        });
      }
    }

    if (!rawEmail || !SIMPLE_EMAIL_RE.test(rawEmail)) {
      skippedBlankEmails += 1;
      continue;
    }

    if (!matchedLead) {
      if (rowDomain) unmatchedDomainSet.add(rowDomain);
      continue;
    }

    const fullName = pickCell(rec, 'full_name', 'employee_name', 'contact_name', 'name');
    const title = pickCell(rec, 'title', 'job_title', 'role');
    const rawSource = pickCell(rec, 'source', 'email_source');
    const rawConfidence = pickCell(rec, 'confidence');
    const validation = pickCell(rec, 'syntax_mx_validation', 'validation') || undefined;

    const contact: StartupLeadContact = {
      id: createContactId(matchedLead.domain, rawEmail),
      fullName,
      title,
      email: rawEmail,
      tier: rankContactTitleTier(title),
      source: normalizeContactSource(rawSource),
      confidence: normalizeContactConfidence(rawConfidence),
      validation,
      importedAt: nowIso,
    };

    const byEmail = candidatesByLeadId.get(matchedLead.id) ?? new Map<string, StartupLeadContact>();
    const prev = byEmail.get(rawEmail);
    if (!prev || sourcePriority(contact.source) < sourcePriority(prev.source)) {
      byEmail.set(rawEmail, {
        ...contact,
        fullName: contact.fullName || prev?.fullName || '',
        title: contact.title || prev?.title || '',
        tier: rankContactTitleTier(contact.title || prev?.title || ''),
        validation: contact.validation || prev?.validation,
      });
    }
    candidatesByLeadId.set(matchedLead.id, byEmail);
  }

  const matchedLeads: ContactImportLeadMatch[] = [];
  let totalNewContacts = 0;
  let totalUpdatedContacts = 0;

  for (const lead of existingLeads) {
    const incomingMap = candidatesByLeadId.get(lead.id);
    if (!incomingMap || incomingMap.size === 0) continue;

    const existingByEmail = new Map(
      (lead.contacts ?? []).map((c) => [c.email.toLowerCase(), c]),
    );
    const incomingList = sortRankedContacts(Array.from(incomingMap.values()));

    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;

    for (const candidate of incomingList) {
      const existing = existingByEmail.get(candidate.email.toLowerCase());
      if (!existing) {
        newCount += 1;
      } else {
        const wouldUpgradeSource =
          sourcePriority(candidate.source) < sourcePriority(existing.source);
        const wouldFillMeta =
          (!existing.fullName && Boolean(candidate.fullName)) ||
          (!existing.title && Boolean(candidate.title)) ||
          (!existing.validation && Boolean(candidate.validation));
        if (wouldUpgradeSource || wouldFillMeta) {
          updatedCount += 1;
        } else {
          unchangedCount += 1;
        }
      }
    }

    totalNewContacts += newCount;
    totalUpdatedContacts += updatedCount;
    matchedLeads.push({
      leadId: lead.id,
      companyName: lead.companyName,
      domain: lead.domain,
      incomingContacts: incomingList,
      companyFacts: factsByLeadId.get(lead.id),
      newCount,
      updatedCount,
      unchangedCount,
    });
  }

  return {
    fileName,
    format: isXlsx ? 'xlsx' : 'csv',
    sheetSummary,
    totalRowsScanned: records.length,
    matchedLeads,
    totalNewContacts,
    totalUpdatedContacts,
    unmatchedDomains: Array.from(unmatchedDomainSet),
    skippedBlankEmails,
  };
}

/**
 * Merges previewed contacts into saved leads without overwriting verified provenance with guessed emails
 * and without clobbering a manually typed `contactEmail`.
 */
export function mergeImportedContactsIntoLeads(
  existingLeads: StartupLead[],
  preview: ContactImportPreview,
): StartupLead[] {
  const matchByLeadId = new Map(preview.matchedLeads.map((m) => [m.leadId, m]));
  const nowIso = new Date().toISOString();

  return existingLeads.map((lead) => {
    const match = matchByLeadId.get(lead.id);
    if (!match) return lead;

    const mergedByEmail = new Map<string, StartupLeadContact>();
    for (const existing of lead.contacts ?? []) {
      mergedByEmail.set(existing.email.toLowerCase(), existing);
    }

    for (const incoming of match.incomingContacts) {
      const key = incoming.email.toLowerCase();
      const prev = mergedByEmail.get(key);
      if (!prev) {
        mergedByEmail.set(key, incoming);
      } else {
        const keepIncomingSource = sourcePriority(incoming.source) < sourcePriority(prev.source);
        const title = prev.title || incoming.title;
        mergedByEmail.set(key, {
          ...prev,
          fullName: prev.fullName || incoming.fullName,
          title,
          tier: rankContactTitleTier(title),
          source: keepIncomingSource ? incoming.source : prev.source,
          confidence: keepIncomingSource ? incoming.confidence : (prev.confidence ?? incoming.confidence),
          validation: prev.validation || incoming.validation,
        });
      }
    }

    const sorted = sortRankedContacts(Array.from(mergedByEmail.values()));
    const facts = match.companyFacts;
    return {
      ...lead,
      contacts: sorted,
      location: lead.location || facts?.location,
      stage: lead.stage || facts?.stage,
      funding: lead.funding || facts?.funding,
      description: lead.description || facts?.description,
      teamSize: lead.teamSize || facts?.teamSize,
      updatedAt: nowIso,
    };
  });
}

function leadsToUpstreamRows(leads: StartupLead[]): string[][] {
  return [
    UPSTREAM_EXPORT_HEADERS,
    ...leads.map((lead) => [
      lead.companyName,
      lead.website ?? `https://${lead.domain}`,
      lead.domain,
      lead.teamSize ?? '',
      lead.niche ?? '',
      lead.wellfoundProfileUrl ?? '',
      lead.dateScraped ?? lead.importedAt.slice(0, 10),
      lead.wellfoundCompanyId ?? '',
    ]),
  ];
}

export function exportLeadsToXlsxBlob(leads: StartupLead[]): Blob {
  const bytes = buildXlsxBytes([
    {
      name: 'Companies',
      rows: leadsToUpstreamRows(leads),
    },
  ]);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function exportLeadsToCsvBlob(leads: StartupLead[]): Blob {
  const rows = leadsToUpstreamRows(leads);
  const csv = `\uFEFF${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')}\n`;
  return new Blob([csv], { type: 'text/csv;charset=utf-8;' });
}

/**
 * Exports followed ATS leads into the exact `scripts/watched-startups.json` schema
 * consumed by the daily hiring-alert GitHub Action (`scripts/watch-startups.mjs`).
 */
export function exportWatchListJsonBlob(leads: StartupLead[]): Blob {
  const followed = leads.filter((l) => l.atsProvider && l.atsSlug);
  const payload = {
    updatedAt: new Date().toISOString(),
    startups: followed.map((l) => ({
      company: l.companyName,
      domain: l.domain,
      ats: l.atsProvider,
      slug: l.atsSlug,
      internshipsOnly: false,
    })),
  };
  return new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
    type: 'application/json;charset=utf-8;',
  });
}
