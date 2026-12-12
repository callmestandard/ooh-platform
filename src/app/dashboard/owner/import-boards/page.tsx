'use client';

/**
 * Bulk import of boards from a spreadsheet or an owner's PDF/PowerPoint deck.
 * Steps: upload, match the file's columns to our fields, review each row
 * (photos, duplicates), then save. Owners import their own boards; admins can
 * import on an owner's behalf. Each import is recorded and can be undone
 * within 7 days (migrations 068 and 070).
 */

import OwnerApprovalNotice from '@/components/owner/OwnerApprovalNotice';
import { Fragment, useState, useRef, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/components/ui/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import OwnerPicker, { type OwnerAccount, type OwnerChoice } from '@/components/admin/OwnerPicker';
import { readDeck } from '@/lib/deck-import/read';
import { extractBoard, deckCity, findContact, deckBoilerplate, withoutBoilerplate, DECK_COLUMNS } from '@/lib/deck-import/extract';
import SavedContacts from '@/components/admin/SavedContacts';
import ImportHistory from '@/components/import/ImportHistory';
import PhotoCropper from '@/components/admin/PhotoCropper';
import PhotoReview, { type ReviewItem } from '@/components/admin/PhotoReview';
import { ownerContactKey, EMAIL_RE } from '@/lib/owner-contacts';
import { geocodeBoard, cityCentre } from '@/lib/geocode-board';
import { findMatches, photoPrint, metres, type Candidate, type Match } from '@/lib/import-match';
import { gpsFromPhotos, stopPhotoReader } from '@/lib/deck-import/photo-gps';

const PreviewMap = dynamic(() => import('./PreviewMap'), {
  ssr: false,
  loading: () => (
    <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', borderRadius: 12 }}>
      <div style={{ width: 24, height: 24, border: '2px solid #E2E8F0', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
    </div>
  ),
});

// ── Types ───────────────────────────────────────────────────────────────────

type Step = 1 | 2 | 3 | 4;

type ImportRow = {
  _id: string;
  /** Row number in the uploaded sheet (header is row 1), so the owner can find it. */
  row_no: number;
  name: string;
  address: string;
  city: string;
  area: string;
  state: string;
  format: string;
  format_raw: string;
  /** null when the sheet doesn't say — shown as "Information unavailable", never guessed. */
  illuminated: boolean | null;
  width: number | null;
  height: number | null;
  asking_rate: number | null;
  asking_rate_raw: string;
  latitude: number | null;
  longitude: number | null;
  notes: string;
  /** Number of faces, when the file says (1–10). */
  face_count: number | null;
  /** Sales contact from the sheet; blank rows use the contact set for the whole import. */
  contact_name: string;
  contact_phone: string;
  /** Sales contact email ('' when none or not a valid address). */
  contact_email: string;
  /** Deck imports: key of the slide's photo in deckPhotos ('' if none). */
  photo_key: string;
  /** True when the row came from a deck slide (row_no is then the slide number). */
  from_slide: boolean;
  status: 'ready' | 'warning' | 'skip';
  issues: string[];
  geocoded: boolean;
  geocoding: boolean;
  /** How the pin was found when the sheet had no GPS: a street-level match, a rough area guess, or not found. */
  geocode_confidence: 'high' | 'low' | 'failed' | null;
  duplicate: boolean;
  duplicate_of: string;
  selected: boolean;
  /** A board already on the platform that looks like this one. */
  match: Match | null;
  /** new: add it · update: replace the listed board's details · skip: don't add. */
  action: 'new' | 'update' | 'skip';
  /** The pin was read from a GPS stamp printed on the slide's photo. */
  pin_from_photo: boolean;
};

/** Runs fn over items, n at a time. */
async function eachLimit<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// ── Constants ───────────────────────────────────────────────────────────────

const FIELD_DEFS = [
  { field: 'name',         label: 'Board Name',    required: true },
  { field: 'city',         label: 'City',          required: true },
  { field: 'format',       label: 'Format',        required: true },
  { field: 'asking_rate',  label: 'Monthly Rate',  required: false },
  { field: 'address',      label: 'Address',       required: false },
  { field: 'area',         label: 'Area',          required: false },
  { field: 'state',        label: 'State',         required: false },
  { field: 'width',        label: 'Width (m)',      required: false },
  { field: 'height',       label: 'Height (m)',     required: false },
  { field: 'illuminated',  label: 'Illuminated',   required: false },
  { field: 'latitude',     label: 'Latitude',      required: false },
  { field: 'longitude',    label: 'Longitude',     required: false },
  { field: 'faces',        label: 'Faces',         required: false },
  { field: 'contact_name', label: 'Sales contact name', required: false },
  { field: 'contact_phone', label: 'Contact phone / WhatsApp', required: false },
  { field: 'contact_email', label: 'Contact email', required: false },
  { field: 'notes',        label: 'Notes',         required: false },
];

// Deck imports name their own columns, so they map one-to-one.
const DECK_COLUMN_MAP: Record<string, string> = {
  name: 'Board Name', address: 'Address', city: 'City', area: 'Area', state: 'State', format: 'Format',
  width: 'Width (m)', height: 'Height (m)', illuminated: 'Illuminated', asking_rate: 'Monthly Rate',
  latitude: 'Latitude', longitude: 'Longitude', faces: 'Faces',
};
const DECK_EXT = /\.(pptx|ppt|pdf)$/i;

const FIELD_HINTS: Record<string, string[]> = {
  name:        ['name', 'board name', 'site name', 'title', 'description', 'location name', 'board'],
  address:     ['address', 'location', 'street', 'site address', 'route', 'road'],
  city:        ['city', 'town'],
  area:        ['area', 'lga', 'neighbourhood', 'neighborhood', 'district', 'axis', 'zone', 'locality'],
  state:       ['state', 'region', 'province'],
  format:      ['format', 'type', 'board type', 'media type', 'face type', 'structure'],
  width:       ['width', 'w', 'width m', 'face width', 'breadth', 'w m'],
  height:      ['height', 'h', 'height m', 'face height', 'h m'],
  illuminated: ['illuminated', 'illumination', 'lit', 'lighting', 'backlit', 'frontlit', 'light'],
  asking_rate: ['rate', 'price', 'cost', 'monthly rate', 'asking rate', 'amount', 'rental', 'tariff', 'fee', 'naira'],
  latitude:    ['lat', 'latitude', 'y coord', 'gps lat'],
  longitude:   ['lng', 'lon', 'longitude', 'long', 'x coord', 'gps lon'],
  faces:       ['faces', 'face', 'no of faces', 'number of faces', 'sides', 'no of sides'],
  contact_name: ['contact name', 'contact person', 'sales contact', 'contact', 'marketer', 'sales rep', 'sales person', 'salesperson', 'account manager'],
  contact_phone: ['phone', 'phone number', 'tel', 'telephone', 'mobile', 'whatsapp', 'contact number', 'contact phone', 'gsm', 'phone no'],
  contact_email: ['email', 'e mail', 'email address', 'contact email', 'sales email', 'mail', 'e mail address'],
  notes:       ['notes', 'remarks', 'comments', 'details', 'info', 'other'],
};

const FORMAT_ALIASES: Record<string, string> = {
  billboard: 'billboard', 'b/b': 'billboard', board: 'billboard',
  unipole: 'unipole', 'uni-pole': 'unipole', 'uni pole': 'unipole', monopole: 'unipole', 'single pole': 'unipole',
  gantry: 'gantry', overhead: 'gantry', gantries: 'gantry',
  'bridge panel': 'bridge_panel', bridge_panel: 'bridge_panel', 'bridge board': 'bridge_panel', bridge: 'bridge_panel', flyover: 'bridge_panel',
  'wall drape': 'wall_drape', wall_drape: 'wall_drape', drape: 'wall_drape', 'wall banner': 'wall_drape', facade: 'wall_drape',
  led: 'led', digital: 'led', dooh: 'led', 'digital billboard': 'led', 'led board': 'led', 'led display': 'led',
};

const VALID_FORMATS = new Set(['billboard', 'unipole', 'gantry', 'bridge_panel', 'wall_drape', 'led']);

// ── Utility functions ───────────────────────────────────────────────────────

let _idCtr = 0;
function uid(): string { return `row_${++_idCtr}_${Math.random().toString(36).slice(2, 7)}`; }

function normalizeFormat(raw: string): string | null {
  if (!raw) return null;
  const key = raw.toLowerCase().trim().replace(/[-_]+/g, ' ');
  if (VALID_FORMATS.has(key.replace(/\s+/g, '_'))) return key.replace(/\s+/g, '_');
  return FORMAT_ALIASES[key] ?? null;
}

function parseRate(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return raw > 0 ? Math.round(raw) : null;
  // Owner sheets write rates many ways: "₦600,000", "N600k", "NGN 1.2m",
  // "600,000 per month", or with the naira sign mangled by the file's
  // encoding. Take the first number in the cell and an optional k/m/b suffix;
  // a cell with no number at all ("call us") is reported, not guessed.
  const m = String(raw).toLowerCase().replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kmb])?(?![a-z0-9])/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (isNaN(n) || n <= 0) return null;
  const suffix = m[2];
  if (suffix === 'k') return Math.round(n * 1_000);
  if (suffix === 'm') return Math.round(n * 1_000_000);
  if (suffix === 'b') return Math.round(n * 1_000_000_000);
  return Math.round(n);
}

// Yes/no-style lighting values from owner decks. Anything unrecognised is null.
function parseIlluminated(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (/^(no|n|none|unlit|non[- ]?lit|not lit|non[- ]?illuminated|false|0)$/.test(v)) return false;
  if (/^(yes|y|lit|true|1|illuminated|backlit|back[- ]lit|frontlit|front[- ]lit|led|flood ?lit)$/.test(v)) return true;
  return null;
}

function parseNumber(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = parseFloat(String(raw).replace(/[^\d.-]/g, ''));
  return isNaN(n) ? null : n;
}

function normalizeStr(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
}

/**
 * Platform fields a header could mean, best guess first. An exact match on a
 * hint wins; otherwise a hint must appear as a whole word in the header (so
 * the single-letter hint "h" for height no longer matches "Price/Month"),
 * and longer hints beat shorter ones.
 */
function rankColumn(header: string): string[] {
  const h = header.toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!h) return [];
  const words = h.split(' ');
  const scored: { field: string; score: number }[] = [];
  for (const [field, hints] of Object.entries(FIELD_HINTS)) {
    let best = 0;
    for (const hint of hints) {
      if (h === hint) best = Math.max(best, 1000 + hint.length);
      else if (hint.includes(' ') ? ` ${h} `.includes(` ${hint} `) : words.includes(hint)) best = Math.max(best, 100 + hint.length);
      else if (hint.length >= 4 && words.some(w => w.length >= 4 && (w.startsWith(hint) || hint.startsWith(w)))) best = Math.max(best, hint.length);
    }
    if (best > 0) scored.push({ field, score: best });
  }
  return scored.sort((a, b) => b.score - a.score).map(x => x.field);
}

function buildAutoMap(headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  // Each header goes to its best free field, so a column is never mapped twice
  // and a taken first choice falls through to the next plausible one.
  for (const h of headers) {
    const field = rankColumn(h).find(f => !map[f]);
    if (field) map[field] = h;
  }
  return map;
}

function validateRows(
  rawRows: Record<string, unknown>[],
  colMap: Record<string, string>,
): ImportRow[] {
  const get = (row: Record<string, unknown>, field: string): string => {
    const h = colMap[field];
    return h ? String(row[h] ?? '').trim() : '';
  };

  const seenNames = new Map<string, number>(); // normalized name → first row index

  return rawRows.map((row, idx) => {
    const name = get(row, 'name');
    const city = get(row, 'city');
    let format_raw = get(row, 'format');
    const asking_rate_raw = get(row, 'asking_rate');
    const address = get(row, 'address');
    const state = get(row, 'state');
    const area = get(row, 'area');
    const illuminated = parseIlluminated(get(row, 'illuminated'));
    const notes = get(row, 'notes');
    const facesRaw = parseNumber(get(row, 'faces'));
    const face_count = facesRaw && Number.isInteger(facesRaw) && facesRaw >= 1 && facesRaw <= 10 ? facesRaw : null;
    const contact_name = get(row, 'contact_name').slice(0, 120);
    const contact_phone = get(row, 'contact_phone').slice(0, 40);
    const emailRaw = get(row, 'contact_email').trim();
    const contact_email = EMAIL_RE.test(emailRaw) ? emailRaw.toLowerCase().slice(0, 200) : '';
    const from_slide = row['__slide'] != null;
    const rowNo = from_slide ? Number(row['__slide']) : idx + 2;

    // A deck slide that never says the board type is most often a plain
    // billboard: import it as one, flagged so the owner can change it.
    const formatDefaulted = from_slide && !format_raw;
    if (formatDefaulted) format_raw = 'billboard';
    const format = normalizeFormat(format_raw);
    const asking_rate = parseRate(asking_rate_raw !== '' ? asking_rate_raw : row[colMap['asking_rate'] || '']);
    const width = parseNumber(get(row, 'width'));
    const height = parseNumber(get(row, 'height'));
    const latRaw = get(row, 'latitude');
    const lngRaw = get(row, 'longitude');
    const latitude = latRaw ? parseFloat(latRaw) : null;
    const longitude = lngRaw ? parseFloat(lngRaw) : null;

    const issues: string[] = [];
    if (!name) issues.push('Missing board name');
    if (!city) issues.push('Missing city');
    if (emailRaw && !contact_email) issues.push(`Email "${emailRaw.slice(0, 60)}" doesn't look right — imports without it`);
    // Rates are optional (a board without one shows "contact for rate"), but a
    // value we could not read is reported rather than quietly dropped.
    if (asking_rate_raw && !asking_rate) issues.push(`Could not read the rate "${asking_rate_raw}" — imports without a rate`);
    if ((latRaw && !lngRaw) || (!latRaw && lngRaw)) issues.push('Only one of latitude/longitude given — pin will be estimated from the address');
    else if (latitude != null && longitude != null && !isNaN(latitude) && !isNaN(longitude)
      && (latitude < 3.5 || latitude > 14.5 || longitude < 2 || longitude > 15.5)) {
      issues.push(`GPS ${latitude}, ${longitude} is outside Nigeria — check the latitude and longitude columns`);
    }
    if (formatDefaulted) issues.push('Board type not stated in the deck — set to Billboard. Click the format to change it');
    else if (!format_raw) issues.push('Missing format');
    else if (!format) issues.push(`Unknown format "${format_raw}" — select manually`);

    // Dedup within file. Deck slides often share a title (two faces, two
    // boards on one road), so they only count as repeats when GPS, size and
    // rate match too.
    const normName = normalizeStr(name);
    const dupKey = from_slide ? `${normName}|${latRaw},${lngRaw}|${width}x${height}|${asking_rate ?? ''}|${normalizeStr(address)}` : normName;
    let duplicate = false;
    let duplicate_of = '';

    if (normName) {
      const prev = seenNames.get(dupKey);
      if (prev !== undefined) {
        duplicate = true;
        duplicate_of = `${from_slide ? 'Slide' : 'Row'} ${prev} in this file`;
        issues.push(from_slide ? 'Looks the same as another slide — untick it if it is a repeat' : 'Duplicate of another row in file');
      } else {
        seenNames.set(dupKey, rowNo);
      }
    }

    // Rows that cannot be imported as they stand. An unknown format is one of
    // them: it is never guessed — the owner picks the right one in the table.
    const hasHardMissing = !name || !city || !format;
    const status: ImportRow['status'] = hasHardMissing ? 'skip' : (issues.length > 0 ? 'warning' : 'ready');

    return {
      _id: uid(),
      row_no: rowNo,
      name,
      address,
      city,
      area,
      state,
      illuminated,
      format: format ?? format_raw,
      format_raw,
      width,
      height,
      asking_rate,
      asking_rate_raw,
      latitude: latitude && !isNaN(latitude) ? latitude : null,
      longitude: longitude && !isNaN(longitude) ? longitude : null,
      notes,
      face_count,
      contact_name,
      contact_phone,
      contact_email,
      photo_key: String(row['__photo'] ?? ''),
      from_slide,
      status,
      issues,
      geocoded: false,
      geocoding: false,
      geocode_confidence: null,
      duplicate,
      duplicate_of,
      selected: !hasHardMissing,
      match: null,
      action: 'new',
      pin_from_photo: false,
    };
  });
}

function fmtRate(n: number | null): string {
  if (!n) return '—';
  if (n >= 1_000_000) return '₦' + (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return '₦' + Math.round(n / 1_000) + 'k';
  return '₦' + n.toLocaleString('en-NG');
}

// ── Stepper ─────────────────────────────────────────────────────────────────

const STEP_LABELS = ['Upload', 'Map columns', 'Review', 'Publish'];

function Stepper({ step }: { step: Step }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '2rem', gap: 0 }}>
      {STEP_LABELS.map((label, i) => {
        const n = (i + 1) as Step;
        const done = step > n;
        const active = step === n;
        return (
          <div key={n} style={{ display: 'flex', alignItems: 'center', minWidth: 0, flex: i < STEP_LABELS.length - 1 ? '0 1 auto' : '0 0 auto' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{
                width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontWeight: 700, fontSize: '0.8125rem', fontFamily: 'inherit',
                background: done ? '#10B981' : active ? '#1B4F8A' : '#E2E8F0',
                color: (done || active) ? '#fff' : '#94A3B8',
              }}>
                {done ? '✓' : n}
              </div>
              <span style={{ fontSize: '0.6875rem', fontWeight: active ? 600 : 400, color: active ? '#1B4F8A' : '#94A3B8', whiteSpace: 'nowrap' }}>
                {label}
              </span>
            </div>
            {i < STEP_LABELS.length - 1 && (
              <div style={{ flex: '0 1 60px', width: 60, minWidth: 12, height: 2, background: step > n ? '#10B981' : '#E2E8F0', margin: '0 4px', marginBottom: 18 }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

export default function ImportBoardsPage() {
  const router = useRouter();
  const { success: toastSuccess, error: toastError } = useToast();

  const [step, setStep] = useState<Step>(1);
  const [parsing, setParsing] = useState(false);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<ImportRow[]>([]);
  // Boards already listed: being checked, and how many of an earlier upload this file doesn't include.
  const [matching, setMatching] = useState(false);
  const [leftover, setLeftover] = useState(0);
  const [geocodingDone, setGeocodingDone] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState(0);
  const [publishResult, setPublishResult] = useState<{ inserted: number; updated: number; skipped: ImportRow[] } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editField, setEditField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const geocodeAbort = useRef(false);
  // The owner company's column mapping from their last import (field -> their header).
  const [ownerCompanyId, setOwnerCompanyId] = useState<string | null>(null);
  const [savedMap, setSavedMap] = useState<Record<string, string>>({});
  const [usedSavedMap, setUsedSavedMap] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Deck imports (PowerPoint/PDF): slide photos waiting to upload, and what was read.
  const [deckMode, setDeckMode] = useState(false);
  // The file being imported, for the import history (migration 068).
  const [sourceFile, setSourceFile] = useState('');
  const [historyKey, setHistoryKey] = useState(0);
  const [deckPhotos, setDeckPhotos] = useState<Record<string, { blob: Blob; url: string }>>({});
  const [deckSummary, setDeckSummary] = useState<{ file: string; slides: number; boards: number; skipped: number[] } | null>(null);
  const [deckProgress, setDeckProgress] = useState('');
  // Every large picture on each slide (by slide number), read for GPS stamps.
  const slidePhotos = useRef<Record<number, Blob[]>>({});
  const [stampProgress, setStampProgress] = useState<{ done: number; total: number } | null>(null);
  // Photo being reframed: its key in deckPhotos (a row's own id when the slide had no photo).
  const [cropping, setCropping] = useState<{ key: string; rowId?: string; title: string } | null>(null);
  // Photo-by-photo check before publishing: open at an index, and which rows are approved.
  const [reviewAt, setReviewAt] = useState<number | null>(null);
  const [approvedPhotos, setApprovedPhotos] = useState<Set<string>>(new Set());
  function savePhoto(key: string, blob: Blob, rowId?: string) {
    const url = URL.createObjectURL(blob);
    setDeckPhotos(prev => {
      if (prev[key]) URL.revokeObjectURL(prev[key].url);
      return { ...prev, [key]: { blob, url } };
    });
    if (rowId) setRows(prev => prev.map(r => r._id === rowId ? { ...r, photo_key: key } : r));
    setCropping(null);
  }

  function removePhoto(key: string) {
    setDeckPhotos(prev => {
      if (!prev[key]) return prev;
      URL.revokeObjectURL(prev[key].url);
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setCropping(null);
  }
  // Sales contact for every board in this import (a sheet's own contact columns win).
  const [importContactName, setImportContactName] = useState('');
  const [importContactPhone, setImportContactPhone] = useState('');
  const [importContactEmail, setImportContactEmail] = useState('');
  const importEmailBad = !!importContactEmail.trim() && !EMAIL_RE.test(importContactEmail.trim());
  const [contactFromDeck, setContactFromDeck] = useState(false);
  // Admin mode: our team imports a deck or list for an owner, or as unclaimed boards.
  const [adminMode, setAdminMode] = useState(false);
  const [owners, setOwners] = useState<OwnerAccount[]>([]);
  const [knownOwnerNames, setKnownOwnerNames] = useState<string[]>([]);
  const [adminOwner, setAdminOwner] = useState<OwnerChoice>({ ownerId: null, ownerName: '' });
  const [adminSource, setAdminSource] = useState('');
  const [adminVerification, setAdminVerification] = useState<'pending' | 'verified'>('pending');
  // Re-uploading a deck imported before: its boards are updated, not added again.
  const [sources, setSources] = useState<{ source: string; count: number }[]>([]);
  const [replaceSource, setReplaceSource] = useState('');

  // Load owner's existing boards for dedup
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      const uid = session?.user?.id;
      if (!uid) return;
      const { data: me } = await supabase.from('profiles').select('role').eq('id', uid).maybeSingle();
      if ((me as { role?: string } | null)?.role === 'admin') {
        setAdminMode(true);
        supabase.rpc('admin_media_owners').then(({ data, error }) => { if (!error) setKnownOwnerNames(((data ?? []) as { name: string }[]).map(o => o.name)); });
        const { data } = await supabase.from('profiles').select('id, full_name, company_name, email').eq('role', 'owner').order('company_name');
        setOwners(((data as { id: string; full_name: string | null; company_name: string | null; email: string | null }[]) || [])
          .map(o => ({ id: o.id, label: o.company_name || o.full_name || o.email || o.id, email: o.email })));
        return;
      }
      // A marketer or owner admin imports for their owner company (migration 035).
      supabase.rpc('owner_company_of', { p_uid: uid }).then(({ data: company }) => {
        const ownerId = (company as string | null) ?? uid;
        setOwnerCompanyId(ownerId);
        supabase.from('owner_import_mappings').select('mapping').eq('owner_id', ownerId).maybeSingle()
          .then(({ data }) => setSavedMap(((data as { mapping?: Record<string, string> } | null)?.mapping) ?? {}));
      });
    });
  }, []);

  // Admin mode: earlier uploads for the chosen owner (or unclaimed boards), so a re-upload can replace one.
  useEffect(() => {
    if (!adminMode) return;
    const q = supabase.from('boards').select('source').not('source', 'is', null).limit(5000);
    (adminOwner.ownerId ? q.eq('owner_id', adminOwner.ownerId) : q.is('owner_id', null)).then(({ data }) => {
      const counts = new Map<string, number>();
      for (const r of (data as { source: string }[]) ?? []) counts.set(r.source, (counts.get(r.source) ?? 0) + 1);
      setSources([...counts].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count));
    });
  }, [adminMode, adminOwner.ownerId]);

  // ── File upload & parse ─────────────────────────────────────────────────

  // An owner's deck: each slide (or PDF page) becomes a row, read by rules in
  // src/lib/deck-import. Nothing is guessed; the review step shows what's missing.
  async function handleDeck(file: File) {
    setParsing(true);
    setDeckProgress('Opening the deck…');
    try {
      const slides = await readDeck(file, (done, total) => setDeckProgress(`Reading slide ${done} of ${total}…`));
      const fallback = deckCity(slides.map(sl => sl.lines.join('\n')));
      // The deck's own contact (usually its last slide) fills empty contact fields.
      const deckContact = findContact(slides.map(sl => sl.lines));
      if (deckContact && !importContactName.trim() && !importContactPhone.trim()) {
        setImportContactName(deckContact.name);
        setImportContactPhone(deckContact.phone);
        if (deckContact.email && !importContactEmail.trim()) setImportContactEmail(deckContact.email);
        setContactFromDeck(true);
      }
      Object.values(deckPhotos).forEach(ph => URL.revokeObjectURL(ph.url));
      const photos: Record<string, { blob: Blob; url: string }> = {};
      const out: Record<string, unknown>[] = [];
      const skipped: number[] = [];
      // Lines repeated on most slides (a tagline, "SINCE 1976") are not board details.
      const boilerplate = deckBoilerplate(slides.map(sl => sl.lines));
      slidePhotos.current = Object.fromEntries(slides.map(sl => [sl.index, sl.photos]));
      for (const sl of slides) {
        const board = extractBoard(withoutBoilerplate(sl.lines, boilerplate));
        if (!board) { skipped.push(sl.index); continue; }
        if (!board.City && fallback) { board.City = fallback.city; if (!board.State) board.State = fallback.state; }
        const key = sl.image ? `slide-${sl.index}` : '';
        if (sl.image) photos[key] = { blob: sl.image, url: URL.createObjectURL(sl.image) };
        out.push({ ...board, __slide: sl.index, __photo: key });
      }
      if (out.length === 0) {
        toastError(slides.length === 0 ? 'No slides found in this file' : 'No boards found in this deck. If its slides are pictures of text (scanned), the text can’t be read. Use the spreadsheet template instead.');
        return;
      }
      setDeckPhotos(photos);
      setDeckMode(true);
      setDeckSummary({ file: file.name, slides: slides.length, boards: out.length, skipped });
      setApprovedPhotos(new Set());
      setRawHeaders([...DECK_COLUMNS]);
      setRawRows(out);
      setTruncated(false);
      setUsedSavedMap(false);
      setColMap(DECK_COLUMN_MAP);
      if (adminMode && !adminSource.trim()) setAdminSource(`${file.name.replace(/\.[^.]+$/, '')} (deck)`.slice(0, 200));
      if (adminMode && !replaceSource) {
        const first = (t: string) => t.toLowerCase().match(/[a-z0-9]+/)?.[0] ?? '';
        const same = sources.find(x => first(x.source) && first(x.source) === first(file.name));
        if (same) setReplaceSource(same.source);
      }
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not read that deck');
    } finally {
      setParsing(false);
      setDeckProgress('');
    }
  }

  async function handleFile(file: File) {
    setSourceFile(file.name);
    if (DECK_EXT.test(file.name)) return handleDeck(file);
    setDeckMode(false);
    setDeckSummary(null);
    setParsing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/import-boards/parse', {
        method: 'POST',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
        body: form,
      });
      const data = await res.json();
      if (!res.ok) { toastError(data.error || 'Parse failed'); return; }

      // Start from auto-detection, then prefer what this owner chose last time
      // for any of their headers that appear again in this file.
      const auto = buildAutoMap(data.headers);
      // Read the saved mapping now rather than trusting state loaded on mount:
      // a file dropped straight after the page opens would otherwise miss it.
      let saved = savedMap;
      if (session?.user) {
        const { data: company } = await supabase.rpc('owner_company_of', { p_uid: session.user.id });
        const { data: row } = await supabase.from('owner_import_mappings').select('mapping')
          .eq('owner_id', (company as string | null) ?? session.user.id).maybeSingle();
        saved = ((row as { mapping?: Record<string, string> } | null)?.mapping) ?? savedMap;
      }
      const remembered = Object.fromEntries(Object.entries(saved).filter(([, header]) => (data.headers as string[]).includes(header)));
      setUsedSavedMap(Object.keys(remembered).length > 0);
      setColMap({ ...auto, ...remembered });
      // Rows show only once the column matches are ready, so "Map columns"
      // can't be clicked with an empty mapping.
      setRawHeaders(data.headers);
      setRawRows(data.rows);
      setTruncated(data.truncated);
    } catch {
      toastError('Failed to read file');
    } finally {
      setParsing(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  // ── Step 2 → 3: validate ────────────────────────────────────────────────

  function applyMapping() {
    const required = FIELD_DEFS.filter(f => f.required).map(f => f.field);
    for (const f of required) {
      if (!colMap[f]) { toastError(`Please map the "${FIELD_DEFS.find(d => d.field === f)?.label}" column`); return; }
    }
    // Remember this mapping for the owner's next import (spreadsheets only).
    if (ownerCompanyId && !deckMode) {
      const mapping = Object.fromEntries(Object.entries(colMap).filter(([, header]) => !!header));
      supabase.from('owner_import_mappings').upsert({ owner_id: ownerCompanyId, mapping, updated_at: new Date().toISOString() })
        .then(({ error }) => { if (!error) setSavedMap(mapping); });
    }
    const validated = validateRows(rawRows, colMap);
    setRows(validated);
    setStep(3);
    setGeocodingDone(false);
    geocodeAbort.current = false;
    // Look for boards already listed, then find pins in the background.
    runMatching(validated)
      .then(() => runStamps(validated), () => runStamps(validated))
      .then(found => runGeocode(validated.filter(r => !found.has(r._id))));
  }

  // ── GPS stamps on deck photos ───────────────────────────────────────────

  /** Reads the GPS printed on each slide's photos; returns the rows that got a pin this way. */
  async function runStamps(initial: ImportRow[]): Promise<Set<string>> {
    const found = new Set<string>();
    const todo = initial.filter(r => r.from_slide && r.status !== 'skip' && r.latitude == null && slidePhotos.current[r.row_no]?.length);
    if (!todo.length) return found;
    setStampProgress({ done: 0, total: todo.length });
    try {
      for (let k = 0; k < todo.length; k++) {
        if (geocodeAbort.current) break;
        const row = todo[k];
        const g = await gpsFromPhotos(slidePhotos.current[row.row_no], () => geocodeAbort.current);
        const centre = row.city ? cityCentre(row.city) : null;
        if (g && centre && metres(g.lat, g.lng, centre[0], centre[1]) > 80_000) {
          // A misread digit or a photo from elsewhere: don't pin it.
          setRows(prev => prev.map(r => r._id === row._id ? {
            ...r, issues: [...r.issues, `Photo stamp reads ${g.lat}, ${g.lng}, which is far from ${row.city}. Not used`],
            status: r.status === 'ready' ? 'warning' : r.status,
          } : r));
        } else if (g) {
          found.add(row._id);
          setRows(prev => prev.map(r => r._id === row._id ? { ...r, latitude: g.lat, longitude: g.lng, geocoded: false, pin_from_photo: true } : r));
          toastSuccess(`📍 Slide ${row.row_no}: location found on the photo`);
        }
        setStampProgress({ done: k + 1, total: todo.length });
      }
    } catch {
      toastError('Could not read the GPS on the photos. Pins will come from the addresses.');
    } finally {
      setStampProgress(null);
      stopPhotoReader();
    }
    return found;
  }

  // ── Boards already listed ───────────────────────────────────────────────

  async function runMatching(initial: ImportRow[]) {
    setMatching(true);
    setLeftover(0);
    try {
      const { data } = await supabase.from('boards')
        .select(`id, name, address, city, format, width, height, latitude, longitude, photo_urls, owner_id${adminMode ? ', source' : ''}`)
        .limit(5000);
      const candidates = (data ?? []) as unknown as Candidate[];
      if (!candidates.length) return;
      const canUpdate = (c: Candidate) => adminMode || (!!ownerCompanyId && c.owner_id === ownerCompanyId);
      const previous = adminMode && replaceSource
        ? new Set(candidates.filter(c => c.source === replaceSource && (adminOwner.ownerId ? c.owner_id === adminOwner.ownerId : !c.owner_id)).map(c => c.id))
        : undefined;
      // Photo fingerprints: this file's photos, and listed boards that could be the same ones.
      const cities = new Set(initial.map(r => r.city.trim().toLowerCase()).filter(Boolean));
      const prints = new Map<string, string>();
      const toPrint = candidates.filter(c => c.photo_urls?.[0] && (previous?.has(c.id) || (canUpdate(c) && cities.has((c.city ?? '').trim().toLowerCase())))).slice(0, 400);
      await eachLimit(toPrint, 6, async c => { const fp = await photoPrint(c.photo_urls![0]); if (fp) prints.set(c.id, fp); });
      const rowPrints = new Map<string, string>();
      await eachLimit(initial.filter(r => r.photo_key && deckPhotos[r.photo_key]), 6, async r => {
        const fp = await photoPrint(deckPhotos[r.photo_key].blob); if (fp) rowPrints.set(r._id, fp);
      });
      const usable = initial.filter(r => r.status !== 'skip');
      const found = findMatches(usable.map(r => ({ ...r, print: rowPrints.get(r._id) ?? null })), candidates, { prints, canUpdate, previous });
      if (previous) setLeftover([...previous].filter(id => ![...found.values()].some(m => m.id === id)).length);
      setRows(prev => prev.map(r => {
        const m = found.get(r._id);
        if (!m) return r;
        // Re-uploading a deck: a board from another deck that only looks alike
        // (name or pin, not the same photo) is probably a different owner's
        // board on the same road. It's shown, but added as new unless chosen.
        const otherDeck = !!previous && !previous.has(m.id) && m.why !== 'Same photo';
        // Paired only by city, size and type: shown, never updated without a choice.
        const loose = m.why.startsWith('Same city');
        return { ...r, match: m, action: !m.canUpdate ? 'skip' : otherDeck || loose ? 'new' : 'update' };
      }));
    } catch {
      toastError('Could not check for boards already listed. Each board will be added as new.');
    } finally {
      setMatching(false);
    }
  }

  // ── Geocoding ───────────────────────────────────────────────────────────

  // No GPS and the address could not be found: the board still imports, just without a map pin.
  function markNotLocated(id: string) {
    setRows(prev => prev.map(r => r._id === id ? {
      ...r, geocoding: false, geocode_confidence: 'failed',
      issues: [...r.issues, 'No GPS and the address could not be located — imports without a map pin'],
      status: r.status === 'ready' ? 'warning' : r.status,
    } : r));
  }

  const runGeocode = useCallback(async (initialRows: ImportRow[]) => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    const toGeocode = initialRows.filter(r => r.selected && !r.latitude && !r.longitude && (r.city || r.address));

    for (const row of toGeocode) {
      if (geocodeAbort.current) break;
      setRows(prev => prev.map(r => r._id === row._id ? { ...r, geocoding: true } : r));
      try {
        // Landmarks, junctions and markets from the address, searched near the board's city.
        const hit = await geocodeBoard({ address: row.address || row.name, name: row.name, area: row.area, city: row.city, state: row.state }, token);
        if (hit && hit.kind !== 'place') {
          // Only the area or the city was found: that is not where the board stands.
          setRows(prev => prev.map(r => r._id === row._id ? {
            ...r, geocoding: false, geocode_confidence: 'failed',
            issues: [...r.issues, `No exact spot found (only ${hit.kind === 'city' ? 'the city' : `the area, ${hit.label.replace(/ \(area\)$/, '')}`}). Imports without a pin — add GPS or set the pin later`],
            status: r.status === 'ready' ? 'warning' : r.status,
          } : r));
        } else if (hit) {
          const note = hit.confidence === 'high'
            ? `Pin placed at "${hit.label}" from the address (no GPS given). Check it on the map`
            : `Pin is a rough guess ("${hit.label}"). Drag it to the right spot on the map`;
          setRows(prev => prev.map(r => r._id === row._id ? {
            ...r, latitude: hit.lat, longitude: hit.lng, geocoded: true, geocoding: false,
            geocode_confidence: hit.confidence,
            issues: [...r.issues, note], status: r.status === 'ready' ? 'warning' : r.status,
          } : r));
        } else {
          markNotLocated(row._id);
        }
      } catch {
        markNotLocated(row._id);
      }
      // Stay polite to the free map search services.
      await new Promise(res => setTimeout(res, 250));
    }
    setGeocodingDone(true);
  }, []);

  // ── Inline editing ─────────────────────────────────────────────────────

  function startEdit(id: string, field: string, value: string) {
    setEditingId(id); setEditField(field); setEditValue(value);
  }

  function commitEdit() {
    if (!editingId || !editField) return;
    setRows(prev => prev.map(r => {
      if (r._id !== editingId) return r;
      const updated = { ...r };
      if (editField === 'name') updated.name = editValue;
      if (editField === 'city') updated.city = editValue;
      if (editField === 'format') {
        updated.format_raw = editValue;
        updated.format = normalizeFormat(editValue) ?? editValue;
      }
      if (editField === 'asking_rate') {
        updated.asking_rate_raw = editValue;
        updated.asking_rate = parseRate(editValue);
      }
      // Re-evaluate the four editable fields with the same rules as the first
      // pass, and keep every other note (GPS, pin confidence, duplicates).
      const fieldIssue = (i: string) => /^(Missing (board name|city|format)|Unknown format|Could not read the rate)/.test(i)
        || (editField === 'format' && i.startsWith('Board type not stated'));
      const issues: string[] = [];
      if (!updated.name) issues.push('Missing board name');
      if (!updated.city) issues.push('Missing city');
      if (updated.asking_rate_raw && !updated.asking_rate) issues.push(`Could not read the rate "${updated.asking_rate_raw}" — imports without a rate`);
      if (!updated.format_raw) issues.push('Missing format');
      else if (!normalizeFormat(updated.format)) issues.push(`Unknown format "${updated.format}" — select manually`);
      const hasHard = !updated.name || !updated.city || !normalizeFormat(updated.format);
      updated.issues = [...issues, ...r.issues.filter(i => !fieldIssue(i))];
      updated.status = hasHard ? 'skip' : (updated.issues.length > 0 ? 'warning' : 'ready');
      // A row that was unimportable and has just been fixed is included again.
      if (r.status === 'skip' && !hasHard) updated.selected = true;
      return updated;
    }));
    setEditingId(null); setEditField(null);
  }

  // ── Publish ─────────────────────────────────────────────────────────────

  async function publish() {
    geocodeAbort.current = true;
    setPublishing(true);
    setPublishProgress(0);

    // A row is only sent if its format is one the platform knows — never defaulted.
    const importable = (r: ImportRow) => r.selected && r.status !== 'skip' && r.action !== 'skip' && !!normalizeFormat(r.format);
    const selected = rows.filter(importable);
    const skipped: ImportRow[] = rows.filter(r => !importable(r)).map(r => (
      r.selected && r.status !== 'skip' && r.action === 'skip' && r.match ? { ...r, issues: [`Not added: already listed as "${r.match.name}"`, ...r.issues] }
        : r.issues.length ? r : { ...r, issues: ['Deselected by you'] }));
    const BATCH = 50;
    let inserted = 0;
    let updated = 0;
    // One import record for the whole file: the first batch opens it, the rest join it.
    // null = no record (the server couldn't open one); imports still go ahead.
    let importBatchId: string | null | undefined;
    const batchMeta = () => importBatchId === undefined
      ? { fileName: sourceFile || deckSummary?.file || '', fileKind: deckMode ? 'deck' : 'spreadsheet', totalRows: rows.length }
      : importBatchId ? { id: importBatchId } : undefined;

    for (let i = 0; i < selected.length; i += BATCH) {
      let batchRows = selected.slice(i, i + BATCH);
      // Deck photos upload now, just before their boards are saved.
      // Three at a time with retries: sending 50 at once on a weak connection
      // lost most photos, and those boards went live with no picture.
      const photoUrl: Record<string, string> = {};
      const withPhoto = batchRows.filter(r => r.photo_key && deckPhotos[r.photo_key]);
      await eachLimit(withPhoto, 3, async r => {
        for (let attempt = 0; attempt < 4 && !photoUrl[r._id]; attempt++) {
          if (attempt) await new Promise(res => setTimeout(res, 800 * 2 ** attempt));
          const path = `boards/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
          const { data: up } = await supabase.storage.from('board-photos').upload(path, deckPhotos[r.photo_key].blob, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false });
          if (up) photoUrl[r._id] = supabase.storage.from('board-photos').getPublicUrl(up.path).data.publicUrl;
        }
      });
      // A board whose photo would not upload is held back, not published blank.
      const photoFailed = withPhoto.filter(r => !photoUrl[r._id]);
      if (photoFailed.length) {
        skipped.push(...photoFailed.map(r => ({ ...r, issues: ['Not saved — its photo did not upload (weak connection). Import this board again', ...r.issues] })));
        const failedIds = new Set(photoFailed.map(r => r._id));
        batchRows = batchRows.filter(r => !failedIds.has(r._id));
        if (!batchRows.length) { setPublishProgress(Math.round(((i + Math.min(BATCH, selected.length - i)) / selected.length) * 100)); continue; }
      }
      const toPayload = (r: ImportRow) => ({
        name: r.name,
        address: r.address,
        city: r.city,
        area: r.area,
        state: r.state,
        illuminated: r.illuminated,
        format: normalizeFormat(r.format)!,
        width: r.width,
        height: r.height,
        asking_rate: r.asking_rate,
        latitude: r.latitude,
        longitude: r.longitude,
        notes: r.notes,
        ...(r.face_count ? { face_count: r.face_count } : {}),
        contact_name: r.contact_name || importContactName.trim() || null,
        contact_phone: r.contact_phone || importContactPhone.trim() || null,
        contact_email: r.contact_email || (importEmailBad ? '' : importContactEmail.trim().toLowerCase()) || null,
        ...(photoUrl[r._id] ? { photo_urls: [photoUrl[r._id]] } : {}),
      });
      const isUpdate = (r: ImportRow) => r.action === 'update' && !!r.match;
      const batch = batchRows.filter(r => !isUpdate(r)).map(toPayload);
      const updates = batchRows.filter(isUpdate).map(r => ({ id: r.match!.id, row: toPayload(r) }));

      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch('/api/import-boards', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          },
          body: JSON.stringify(adminMode
            ? { rows: batch, updates, importBatch: batchMeta(), admin: { ownerId: adminOwner.ownerId, ownerName: adminOwner.ownerId ? null : adminOwner.ownerName.trim() || null, source: adminSource.trim(), verification: adminVerification } }
            : { rows: batch, updates, importBatch: batchMeta() }),
        });
        const data = await res.json();
        if (importBatchId === undefined && 'importBatchId' in data) importBatchId = data.importBatchId ?? null;
        inserted += data.inserted ?? 0;
        updated += data.updated ?? 0;
        // A rejected batch is reported row by row, not swallowed.
        // The server saves rows one by one when a batch is rejected, and says
        // which new rows failed (by position in `batch`) and why.
        const failedIds = new Set<string>(data.updateFailed ?? []);
        const newRows = batchRows.filter(r => !isUpdate(r));
        const rowError = new Map<ImportRow, string>();
        const perRow = Array.isArray(data.failedRows) ? (data.failedRows as { index: number; error: string }[]) : null;
        if (perRow) perRow.forEach(f => { const r = newRows[f.index]; if (r) rowError.set(r, f.error); });
        const reason = (r: ImportRow): string | null => {
          if (isUpdate(r)) return failedIds.has(r.match!.id) || (!res.ok && !data.updated) ? (data.error ?? 'the server rejected this update') : null;
          if (perRow) return rowError.get(r) ?? null;
          // Older server reply or an outage: nothing in this batch was saved.
          return !res.ok || (batch.length > 0 && !data.inserted) ? (data.error ?? 'the server rejected this batch') : null;
        };
        skipped.push(...batchRows.flatMap(r => { const why = reason(r); return why ? [{ ...r, issues: [...r.issues, `Not saved — ${why}`] }] : []; }));
      } catch {
        skipped.push(...batchRows.map(r => ({ ...r, issues: [...r.issues, 'Not saved — connection problem, try importing these rows again'] })));
      }

      setPublishProgress(Math.round(((i + Math.min(BATCH, selected.length - i)) / selected.length) * 100));
    }

    // Close the import record with every row that was not saved and why
    // (rows the owner chose to leave out are not failures).
    if (importBatchId) {
      const failedRows = skipped
        .filter(r => !(r.issues.length === 1 && r.issues[0] === 'Deselected by you'))
        .map(r => ({ row_no: r.row_no, name: r.name, city: r.city, reason: r.issues.join('; ') }));
      try {
        const { data: { session } } = await supabase.auth.getSession();
        await fetch('/api/import-boards', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
          body: JSON.stringify({ importBatchId, failedRows }),
        });
      } catch { /* the boards are saved; only the history entry stays open */ }
    }

    setPublishResult({ inserted, updated, skipped });
    setPublishing(false);
    setHistoryKey(k => k + 1);
    toastSuccess([inserted ? `${inserted} added` : '', updated ? `${updated} updated` : ''].filter(Boolean).join(' · ') || 'Nothing was saved');
  }

  function downloadSkipReport() {
    if (!publishResult) return;
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      'Row,Name,Address,City,Format,Rate,Reason',
      ...publishResult.skipped.map(r =>
        [r.row_no, r.name, r.address, r.city, r.format, r.asking_rate ?? '', r.issues.join('; ')].map(cell).join(',')
      ),
    ];
    // BOM so Excel opens ₦ and accented names correctly.
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = 'import-skip-report.csv'; document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }

  // ── Derived stats ────────────────────────────────────────────────────────

  const readyCount   = rows.filter(r => r.status === 'ready'   && r.selected).length;
  const warningCount = rows.filter(r => r.status === 'warning' && r.selected).length;
  // Every board that can be published, with its photo, for the photo check.
  const reviewItems: ReviewItem[] = deckMode ? rows.filter(r => r.status !== 'skip').map(r => ({
    id: r._id,
    url: r.photo_key && deckPhotos[r.photo_key] ? deckPhotos[r.photo_key].url : null,
    title: r.name,
    subtitle: [`Slide ${r.row_no}`, r.address && r.address !== r.name ? r.address : '', [r.area && r.area.length <= 40 ? r.area : '', r.city].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    details: [
      r.format ? r.format.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '',
      r.width && r.height ? `${r.width} × ${r.height} m` : '',
      r.asking_rate ? `₦${r.asking_rate.toLocaleString()}/month` : '',
      r.face_count && r.face_count > 1 ? `${r.face_count} faces` : '',
    ].filter(Boolean),
    included: r.selected,
  })) : [];
  const uncheckedPhotos = reviewItems.filter(it => it.included && !approvedPhotos.has(it.id)).length;
  const includedPhotos = reviewItems.filter(it => it.included).length;
  const skipCount    = rows.filter(r => r.status === 'skip').length;
  const selectedCount = rows.filter(r => r.selected && r.status !== 'skip' && r.action !== 'skip').length;
  const updateCount = rows.filter(r => r.selected && r.status !== 'skip' && r.action === 'update').length;
  const notAddedCount = rows.filter(r => r.selected && r.status !== 'skip' && r.action === 'skip' && r.match).length;
  const addCount = selectedCount - updateCount;
  const publishLabel = updateCount ? [addCount ? `add ${addCount}` : '', `update ${updateCount}`].filter(Boolean).join(', ') : `${selectedCount} boards`;
  const geocodingCount = rows.filter(r => r.geocoding).length;
  const photoPinCount = rows.filter(r => r.pin_from_photo).length;
  const geocodedCount  = rows.filter(r => r.geocoded).length;
  const needsGeocode   = rows.filter(r => r.selected && !r.latitude && !r.longitude).length;

  const mapBoards = rows
    .filter(r => r.selected && r.status !== 'skip' && r.latitude && r.longitude)
    .map(r => ({
      id: r._id,
      name: r.name,
      city: r.city,
      format: r.format,
      asking_rate: r.asking_rate,
      lat: r.latitude!,
      lng: r.longitude!,
      geocoded: r.geocoded,
      status: r.status as 'ready' | 'warning',
    }));

  // ── Render ───────────────────────────────────────────────────────────────

  const cardStyle: React.CSSProperties = {
    background: '#fff', border: '1px solid #E8EDF2', borderRadius: 16,
    padding: '2rem', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
  };
  const btnPrimary: React.CSSProperties = {
    padding: '10px 22px', borderRadius: 9, border: 'none',
    background: '#1B4F8A', color: '#fff', fontWeight: 600, fontSize: '0.875rem',
    cursor: 'pointer', fontFamily: 'inherit',
  };
  const btnSecondary: React.CSSProperties = {
    padding: '10px 22px', borderRadius: 9, border: '1px solid #E2E8F0',
    background: '#fff', color: '#374151', fontWeight: 600, fontSize: '0.875rem',
    cursor: 'pointer', fontFamily: 'inherit',
  };

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 0 40px' }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
        .imp-row:hover { background: #F8FAFC !important; }
        .imp-cell-edit:hover { background: #EFF6FF; cursor: text; border-radius: 4px; }
        .imp-photo-edit { position: absolute; inset: auto 0 0 0; background: rgba(15,23,42,0.68); color: #fff; font-size: 10px; font-weight: 600; line-height: 1.6; text-align: center; opacity: 0; transition: opacity .15s; }
        .imp-photo-btn:hover .imp-photo-edit, .imp-photo-btn:focus-visible .imp-photo-edit { opacity: 1; }
        @media (hover: none) { .imp-photo-edit { opacity: 1; } }
      `}</style>

      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <button onClick={() => router.push(adminMode ? '/dashboard/admin?tab=inventory' : '/dashboard/owner')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', fontFamily: 'inherit', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: 4, padding: '2px 0', marginBottom: 8 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          {adminMode ? 'Inventory' : 'My Boards'}
        </button>
        <h1 style={{ fontSize: '1.375rem', fontWeight: 700, color: '#0F172A', letterSpacing: '-0.025em', margin: '0 0 4px' }}>
          Bulk Board Importer
        </h1>
        <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>
          {adminMode
            ? "Load a media owner's deck or list. Boards are saved under the owner you choose, or as unclaimed for the owner to claim later."
            : 'List hundreds of boards in minutes — upload your spreadsheet, map columns, review, and publish.'}
        </p>
      </div>

      {!adminMode && <OwnerApprovalNotice />}

      {adminMode && (
        <div data-admin-import style={{ ...cardStyle, marginBottom: 16, background: '#F8FAFC' }}>
          <h2 style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 12px' }}>Importing as admin</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ gridColumn: '1 / -1', fontSize: '0.75rem', fontWeight: 600, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
              Owner
              <OwnerPicker owners={owners} knownNames={knownOwnerNames} value={adminOwner} onChange={setAdminOwner} disabled={step > 1} compact />
            </div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
              Source (required)
              <input value={adminSource} onChange={e => setAdminSource(e.target.value)} placeholder="e.g. Sule Outdoor deck, Oct 2026" maxLength={200}
                style={{ padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem' }} />
            </label>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
              Verification
              <select value={adminVerification} onChange={e => setAdminVerification(e.target.value as 'pending' | 'verified')}
                style={{ padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem', background: '#fff' }}>
                <option value="pending">Not yet verified</option>
                <option value="verified">Verified by our team</option>
              </select>
            </label>
            {sources.length > 0 && (
              <label data-replace-source style={{ gridColumn: '1 / -1', fontSize: '0.75rem', fontWeight: 600, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Uploaded before?
                <select value={replaceSource} onChange={e => setReplaceSource(e.target.value)} disabled={step > 1}
                  style={{ padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem', background: '#fff' }}>
                  <option value="">No, these are new boards</option>
                  {sources.map(x => <option key={x.source} value={x.source}>Yes, update the {x.count} boards from “{x.source}”</option>)}
                </select>
                <span style={{ fontWeight: 400, color: '#94A3B8', fontSize: '0.6875rem' }}>Boards already listed are found by photo, pin and name, and updated instead of added twice.</span>
              </label>
            )}
            <div data-import-contact style={{ gridColumn: '1 / -1', borderTop: '1px solid #E2E8F0', paddingTop: 12, marginTop: 2 }}>
              <p style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', margin: '0 0 8px' }}>Sales contact for these boards</p>
              <SavedContacts
                ownerKey={ownerContactKey(adminOwner.ownerId, adminOwner.ownerName)}
                ownerLabel={adminOwner.ownerId ? owners.find(o => o.id === adminOwner.ownerId)?.label ?? 'this owner' : adminOwner.ownerName.trim()}
                name={importContactName}
                phone={importContactPhone}
                onUse={(n, ph) => { setImportContactName(n); setImportContactPhone(ph); setContactFromDeck(false); }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                <input value={importContactName} onChange={e => { setImportContactName(e.target.value); setContactFromDeck(false); }} placeholder="Contact name, e.g. Chidi Okafor" maxLength={120} aria-label="Sales contact name"
                  style={{ padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem' }} />
                <input value={importContactPhone} onChange={e => { setImportContactPhone(e.target.value); setContactFromDeck(false); }} placeholder="WhatsApp / phone, e.g. 08012345678" maxLength={40} type="tel" aria-label="Contact WhatsApp or phone number"
                  style={{ padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem' }} />
                <input value={importContactEmail} onChange={e => { setImportContactEmail(e.target.value); setContactFromDeck(false); }} placeholder="Email, e.g. sales@company.ng" maxLength={200} type="email" aria-label="Contact email" aria-invalid={importEmailBad}
                  style={{ padding: '8px 10px', border: `1px solid ${importEmailBad ? '#FCA5A5' : '#E2E8F0'}`, borderRadius: 8, fontFamily: 'inherit', fontSize: '0.8125rem' }} />
              </div>
              {importEmailBad && <p data-email-bad style={{ fontSize: '0.6875rem', color: '#DC2626', margin: '6px 0 0' }}>That email doesn&apos;t look right. Fix it, or it won&apos;t be saved.</p>}
              <p style={{ fontSize: '0.6875rem', color: contactFromDeck ? '#6D28D9' : '#94A3B8', margin: '6px 0 0' }}>
                {contactFromDeck
                  ? 'Found in the deck. Check it. It goes on every board in this import and is saved for this owner.'
                  : 'Goes on every board in this import and is saved for this owner. A spreadsheet with its own contact columns uses those instead.'}
                {' '}The email is saved on the owner&apos;s contact, not shown to buyers, and nothing is sent to it.
              </p>
            </div>
          </div>
        </div>
      )}

      <Stepper step={step} />

      {/* ── Step 1: Upload ──────────────────────────────────────────────── */}
      {step === 1 && (
        <div style={cardStyle}>
          <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Upload a spreadsheet or an owner&apos;s deck</h2>
          <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: '0 0 20px', lineHeight: 1.5 }}>
            Spreadsheet: .xlsx, .xls, .csv (max 1,000 rows) · Deck: PowerPoint (.pptx) or PDF, one board per slide. We read each slide&apos;s location, size, type, lighting, rate and GPS, and use its picture as the board photo.
          </p>

          {/* Drop zone */}
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: '2px dashed #CBD5E1', borderRadius: 12, padding: '3rem 2rem',
              textAlign: 'center', cursor: 'pointer', background: '#F8FAFC',
              transition: 'border-color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.borderColor = '#1B4F8A'; (e.currentTarget as HTMLDivElement).style.background = '#EFF6FF'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = '#CBD5E1'; (e.currentTarget as HTMLDivElement).style.background = '#F8FAFC'; }}
          >
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.pptx,.pdf" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            {parsing ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 28, height: 28, border: '3px solid #E2E8F0', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                <span style={{ fontSize: '0.875rem', color: '#64748B' }}>{deckProgress || 'Parsing file…'}</span>
              </div>
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="1.5" style={{ marginBottom: 12 }}>
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/>
                </svg>
                <p style={{ margin: 0, fontWeight: 600, color: '#374151', fontSize: '0.9375rem' }}>
                  {rawRows.length > 0 ? 'Replace file' : 'Drop your spreadsheet or deck here'}
                </p>
                <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: '#94A3B8' }}>or click to browse</p>
              </>
            )}
          </div>

          {/* Template download */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
            <a href="/api/import-boards/template" style={{ fontSize: '0.8125rem', color: '#1B4F8A', fontWeight: 500, textDecoration: 'none' }}>
              Download blank template (.xlsx)
            </a>
            <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>— 15 columns, 4 example rows, instructions sheet</span>
          </div>

          {rawRows.length === 0 && !parsing && <ImportHistory refreshKey={historyKey} adminView={adminMode} />}

          {deckMode && deckSummary && (
            <div data-deck-summary style={{ marginTop: 20, background: '#F5F3FF', border: '1px solid #DDD6FE', borderRadius: 10, padding: '12px 14px' }}>
              <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600, color: '#4C1D95' }}>
                Found {deckSummary.boards} board{deckSummary.boards === 1 ? '' : 's'} in {deckSummary.slides} slide{deckSummary.slides === 1 ? '' : 's'} of {deckSummary.file}
              </p>
              <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: '#6D28D9', lineHeight: 1.5 }}>
                {deckSummary.skipped.length > 0 ? `Skipped slide${deckSummary.skipped.length === 1 ? '' : 's'} ${deckSummary.skipped.slice(0, 12).join(', ')}${deckSummary.skipped.length > 12 ? '…' : ''} (no board details, e.g. cover or contact pages). ` : ''}
                Next you&apos;ll check every board, fill in anything the deck didn&apos;t say, and untick any that aren&apos;t boards.
              </p>
              {Object.keys(deckPhotos).length > 0 && (
                <div style={{ display: 'flex', gap: 6, marginTop: 10, overflowX: 'auto' }}>
                  {rawRows.slice(0, 8).map(r => deckPhotos[String(r.__photo)] && (
                    <button key={String(r.__slide)} type="button" className="imp-photo-btn" title="Frame this photo"
                      onClick={() => setCropping({ key: String(r.__photo), title: `Slide ${String(r.__slide)} · ${String(r['Board Name'] ?? '').trim() || 'board'}` })}
                      style={{ padding: 0, border: '1px solid #E9D5FF', borderRadius: 6, background: 'none', cursor: 'pointer', flexShrink: 0, position: 'relative', overflow: 'hidden', lineHeight: 0 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={deckPhotos[String(r.__photo)].url} alt={`Slide ${String(r.__slide)}`} style={{ width: 84, height: 56, objectFit: 'cover', display: 'block' }} />
                      <span className="imp-photo-edit">Edit</span>
                    </button>
                  ))}
                </div>
              )}
              {Object.keys(deckPhotos).length > 0 && (
                <p style={{ margin: '8px 0 0', fontSize: '0.6875rem', color: '#7C3AED' }}>Board not in frame? Tap a photo to crop, rotate or replace it. You can also do this in the next step.</p>
              )}
            </div>
          )}

          {/* Preview of parsed rows */}
          {rawRows.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#374151' }}>
                  Preview — {rawRows.length} rows detected {truncated ? '(capped at 1,000)' : ''}
                </span>
              </div>
              <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC' }}>
                      {rawHeaders.slice(0, 8).map(h => (
                        <th key={h} style={{ padding: '8px 10px', textAlign: 'left', color: '#64748B', fontWeight: 600, borderBottom: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                      {rawHeaders.length > 8 && <th style={{ padding: '8px 10px', color: '#94A3B8' }}>+{rawHeaders.length - 8} more</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rawRows.slice(0, 5).map((row, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        {rawHeaders.slice(0, 8).map(h => (
                          <td key={h} style={{ padding: '7px 10px', color: '#374151', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {String(row[h] ?? '')}
                          </td>
                        ))}
                        {rawHeaders.length > 8 && <td style={{ padding: '7px 10px', color: '#94A3B8' }}>…</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24 }}>
            <button
              style={{ ...btnPrimary, opacity: rawRows.length === 0 ? 0.4 : 1 }}
              disabled={rawRows.length === 0}
              onClick={() => {
                if (adminMode && !adminSource.trim()) { toastError('Add a source — where these boards came from'); return; }
                if (deckMode) applyMapping(); else setStep(2);
              }}
            >
              {deckMode ? 'Review boards →' : 'Map columns →'}
            </button>
          </div>
        </div>
      )}

      {/* ── Step 2: Column Mapping ──────────────────────────────────────── */}
      {step === 2 && (
        <div style={cardStyle}>
          <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Map your columns</h2>
          <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: '0 0 20px' }}>
            Tell us which of your spreadsheet columns maps to each board field. We auto-detected likely matches — correct any that are wrong.
            Your choices are remembered for your next import.
          </p>
          {usedSavedMap && (
            <p data-saved-mapping style={{ fontSize: '0.8125rem', color: '#065F46', background: '#ECFDF5', borderRadius: 8, padding: '8px 12px', margin: '-8px 0 16px' }}>
              Using the column mapping you saved last time. Check it still fits this file.
            </p>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {FIELD_DEFS.map(def => (
              <div key={def.field} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', alignItems: 'center', gap: 12, padding: '10px 14px', background: '#F8FAFC', borderRadius: 8 }}>
                <div>
                  <span style={{ fontWeight: 600, fontSize: '0.8125rem', color: '#374151' }}>{def.label}</span>
                  {def.required && <span style={{ marginLeft: 6, fontSize: '0.6875rem', color: '#DC2626', fontWeight: 600 }}>required</span>}
                </div>
                <select
                  value={colMap[def.field] || ''}
                  onChange={e => setColMap(prev => ({ ...prev, [def.field]: e.target.value }))}
                  style={{
                    padding: '7px 10px', borderRadius: 7, border: `1px solid ${!colMap[def.field] && def.required ? '#FCA5A5' : '#E2E8F0'}`,
                    fontSize: '0.8125rem', color: colMap[def.field] ? '#0F172A' : '#94A3B8',
                    background: '#fff', fontFamily: 'inherit', cursor: 'pointer',
                  }}
                >
                  <option value="">— skip this field —</option>
                  {rawHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
                {colMap[def.field] ? (
                  <span style={{ color: '#10B981', fontWeight: 700, fontSize: '1rem' }}>✓</span>
                ) : (
                  <span style={{ color: def.required ? '#FCA5A5' : '#CBD5E1', fontSize: '1rem' }}>○</span>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
            <button style={btnSecondary} onClick={() => setStep(1)}>← Back</button>
            <button style={btnPrimary} onClick={applyMapping}>Validate & Review →</button>
          </div>
        </div>
      )}

      {/* ── Step 3: Review ──────────────────────────────────────────────── */}
      {step === 3 && (
        <div style={{ animation: 'fadeUp 0.2s ease' }}>
          {/* Summary bar */}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { label: 'Ready', count: readyCount, color: '#10B981', bg: '#ECFDF5' },
              { label: 'Needs attention', count: warningCount, color: '#D97706', bg: '#FFFBEB' },
              { label: 'Will skip', count: skipCount, color: '#EF4444', bg: '#FEF2F2' },
            ].map(s => (
              <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: s.bg }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, display: 'inline-block' }} />
                <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: s.color }}>{s.count}</span>
                <span style={{ fontSize: '0.8125rem', color: '#64748B' }}>{s.label}</span>
              </div>
            ))}
            {matching && (
              <div data-matching style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#EFF6FF' }}>
                <div style={{ width: 12, height: 12, border: '2px solid #BFDBFE', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                <span style={{ fontSize: '0.8125rem', color: '#1B4F8A' }}>Checking boards already listed…</span>
              </div>
            )}
            {!matching && updateCount > 0 && (
              <div data-update-count style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#EFF6FF' }}>
                <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#1B4F8A' }}>{updateCount}</span>
                <span style={{ fontSize: '0.8125rem', color: '#64748B' }}>will update listed boards</span>
              </div>
            )}
            {!matching && notAddedCount > 0 && (
              <div data-not-added style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#FFFBEB' }}>
                <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#B45309' }}>{notAddedCount}</span>
                <span style={{ fontSize: '0.8125rem', color: '#64748B' }}>already listed — not added unless you continue</span>
              </div>
            )}
            {stampProgress && (
              <div data-stamp-progress style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#EFF6FF' }}>
                <div style={{ width: 12, height: 12, border: '2px solid #BFDBFE', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                <span style={{ fontSize: '0.8125rem', color: '#1B4F8A' }}>Reading GPS on photos {stampProgress.done}/{stampProgress.total}</span>
              </div>
            )}
            {photoPinCount > 0 && (
              <div data-photo-pins style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#ECFDF5' }}>
                <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#047857' }}>{photoPinCount}</span>
                <span style={{ fontSize: '0.8125rem', color: '#64748B' }}>pins read from photo stamps</span>
              </div>
            )}
            {geocodingCount > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8, background: '#EFF6FF' }}>
                <div style={{ width: 12, height: 12, border: '2px solid #BFDBFE', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                <span style={{ fontSize: '0.8125rem', color: '#1B4F8A' }}>Geocoding {geocodedCount}/{needsGeocode + geocodedCount}</span>
              </div>
            )}
            {geocodingDone && geocodedCount > 0 && (
              <div style={{ padding: '8px 14px', borderRadius: 8, background: '#FFFBEB', fontSize: '0.8125rem', color: '#92400E' }}>
                ⚠ {geocodedCount} geocoded — verify pins on the map
              </div>
            )}
          </div>

          {!matching && leftover > 0 && (
            <p data-leftover style={{ fontSize: '0.75rem', color: '#64748B', margin: '0 0 12px' }}>
              {leftover} board{leftover === 1 ? '' : 's'} from “{replaceSource}” {leftover === 1 ? 'was' : 'were'} not found in this file. {leftover === 1 ? 'It stays' : 'They stay'} as {leftover === 1 ? 'it is' : 'they are'}.
            </p>
          )}

          {deckMode && reviewItems.length > 0 && (
            <div data-photo-check style={{ ...cardStyle, marginBottom: 16, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderColor: uncheckedPhotos ? '#DDD6FE' : '#A7F3D0', background: uncheckedPhotos ? '#FAF5FF' : '#F0FDF4' }}>
              <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                {reviewItems.filter(it => it.url).slice(0, 3).map(it => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={it.id} src={it.url!} alt="" style={{ width: 46, height: 32, objectFit: 'cover', borderRadius: 4, border: '1px solid #E9D5FF' }} />
                ))}
              </div>
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700, color: uncheckedPhotos ? '#4C1D95' : '#065F46' }}>
                  {uncheckedPhotos ? 'Check the photos before publishing' : '✓ All photos checked'}
                </p>
                <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: uncheckedPhotos ? '#6D28D9' : '#047857' }}>
                  {`${includedPhotos - uncheckedPhotos} of ${includedPhotos} checked. Go through them one by one: crop, rotate or replace any that don’t show the board well.`}
                </p>
              </div>
              <button type="button" data-open-review style={{ ...btnPrimary, background: uncheckedPhotos ? '#7C3AED' : '#fff', color: uncheckedPhotos ? '#fff' : '#065F46', border: uncheckedPhotos ? 'none' : '1px solid #A7F3D0' }}
                onClick={() => { const first = reviewItems.findIndex(it => it.included && !approvedPhotos.has(it.id)); setReviewAt(first >= 0 ? first : 0); }}>
                {uncheckedPhotos === includedPhotos ? 'Check photos one by one →' : uncheckedPhotos ? 'Continue checking →' : 'Look again'}
              </button>
            </div>
          )}

          {/* Every row that is not clean, with its reason — nothing is dropped without saying why */}
          {rows.some(r => r.issues.length > 0) && (
            <details data-attention style={{ ...cardStyle, marginBottom: 16, padding: '12px 16px' }} open={skipCount > 0}>
              <summary style={{ cursor: 'pointer', fontSize: '0.8125rem', fontWeight: 700, color: '#0F172A' }}>
                {rows.filter(r => r.issues.length > 0).length} row{rows.filter(r => r.issues.length > 0).length !== 1 ? 's' : ''} need attention — see why
              </summary>
              <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 8 }}>
                {rows.filter(r => r.issues.length > 0).map(r => (
                  <p key={r._id} style={{ fontSize: '0.75rem', margin: '0 0 5px', color: r.status === 'skip' ? '#B91C1C' : '#92400E' }}>
                    <strong>{r.from_slide ? 'Slide' : 'Row'} {r.row_no}{r.name ? ` · ${r.name}` : ''}</strong> — {r.status === 'skip' ? 'will be skipped: ' : 'will import, but: '}{r.issues.join('; ')}
                  </p>
                ))}
              </div>
            </details>
          )}

          {/* Table */}
          <div style={{ ...cardStyle, padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '10px 12px', width: 36 }}>
                      <input type="checkbox"
                        checked={rows.filter(r => r.status !== 'skip').every(r => r.selected)}
                        onChange={e => setRows(prev => prev.map(r => r.status === 'skip' ? r : { ...r, selected: e.target.checked }))}
                      />
                    </th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600, width: 36 }}>St</th>
                    {deckMode && <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Photo</th>}
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Name</th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>City</th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Format</th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Rate</th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Coords</th>
                    <th style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 600 }}>Issues</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => {
                    const m = row.status !== 'skip' ? row.match : null;
                    const choices: [ImportRow['action'], string][] = m?.canUpdate
                      ? [['update', 'Update it'], ['new', 'Add as new'], ['skip', 'Don’t add']]
                      : [['new', 'Continue'], ['skip', 'Don’t continue']];
                    const statusColor = row.status === 'ready' ? '#10B981' : row.status === 'warning' ? '#D97706' : '#EF4444';
                    const isEditing = editingId === row._id;
                    return (
                      <Fragment key={row._id}>
                      <tr
                        className="imp-row"
                        style={{
                          borderBottom: '1px solid #F1F5F9',
                          opacity: row.status === 'skip' || !row.selected ? 0.5 : 1,
                          background: row.duplicate ? '#FFFBEB' : undefined,
                        }}
                      >
                        <td style={{ padding: '8px 12px' }}>
                          <input
                            type="checkbox"
                            checked={row.selected && row.status !== 'skip'}
                            disabled={row.status === 'skip'}
                            onChange={e => setRows(prev => prev.map(r => r._id === row._id ? { ...r, selected: e.target.checked } : r))}
                          />
                        </td>
                        <td style={{ padding: '8px' }}>
                          <span title={row.status} style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: statusColor }} />
                        </td>
                        {deckMode && (
                          <td style={{ padding: '6px 8px' }}>
                            {row.photo_key && deckPhotos[row.photo_key] ? (
                              <button type="button" data-row-photo className="imp-photo-btn" title={`Slide ${row.row_no}: frame this photo`}
                                onClick={() => setCropping({ key: row.photo_key, title: `Slide ${row.row_no} · ${row.name || 'board'}` })}
                                style={{ padding: 0, border: 'none', borderRadius: 4, background: 'none', cursor: 'pointer', position: 'relative', overflow: 'hidden', lineHeight: 0, display: 'block' }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={deckPhotos[row.photo_key].url} alt={`Slide ${row.row_no}`} style={{ width: 56, height: 38, objectFit: 'cover', display: 'block' }} />
                                <span className="imp-photo-edit">Edit</span>
                              </button>
                            ) : (
                              <button type="button" data-row-photo onClick={() => setCropping({ key: row.photo_key || `row-${row._id}`, rowId: row._id, title: `Slide ${row.row_no} · ${row.name || 'board'}` })}
                                style={{ width: 56, height: 38, border: '1px dashed #CBD5E1', borderRadius: 4, background: '#F8FAFC', color: '#64748B', fontSize: '0.6875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                                + Photo
                              </button>
                            )}
                          </td>
                        )}
                        {/* Editable: name */}
                        <td style={{ padding: '8px', maxWidth: 180 }} className="imp-cell-edit">
                          {isEditing && editField === 'name' ? (
                            <input autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} onBlur={commitEdit} onKeyDown={e => e.key === 'Enter' && commitEdit()}
                              style={{ width: '100%', border: '1px solid #1B4F8A', borderRadius: 4, padding: '2px 6px', fontSize: '0.8125rem', fontFamily: 'inherit' }} />
                          ) : (
                            <span onClick={() => startEdit(row._id, 'name', row.name)} style={{ cursor: 'text' }}
                              title={row.name}>{row.name || <em style={{ color: '#EF4444' }}>missing</em>}</span>
                          )}
                        </td>
                        {/* Editable: city */}
                        <td style={{ padding: '8px' }} className="imp-cell-edit">
                          {isEditing && editField === 'city' ? (
                            <input autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} onBlur={commitEdit} onKeyDown={e => e.key === 'Enter' && commitEdit()}
                              style={{ width: '100%', border: '1px solid #1B4F8A', borderRadius: 4, padding: '2px 6px', fontSize: '0.8125rem', fontFamily: 'inherit' }} />
                          ) : (
                            <span onClick={() => startEdit(row._id, 'city', row.city)} style={{ cursor: 'text' }}>
                              {row.city || <em style={{ color: '#EF4444' }}>missing</em>}</span>
                          )}
                        </td>
                        {/* Editable: format */}
                        <td style={{ padding: '8px' }}>
                          {isEditing && editField === 'format' ? (
                            <select autoFocus value={editValue}
                              onChange={e => { setEditValue(e.target.value); setTimeout(commitEdit, 0); }}
                              onBlur={commitEdit}
                              style={{ border: '1px solid #1B4F8A', borderRadius: 4, padding: '2px 6px', fontSize: '0.8125rem', fontFamily: 'inherit' }}>
                              {['billboard', 'unipole', 'gantry', 'bridge_panel', 'wall_drape', 'led'].map(f => <option key={f}>{f}</option>)}
                            </select>
                          ) : (
                            <span
                              onClick={() => startEdit(row._id, 'format', row.format)}
                              style={{
                                cursor: 'text', padding: '2px 6px', borderRadius: 4,
                                background: VALID_FORMATS.has(row.format) ? '#EFF6FF' : '#FEF2F2',
                                color: VALID_FORMATS.has(row.format) ? '#1B4F8A' : '#EF4444',
                                fontSize: '0.75rem', fontWeight: 500,
                              }}
                            >
                              {row.format || <em>missing</em>}
                            </span>
                          )}
                        </td>
                        {/* Editable: rate */}
                        <td style={{ padding: '8px' }} className="imp-cell-edit">
                          {isEditing && editField === 'asking_rate' ? (
                            <input autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} onBlur={commitEdit} onKeyDown={e => e.key === 'Enter' && commitEdit()}
                              style={{ width: 90, border: '1px solid #1B4F8A', borderRadius: 4, padding: '2px 6px', fontSize: '0.8125rem', fontFamily: 'inherit' }} />
                          ) : (
                            <span onClick={() => startEdit(row._id, 'asking_rate', row.asking_rate_raw)} style={{ cursor: 'text', fontWeight: 500, color: row.asking_rate ? '#374151' : '#EF4444' }}>
                              {row.asking_rate ? fmtRate(row.asking_rate) : <em>missing</em>}
                            </span>
                          )}
                        </td>
                        {/* Coords / geocoding */}
                        <td style={{ padding: '8px', fontSize: '0.75rem', color: '#94A3B8' }}>
                          {row.geocoding ? (
                            <div style={{ width: 12, height: 12, border: '2px solid #E2E8F0', borderTopColor: '#1B4F8A', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                          ) : row.latitude && row.longitude ? (
                            <span style={{ color: row.geocoded ? '#D97706' : '#10B981' }} title={row.pin_from_photo ? `Read from the photo: ${row.latitude}, ${row.longitude}` : row.geocoded ? 'Geocoded — verify pin' : 'GPS coords'}>
                              {row.pin_from_photo ? '✓ photo' : row.geocoded ? '⚠ geo' : '✓ gps'}
                            </span>
                          ) : (
                            <span style={{ color: '#CBD5E1' }}>none</span>
                          )}
                        </td>
                        {/* Issues */}
                        <td style={{ padding: '8px', maxWidth: 200, fontSize: '0.75rem', color: '#94A3B8' }}>
                          {row.issues.length > 0 ? (
                            <span title={row.issues.join('; ')} style={{ color: row.status === 'skip' ? '#EF4444' : '#D97706' }}>
                              {row.issues[0]}{row.issues.length > 1 ? ` +${row.issues.length - 1}` : ''}
                            </span>
                          ) : '—'}
                        </td>
                      </tr>
                      {m && (
                        <tr data-match-row style={{ background: m.canUpdate ? '#F5F9FF' : '#FFFBEB', borderBottom: '1px solid #F1F5F9', opacity: row.selected ? 1 : 0.5 }}>
                          <td colSpan={deckMode ? 9 : 8} style={{ padding: '2px 12px 10px 56px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                              {m.photo && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={m.photo} alt="" style={{ width: 40, height: 28, objectFit: 'cover', borderRadius: 4, border: '1px solid #E2E8F0', flexShrink: 0 }} />
                              )}
                              <span style={{ flex: '1 1 220px', minWidth: 0, fontSize: '0.75rem', color: '#334155', lineHeight: 1.4 }}>
                                <strong style={{ color: m.canUpdate ? '#1B4F8A' : '#B45309' }}>{m.canUpdate ? 'Already listed' : 'Listed by someone else'}</strong>
                                {' '}“{m.name.length > 60 ? `${m.name.slice(0, 60)}…` : m.name}”{m.city ? `, ${m.city}` : ''}
                                <span style={{ color: '#94A3B8' }}> · {m.why}</span>
                              </span>
                              <div role="group" aria-label="What to do with this board" style={{ display: 'inline-flex', background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, padding: 2, flexShrink: 0 }}>
                                {choices.map(([value, label]) => (
                                  <button key={value} type="button" data-choice={value} aria-pressed={row.action === value}
                                    onClick={() => setRows(prev => prev.map(r => r._id === row._id ? { ...r, action: value } : r))}
                                    style={{ padding: '4px 10px', border: 'none', borderRadius: 6, fontFamily: 'inherit', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer',
                                      background: row.action === value ? (value === 'skip' ? '#475569' : '#1B4F8A') : 'transparent',
                                      color: row.action === value ? '#fff' : '#475569' }}>
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <p style={{ fontSize: '0.75rem', color: '#94A3B8', marginTop: 8 }}>
            Click any cell to edit inline. Amber rows need attention but will still be imported.
          </p>

          {deckMode && uncheckedPhotos > 0 && (
            <p data-unchecked-note style={{ fontSize: '0.75rem', color: '#6D28D9', margin: '12px 0 0', textAlign: 'right' }}>
              {uncheckedPhotos} photo{uncheckedPhotos === 1 ? '' : 's'} not checked yet.{' '}
              <button type="button" onClick={() => { const first = reviewItems.findIndex(it => it.included && !approvedPhotos.has(it.id)); setReviewAt(Math.max(0, first)); }}
                style={{ background: 'none', border: 'none', padding: 0, color: '#6D28D9', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit' }}>
                Check them
              </button>
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20 }}>
            <button style={btnSecondary} onClick={() => { geocodeAbort.current = true; setStep(2); }}>← Back</button>
            <button style={{ ...btnPrimary, opacity: selectedCount === 0 ? 0.4 : 1 }} disabled={selectedCount === 0} onClick={() => setStep(4)}>
              Preview map & publish ({selectedCount} boards) →
            </button>
          </div>
        </div>
      )}

      {/* ── Step 4: Preview + Publish ───────────────────────────────────── */}
      {step === 4 && (
        <div style={{ animation: 'fadeUp 0.2s ease' }}>
          <div style={{ ...cardStyle, marginBottom: 16 }}>
            <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>
              Sanity-check locations
            </h2>
            <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: '0 0 16px' }}>
              {mapBoards.length > 0
                ? `${mapBoards.length} of ${selectedCount} boards have coordinates. Yellow rings = geocoded from address — verify they look correct.`
                : 'No boards have coordinates yet. You can still publish — owners can set coordinates after publishing.'
              }
            </p>
            <div style={{ height: 400, borderRadius: 12, overflow: 'hidden', border: '1px solid #E2E8F0' }}>
              <PreviewMap boards={mapBoards} />
            </div>
            {geocodedCount > 0 && (
              <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 8, background: '#FFFBEB', fontSize: '0.8125rem', color: '#92400E' }}>
                ⚠ <strong>{geocodedCount} boards</strong> were geocoded from their address. Their map pins may not be perfectly accurate — edit coordinates after publishing if needed.
              </div>
            )}
          </div>

          {/* Publish summary card */}
          {!publishResult && (
            <div style={{ ...cardStyle }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <p style={{ fontWeight: 700, color: '#0F172A', margin: '0 0 4px', fontSize: '0.9375rem' }}>
                    Ready to publish {selectedCount} boards
                  </p>
                  <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: 0 }}>
                    {addCount} new{updateCount ? ` · ${updateCount} update listed boards` : ''}{notAddedCount ? ` · ${notAddedCount} already listed, not added` : ''}{skipCount ? ` · ${skipCount} skipped` : ''}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button style={btnSecondary} onClick={() => setStep(3)}>← Review</button>
                  <button style={{ ...btnPrimary, background: '#0D6B3E' }} disabled={publishing} onClick={() => setShowConfirm(true)}>
                    {publishing ? 'Publishing…' : updateCount ? `Publish: ${publishLabel} →` : `Publish ${selectedCount} boards →`}
                  </button>
                </div>
              </div>
              {publishing && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.8125rem', color: '#64748B' }}>
                    <span>Saving boards…</span>
                    <span>{publishProgress}%</span>
                  </div>
                  <div style={{ height: 8, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ height: '100%', background: '#1B4F8A', borderRadius: 4, width: `${publishProgress}%`, transition: 'width 0.3s ease' }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Post-publish result */}
          {publishResult && (
            <div style={{ ...cardStyle, borderColor: '#A7F3D0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <div style={{ width: 44, height: 44, borderRadius: '50%', background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
                <div>
                  <p style={{ fontWeight: 700, color: '#065F46', margin: '0 0 2px' }}>
                    {[publishResult.inserted ? `${publishResult.inserted} boards added` : '', publishResult.updated ? `${publishResult.updated} updated` : ''].filter(Boolean).join(' · ') || 'No boards saved'}
                  </p>
                  <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: 0 }}>
                    {publishResult.skipped.length > 0
                      ? `${publishResult.skipped.length} rows were skipped — they are listed below with the reason for each.`
                      : 'All selected boards were imported successfully.'}
                  </p>
                  <p data-import-summary style={{ fontSize: '0.8125rem', color: '#334155', margin: '6px 0 0', fontWeight: 600 }}>
                    {rows.length} rows in the file · {publishResult.inserted + publishResult.updated} saved
                    {' '}({rows.filter(r => r.status === 'warning' && !publishResult.skipped.some(s => s._id === r._id)).length} of them flagged for review)
                    {' '}· {publishResult.skipped.length} skipped
                  </p>
                </div>
              </div>
              {publishResult.skipped.length > 0 && (
                <div style={{ maxHeight: 200, overflowY: 'auto', background: '#FEF2F2', borderRadius: 8, padding: '10px 12px', marginBottom: 14 }}>
                  {publishResult.skipped.map(r => (
                    <p key={r._id} style={{ fontSize: '0.75rem', color: '#B91C1C', margin: '0 0 4px' }}>
                      <strong>{r.from_slide ? 'Slide' : 'Row'} {r.row_no}{r.name ? ` · ${r.name}` : ''}</strong> — {r.issues.join('; ') || 'not selected'}
                    </p>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button style={{ ...btnPrimary }} onClick={() => router.push('/dashboard/owner')}>
                  View my boards →
                </button>
                {publishResult.skipped.length > 0 && (
                  <button style={btnSecondary} onClick={downloadSkipReport}>
                    Download skip report ({publishResult.skipped.length} rows)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {reviewAt !== null && reviewItems.length > 0 && (
        <PhotoReview
          items={reviewItems}
          approved={approvedPhotos}
          startAt={reviewAt}
          paused={cropping !== null}
          onApprove={id => setApprovedPhotos(prev => new Set(prev).add(id))}
          onEdit={it => {
            const row = rows.find(r => r._id === it.id);
            if (!row) return;
            const key = row.photo_key && deckPhotos[row.photo_key] ? row.photo_key : (row.photo_key || `row-${row._id}`);
            setCropping({ key, rowId: row.photo_key ? undefined : row._id, title: `Slide ${row.row_no} · ${row.name || 'board'}` });
          }}
          onToggleInclude={(id, include) => setRows(prev => prev.map(r => r._id === id ? { ...r, selected: include } : r))}
          onClose={() => setReviewAt(null)}
        />
      )}

      {cropping && (
        <PhotoCropper
          src={deckPhotos[cropping.key]?.url ?? null}
          title={cropping.title}
          onSave={blob => savePhoto(cropping.key, blob, cropping.rowId)}
          onRemove={() => removePhoto(cropping.key)}
          onClose={() => setCropping(null)}
        />
      )}

      {/* Confirm dialog */}
      <ConfirmDialog
        open={showConfirm}
        title={updateCount ? `Publish: ${publishLabel}?` : `Publish ${selectedCount} boards?`}
        description={adminMode
          ? `This will add ${addCount} boards${updateCount ? ` and replace the details of ${updateCount} listed boards` : ''} ${adminOwner.ownerId ? `for ${owners.find(o => o.id === adminOwner.ownerId)?.label ?? 'the chosen owner'}` : adminOwner.ownerName.trim() ? `as unclaimed (owner: ${adminOwner.ownerName.trim()})` : 'as unclaimed'} (source: ${adminSource.trim()}). Buyers can see them immediately. ${skipCount > 0 ? `${skipCount} invalid rows will be skipped.` : ''}`
          : `This will add ${addCount} boards to your inventory${updateCount ? ` and replace the details of ${updateCount} of your listed boards` : ''}. Agencies can see them immediately. ${skipCount > 0 ? `${skipCount} invalid rows will be skipped.` : ''}`}
        confirmLabel={updateCount ? 'Publish' : `Publish ${selectedCount} boards`}
        loading={publishing}
        onConfirm={() => { setShowConfirm(false); publish(); }}
        onCancel={() => setShowConfirm(false)}
      />
    </div>
  );
}
