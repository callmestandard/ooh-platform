'use client';

/**
 * The public marketplace: every board (except archived ones) as a grid or on
 * a map, with search and filters. Buyers open a board and send a request.
 * While SHOW_PRICES is off (src/lib/mvp.ts), a price shows only where the owner
 * said buyers may see it (src/lib/price-choice.ts); the rest say "Price on request".
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { attachVisibleRates } from '@/lib/board-rates';
import { attachGuidePrices, guideText, compactNaira, GUIDE_NOTE, type GuidePrice } from '@/lib/guide-prices';
import RequirePlatformAuth from '@/components/layout/RequirePlatformAuth';
import Link from 'next/link';
import SiteHeader from '@/components/public/SiteHeader';
import RoadStrip from '@/components/public/RoadStrip';
import BoardPhoto from '@/components/ui/BoardPhoto';
import { carryBoard } from '@/lib/board-carry';
import { computeTrustBadge, TrustBadgePill, type TrustBadge, type ActiveListingRow } from '@/lib/agent-listings';
import { VerificationBadge, dimensionsText, illuminationText, locationText, verificationOf, UNKNOWN } from '@/lib/board-verification';
import { FORMAT_GROUPS, formatGroup } from '@/lib/board-formats';
import { MVP_MODE, SHOW_AVAILABILITY, SHOW_PRICES } from '@/lib/mvp';
import { fetchPublicPrices, PUBLIC_PRICE_NOTE } from '@/lib/price-choice';
import { boardPath } from '@/lib/public-links';
import { displayName } from '@/lib/display-name';
import WhatsAppButton from '@/components/WhatsAppButton';
import SaveButton from '@/components/shortlist/SaveButton';
import { track } from '@/lib/track';
import ShortlistTray from '@/components/shortlist/ShortlistTray';
import { sinceText } from '@/lib/owner-links';
import MapExplorer, { loadMap, type ExplorerBoard } from './MapExplorer';
import { INTEL_FILTERS, intelSummary, loadAllIntel, type BoardIntel, type IntelFilter } from '@/lib/intel';
import { facingText } from '@/lib/likely-location';
import { trackMap } from '@/lib/map-track';

// ── Types ──────────────────────────────────────────────────────────────────

type Board = {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  format: string;
  asking_rate: number | null;
  width: number | null;
  height: number | null;
  illuminated: boolean | null;
  face_count: number | null;
  status: 'available' | 'booked' | 'unavailable' | 'decommissioned';
  photo_urls: string[] | null;
  availability_checked_at?: string | null;
  area: string | null;
  verification_status: string | null;
  latitude: number | null;
  longitude: number | null;
  activeListing?: { id: string; sell_price: number; badge: TrustBadge } | null;
  guide?: GuidePrice | null;
};

/** The price an agency actually pays: the agent's sell price when the
 * board has an active listing, otherwise the owner's own asking rate. */
function effectiveRate(board: Board): number | null {
  if (!SHOW_PRICES) return board.asking_rate || null; // only set when the owner agreed
  return board.activeListing ? board.activeListing.sell_price : (board.asking_rate || null);
}

/** The rate as shown to buyers: exact when they may see it, else the guide range, else on request. */
function rateText(board: Board): string {
  const r = effectiveRate(board);
  if (r) return formatNaira(r);
  return board.guide ? guideText(board.guide) : 'Price on request';
}

/** True when a monthly figure (exact or guide) is shown. */
function hasPrice(board: Board): boolean {
  return !!effectiveRate(board) || !!board.guide;
}

/** Short price for a map pin: "₦1.2M", "~₦1.5M" for a guide range, or "Quote". */
function pinText(board: Board): string {
  const r = effectiveRate(board);
  if (r) return compactNaira(r);
  return board.guide ? `~${compactNaira((board.guide.low + board.guide.high) / 2)}` : 'Quote';
}

/** "?at=6.5244,3.3792,12.5" → the map camera a shared link points at. */
function cameraFromUrl(): { lng: number; lat: number; zoom: number } | null {
  const at = new URLSearchParams(window.location.search).get('at')?.split(',').map(Number);
  if (!at || at.length !== 3 || at.some(n => !Number.isFinite(n))) return null;
  return { lat: at[0], lng: at[1], zoom: at[2] };
}

// ── Constants ──────────────────────────────────────────────────────────────

const FORMAT_LABELS: Record<string, string> = {
  billboard:    'Billboard',
  unipole:      'Unipole',
  gantry:       'Gantry',
  bridge_panel: 'Bridge Panel',
  wall_drape:   'Wall Drape',
  led:          'LED Screen',
};

// Abuja's boards are saved under the state "FCT".
const stateLabel = (st: string) => (st === 'FCT' ? 'Abuja (FCT)' : st);
const QUICK_CITY_STATE: Record<string, string> = { Abuja: 'FCT', 'Port Harcourt': 'Rivers', Ibadan: 'Oyo' };

const DIGITAL_FORMATS = ['digital', 'led'];

const VERIFICATION_FILTERS = [
  { value: 'all',              label: 'Verification' },
  { value: 'any_verified',     label: 'Verified or partner' },
  { value: 'partner_verified', label: 'Partner verified' },
  { value: 'verified',         label: 'Verified' },
  { value: 'pending',          label: 'Pending verification' },
];

const BUDGET_BANDS = [
  { label: 'Any budget',      value: Infinity },
  { label: 'Under ₦500K/mo',  value: 500_000 },
  { label: 'Under ₦1M/mo',    value: 1_000_000 },
  { label: 'Under ₦3M/mo',    value: 3_000_000 },
  { label: 'Under ₦5M/mo',    value: 5_000_000 },
  { label: 'Under ₦10M/mo',   value: 10_000_000 },
];


// ── Helpers ────────────────────────────────────────────────────────────────

/** "Confirmed free · 3 days ago" when the owner confirmed this board recently. */
function freshText(board: Board): string | null {
  if (!SHOW_AVAILABILITY || board.status !== 'available' || !board.availability_checked_at) return null;
  const days = Math.floor((Date.now() - new Date(board.availability_checked_at).getTime()) / 86_400_000);
  if (isNaN(days) || days > 14) return null;
  return `Confirmed free · ${sinceText(board.availability_checked_at)}`;
}

/** In full, never rounded: ₦1,250,000 must not read as ₦1.3M. */
function formatNaira(n: number) {
  return `₦${Math.round(n).toLocaleString('en-NG')}`;
}

function BoardMockup({ format, illuminated, status }: { format: string; illuminated: boolean; status: string }) {
  const accent = status === 'available' ? '#1B4F8A' : status === 'booked' ? '#3B82F6' : '#94A3B8';
  const isLed = format === 'led';

  if (format === 'unipole') {
    return (
      <svg viewBox="0 0 200 140" width="100%" style={{ display: 'block' }}>
        <rect x="60" y="10" width="80" height="50" rx="3" fill={isLed ? '#0F172A' : '#E8EDF5'} stroke={accent} strokeWidth="2"/>
        {isLed && <rect x="63" y="13" width="74" height="44" rx="1" fill={accent} opacity="0.15"/>}
        <rect x="64" y="15" width="72" height="40" rx="1" fill={isLed ? '#1e293b' : '#F8FAFC'}/>
        {isLed
          ? <text x="100" y="40" textAnchor="middle" fontSize="10" fill={accent} fontWeight="700">LED</text>
          : <rect x="70" y="22" width="60" height="26" rx="1" fill={accent} opacity="0.08"/>
        }
        <line x1="100" y1="60" x2="100" y2="130" stroke="#CBD5E1" strokeWidth="3"/>
        <ellipse cx="100" cy="130" rx="20" ry="4" fill="#E2E8F0"/>
        {illuminated && <circle cx="155" cy="12" r="5" fill="#F59E0B" opacity="0.8"/>}
      </svg>
    );
  }

  if (format === 'gantry') {
    return (
      <svg viewBox="0 0 200 140" width="100%" style={{ display: 'block' }}>
        <rect x="20" y="30" width="160" height="60" rx="3" fill={isLed ? '#0F172A' : '#E8EDF5'} stroke={accent} strokeWidth="2"/>
        <rect x="24" y="34" width="152" height="52" rx="1" fill={isLed ? '#1e293b' : '#F8FAFC'}/>
        {isLed
          ? <text x="100" y="64" textAnchor="middle" fontSize="12" fill={accent} fontWeight="700">LED GANTRY</text>
          : <rect x="30" y="40" width="140" height="40" rx="1" fill={accent} opacity="0.08"/>
        }
        <line x1="30" y1="90" x2="30" y2="130" stroke="#CBD5E1" strokeWidth="4"/>
        <line x1="170" y1="90" x2="170" y2="130" stroke="#CBD5E1" strokeWidth="4"/>
        {illuminated && <><circle cx="45" cy="28" r="4" fill="#F59E0B" opacity="0.8"/><circle cx="155" cy="28" r="4" fill="#F59E0B" opacity="0.8"/></>}
      </svg>
    );
  }

  if (format === 'bridge_panel') {
    return (
      <svg viewBox="0 0 200 140" width="100%" style={{ display: 'block' }}>
        <line x1="10" y1="70" x2="190" y2="70" stroke="#CBD5E1" strokeWidth="6"/>
        <rect x="50" y="40" width="100" height="45" rx="2" fill={accent} opacity="0.12" stroke={accent} strokeWidth="1.5"/>
        <rect x="53" y="43" width="94" height="39" rx="1" fill="#F8FAFC"/>
        <rect x="58" y="48" width="84" height="29" rx="1" fill={accent} opacity="0.08"/>
        <line x1="50" y1="40" x2="50" y2="85" stroke={accent} strokeWidth="1.5"/>
        <line x1="150" y1="40" x2="150" y2="85" stroke={accent} strokeWidth="1.5"/>
        {illuminated && <rect x="50" y="38" width="100" height="2" rx="1" fill="#F59E0B" opacity="0.7"/>}
      </svg>
    );
  }

  if (format === 'wall_drape') {
    return (
      <svg viewBox="0 0 200 140" width="100%" style={{ display: 'block' }}>
        <rect x="20" y="10" width="160" height="110" rx="0" fill="#E2E8F0"/>
        <rect x="24" y="14" width="152" height="102" rx="0" fill="#F8FAFC"/>
        <rect x="28" y="18" width="144" height="94" rx="0" fill={accent} opacity="0.07"/>
        <line x1="20" y1="10" x2="20" y2="120" stroke="#CBD5E1" strokeWidth="2"/>
        <line x1="180" y1="10" x2="180" y2="120" stroke="#CBD5E1" strokeWidth="2"/>
        {[0,1,2,3,4].map(i => (
          <line key={i} x1={24 + i * 16} y1="10" x2={24 + i * 16} y2="14" stroke="#94A3B8" strokeWidth="1" strokeDasharray="2 2"/>
        ))}
      </svg>
    );
  }

  // Default: billboard
  return (
    <svg viewBox="0 0 200 140" width="100%" style={{ display: 'block' }}>
      <rect x="20" y="15" width="160" height="80" rx="4" fill={isLed ? '#0F172A' : '#E8EDF5'} stroke={accent} strokeWidth="2"/>
      <rect x="24" y="19" width="152" height="72" rx="2" fill={isLed ? '#1e293b' : '#F8FAFC'}/>
      {isLed
        ? <text x="100" y="60" textAnchor="middle" fontSize="12" fill={accent} fontWeight="700">LED</text>
        : <rect x="30" y="25" width="140" height="60" rx="2" fill={accent} opacity="0.08"/>
      }
      <line x1="80" y1="95" x2="80" y2="130" stroke="#CBD5E1" strokeWidth="3"/>
      <line x1="120" y1="95" x2="120" y2="130" stroke="#CBD5E1" strokeWidth="3"/>
      <line x1="70" y1="130" x2="130" y2="130" stroke="#CBD5E1" strokeWidth="2"/>
      {illuminated && <><circle cx="25" cy="18" r="4" fill="#F59E0B" opacity="0.8"/><circle cx="175" cy="18" r="4" fill="#F59E0B" opacity="0.8"/></>}
    </svg>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cfg: Record<string, { label: string; color: string; bg: string }> = {
    available:      { label: 'Available',      color: '#059669', bg: '#ECFDF5' },
    booked:         { label: 'Booked',         color: '#3B82F6', bg: '#EFF6FF' },
    unavailable:    { label: 'Unavailable',    color: '#D97706', bg: '#FFFBEB' },
    decommissioned: { label: 'Decommissioned', color: '#475569', bg: '#F1F5F9' },
  };
  const { label, color, bg } = cfg[status] ?? cfg.available;
  return (
    <span style={{
      fontSize: '0.6875rem', fontWeight: 700, color, background: bg,
      padding: '3px 8px', borderRadius: 999,
      display: 'inline-flex', alignItems: 'center', gap: 4,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: color, display: 'inline-block' }} />
      {label}
    </span>
  );
}

// ── Nav ────────────────────────────────────────────────────────────────────


// ── Detail Modal ───────────────────────────────────────────────────────────

function BoardModal({ board, onClose, onRequestQuote, intel }: { board: Board; onClose: () => void; onRequestQuote: () => void; intel?: BoardIntel | null }) {
  const around = intelSummary(intel);
  const facing = facingText(board);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        background: '#fff', borderRadius: 20, width: '100%', maxWidth: 560,
        boxShadow: '0 24px 60px rgba(0,0,0,0.18)',
        maxHeight: 'calc(100dvh - 48px)', overflowY: 'auto', overscrollBehavior: 'contain', animation: 'modalIn 0.24s cubic-bezier(.23,1,.32,1)', position: 'relative',
      }} role="dialog" aria-modal="true" aria-label={displayName(board.name)}>
        {/* Photo / Mockup header */}
        <span style={{ position: 'absolute', top: 14, left: 14, zIndex: 2 }}>
          <SaveButton boardId={board.id} name={board.name} />
        </span>
        {board.photo_urls?.[0] ? (
          <div style={{ position: 'relative', height: 240, overflow: 'hidden', background: '#0F172A' }}>
            <BoardPhoto src={board.photo_urls[0]} alt={displayName(board.name)} sizes="560px" eager />
          </div>
        ) : (
          <div style={{ background: '#F8FAFC', padding: '24px 24px 0', borderBottom: '1px solid #F1F5F9' }}>
            <div style={{ maxWidth: 300, margin: '0 auto' }}>
              <BoardMockup format={board.format} illuminated={!!board.illuminated} status={board.status} />
            </div>
          </div>
        )}

        {/* Content */}
        <div style={{ padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <h2 style={{ fontSize: '1.125rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>
                {displayName(board.name)}
              </h2>
              <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: 0 }}>{locationText(board)}</p>
            </div>
            <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', padding: 4, marginTop: -4 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 20 }}>
            {[
              { label: 'Format',       value: FORMAT_LABELS[board.format] ?? board.format ?? UNKNOWN },
              { label: 'Dimensions',   value: dimensionsText(board.width, board.height) },
              { label: 'Area',         value: board.area || UNKNOWN },
              { label: 'City',         value: board.city || UNKNOWN },
              { label: 'Illumination', value: illuminationText(board.illuminated) },
              { label: effectiveRate(board) || !board.guide ? 'Monthly rate' : 'Guide price / month', value: rateText(board) },
            ].map(({ label, value }) => (
              <div key={label} style={{ background: '#F8FAFC', borderRadius: 10, padding: '10px 14px' }}>
                <p style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 3px' }}>{label}</p>
                <p style={{ fontSize: value === UNKNOWN ? '0.8125rem' : '0.875rem', fontWeight: value === UNKNOWN ? 500 : 600, color: value === UNKNOWN ? '#94A3B8' : '#0F172A', margin: 0 }}>{value}</p>
              </div>
            ))}
          </div>

          {(around.people || around.places || facing) && (
            <div data-modal-intel style={{ display: 'grid', gap: 9, padding: '10px 14px', borderRadius: 10, border: '1px solid #E8EDF2', marginBottom: 14 }}>
              {(around.people || around.places) && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1B4F8A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" strokeDasharray="2 3"/></svg>
                  <div style={{ minWidth: 0 }}>
                    {around.people && <p style={{ margin: 0, fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A' }}>{around.people}</p>}
                    {around.places && <p style={{ margin: '1px 0 0', fontSize: '0.75rem', color: '#64748B' }}>{around.places}</p>}
                  </div>
                </div>
              )}
              {facing && (
                <div data-modal-facing style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1B4F8A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ margin: 0, fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A' }}>{facing}</p>
                    <p style={{ margin: '1px 0 0', fontSize: '0.75rem', color: '#64748B' }}>From the media owner&apos;s description</p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
            {(SHOW_AVAILABILITY || board.status !== 'available') && <StatusBadge status={board.status} />}
            <VerificationBadge status={board.verification_status} small />
            {board.activeListing && <TrustBadgePill badge={board.activeListing.badge} small />}
          </div>

          {board.status === 'available' ? (
            <a
              href={boardPath(board)}
              style={{
                display: 'block', width: '100%', padding: '12px', background: '#1B4F8A', color: '#fff',
                border: 'none', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none', textAlign: 'center',
                boxSizing: 'border-box',
              }}
            >
              View &amp; request this location{hasPrice(board) ? ` — ${rateText(board)}/mo` : ''}
            </a>
          ) : board.status === 'booked' ? (
            <button
              onClick={onRequestQuote}
              style={{
                display: 'block', width: '100%', padding: '12px', background: '#fff', color: '#1B4F8A',
                border: '1.5px solid #BFDBFE', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center', boxSizing: 'border-box',
              }}
            >
              Currently booked — request future dates →
            </button>
          ) : (
            <div style={{ background: '#F8FAFC', borderRadius: 10, padding: '12px 16px', textAlign: 'center' }}>
              <p style={{ fontSize: '0.875rem', color: '#64748B', margin: 0 }}>
                Currently unavailable — check back soon.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────

function MarketplaceContent() {
  const router = useRouter();
  const [boards, setBoards]         = useState<Board[]>([]);
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState('');
  const [stateFilter, setStateFilter]   = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('available');
  const [priceMax, setPriceMax]     = useState(Infinity);
  const [areaFilter, setAreaFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'static' | 'digital'>('all');
  const [verifyFilter, setVerifyFilter] = useState('all');
  const [nearFilter, setNearFilter] = useState<IntelFilter | 'all'>('all');
  const [intel, setIntel] = useState<Map<string, BoardIntel>>(() => new Map());
  useEffect(() => { loadAllIntel().then(setIntel); }, []);
  const [view, setView]             = useState<'grid' | 'map'>('grid');
  const [selected, setSelected]     = useState<Board | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [camera, setCamera]         = useState<{ lng: number; lat: number; zoom: number } | null>(null);
  useEffect(() => { if (selected) track('board_view', selected.id); }, [selected]);

  // Deep links: /marketplace?format=unipole (formats guide), ?state=Oyo and
  // ?q=Ibadan (homepage and city pages), ?view=map
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const f = q.get('format');
    if (f) setFormatFilter(f);
    const st = q.get('state');
    if (st) setStateFilter(st);
    const text = q.get('q');
    if (text) setSearch(text);
    if (q.get('view') === 'map') { setView('map'); setCamera(cameraFromUrl()); loadMap(); }
  }, []);

  // Keep the map position in the link (shareable, survives Back), without flooding history.
  const cameraTimer = useRef<number | undefined>(undefined);
  const saveCamera = useCallback((c: { lng: number; lat: number; zoom: number }) => {
    window.clearTimeout(cameraTimer.current);
    cameraTimer.current = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get('view') !== 'map') return;
      url.searchParams.set('at', `${c.lat.toFixed(4)},${c.lng.toFixed(4)},${c.zoom.toFixed(1)}`);
      window.history.replaceState(null, '', url);
    }, 400);
  }, []);

  function changeView(v: 'grid' | 'map') {
    setView(v);
    const url = new URL(window.location.href);
    if (v === 'map') { url.searchParams.set('view', 'map'); loadMap(); } else { url.searchParams.delete('view'); url.searchParams.delete('at'); }
    window.history.replaceState(null, '', url);
    window.scrollTo(0, 0);
  }

  function changeState(st: string) {
    setStateFilter(st);
    setAreaFilter('all');
  }

  function clearFilters() {
    setSearch(''); setStateFilter('all'); setAreaFilter('all'); setFormatFilter('all');
    setKindFilter('all'); setVerifyFilter('all'); setStatusFilter('available'); setPriceMax(Infinity); setNearFilter('all');
  }

  useEffect(() => {
    async function load() {
      const [{ data }, { data: listingsData }] = await Promise.all([
        supabase
          .from('boards')
          .select('id, name, address, city, state, area, format, asking_rate, width, height, illuminated, face_count, status, photo_urls, verification_status, latitude, longitude, availability_checked_at')
          .neq('status', 'decommissioned') // archived boards are hidden from buyers
          .order('created_at', { ascending: false }),
        supabase.from('listings').select('id, board_id, sell_price, agent_id, board_authorizations(owner_verified)').eq('status', 'active'),
      ]);

      const listingsByBoard = new Map<string, ActiveListingRow>();
      ((listingsData || []) as unknown as ActiveListingRow[]).forEach(l => { if (!listingsByBoard.has(l.board_id)) listingsByBoard.set(l.board_id, l); });

      const withBadges = ((data as Board[]) || []).map(b => {
        const l = listingsByBoard.get(b.id);
        if (!l) return b;
        const badge = computeTrustBadge({ agent_id: l.agent_id }, l.board_authorizations);
        return { ...b, activeListing: { id: l.id, sell_price: l.sell_price, badge } };
      });

      // Prices off: only the prices owners agreed to show reach the page.
      if (SHOW_PRICES) setBoards(await attachGuidePrices(await attachVisibleRates(withBadges)));
      else {
        const prices = await fetchPublicPrices(withBadges.map(b => b.id));
        setBoards(withBadges.map(b => ({ ...b, asking_rate: prices[b.id] ?? null, guide: null })));
      }
      setLoading(false);
    }
    load();
  }, []);

  // Funnel: this visitor searched or filtered (counted once a day).
  useEffect(() => {
    const filtering = search.trim().length >= 2 || [stateFilter, areaFilter, formatFilter, kindFilter, verifyFilter].some(v => v !== 'all');
    if (filtering) track('search');
  }, [search, stateFilter, areaFilter, formatFilter, kindFilter, verifyFilter]);

  const filtered = useMemo(() => {
    return boards.filter(b => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (stateFilter !== 'all' && b.state !== stateFilter) return false;
      if (areaFilter !== 'all' && (b.area ?? '').trim() !== areaFilter) return false;
      if (formatFilter !== 'all') {
        const group = formatGroup(formatFilter);
        if (group ? !(group.formats as readonly string[]).includes(b.format) : b.format !== formatFilter) return false;
      }
      if (kindFilter !== 'all' && DIGITAL_FORMATS.includes(b.format) !== (kindFilter === 'digital')) return false;
      if (nearFilter !== 'all') {
        const i = intel.get(b.id);
        const f = INTEL_FILTERS.find(x => x.key === nearFilter);
        if (!i || !f || !f.test(i)) return false;
      }
      if (verifyFilter !== 'all') {
        const v = verificationOf(b);
        if (verifyFilter === 'any_verified' ? v === 'pending' : v !== verifyFilter) return false;
      }
      if ((effectiveRate(b) ?? 0) > priceMax) return false;
      if (search) {
        const q = search.toLowerCase();
        if (![b.name, b.address, b.city, b.area].some(t => (t ?? '').toLowerCase().includes(q))) return false;
      }
      return true;
    // Boards you can see come first; the order within each group is unchanged.
    }).sort((a, b) => Number(!!b.photo_urls?.[0]) - Number(!!a.photo_urls?.[0]));
  }, [boards, statusFilter, stateFilter, areaFilter, formatFilter, kindFilter, verifyFilter, priceMax, search, nearFilter, intel]);

  // States come from the listings themselves, busiest first.
  const stateOptions = useMemo(() => {
    const n = new Map<string, number>();
    boards.forEach(b => { const st = (b.state ?? '').trim(); if (st) n.set(st, (n.get(st) ?? 0) + 1); });
    if (stateFilter !== 'all' && !n.has(stateFilter)) n.set(stateFilter, 0); // keep a deep-linked state selectable
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([st]) => st);
  }, [boards, stateFilter]);

  // Areas come from the listings themselves, narrowed to the chosen state.
  const areas = useMemo(() => Array.from(new Set(
    boards.filter(b => stateFilter === 'all' || b.state === stateFilter).map(b => (b.area ?? '').trim()).filter(Boolean),
  )).sort(), [boards, stateFilter]);

  // Rough pins: few decimals, or one spot shared by 3+ differently named boards
  // (an area centre from an address lookup). Street View can't stand on those.
  const vaguePins = useMemo(() => {
    const names = new Map<string, Set<string>>();
    for (const b of boards) {
      if (typeof b.latitude !== 'number' || typeof b.longitude !== 'number') continue;
      const k = `${b.latitude.toFixed(4)},${b.longitude.toFixed(4)}`;
      if (!names.has(k)) names.set(k, new Set());
      names.get(k)!.add(b.name.trim().toLowerCase());
    }
    const decimals = (n: number) => (String(n).split('.')[1] ?? '').length;
    return new Set(boards.filter(b => {
      if (typeof b.latitude !== 'number' || typeof b.longitude !== 'number') return false;
      if (Math.min(decimals(b.latitude), decimals(b.longitude)) < 4) return true;
      return (names.get(`${b.latitude.toFixed(4)},${b.longitude.toFixed(4)}`)?.size ?? 0) >= 3;
    }).map(b => b.id));
  }, [boards]);

  const explorerBoards: ExplorerBoard[] = useMemo(() => filtered.map(b => {
    const priced = hasPrice(b);
    return {
      id: b.id, name: displayName(b.name), area: b.area ? displayName(b.area) : null, city: b.city, format: b.format, photo_urls: b.photo_urls,
      verification_status: b.verification_status,
      latitude: typeof b.latitude === 'number' ? b.latitude : NaN, longitude: typeof b.longitude === 'number' ? b.longitude : NaN,
      rate: rateText(b), perMonth: priced, guide: !effectiveRate(b) && !!b.guide, pin: pinText(b), pinVague: vaguePins.has(b.id),
      href: boardPath(b),
      digital: DIGITAL_FORMATS.includes(b.format), size: b.width && b.height ? `${b.width}m × ${b.height}m` : null,
      place: [displayName(b.area), b.city].filter(Boolean).join(', ') || UNKNOWN,
      spec: [FORMAT_LABELS[b.format] ?? b.format, b.width && b.height ? `${b.width}m × ${b.height}m` : null, b.illuminated ? 'Lit' : null].filter(Boolean).join(' · '),
      priceText: priced ? rateText(b) : null,
      facing: facingText(b),
    };
  }), [filtered, vaguePins]);
  const filterKey = JSON.stringify([search, stateFilter, areaFilter, formatFilter, kindFilter, verifyFilter, statusFilter, priceMax === Infinity ? 0 : priceMax, nearFilter]);
  const openBoard = useCallback((id: string) => setSelected(filtered.find(b => b.id === id) ?? null), [filtered]);

  const filtersActive = !!search || stateFilter !== 'all' || areaFilter !== 'all' || formatFilter !== 'all'
    || kindFilter !== 'all' || verifyFilter !== 'all' || statusFilter !== 'available' || priceMax !== Infinity || nearFilter !== 'all';

  const filterCount = [stateFilter !== 'all', areaFilter !== 'all', formatFilter !== 'all', kindFilter !== 'all', verifyFilter !== 'all', statusFilter !== 'available', priceMax !== Infinity, nearFilter !== 'all'].filter(Boolean).length;

  const availableCount = boards.filter(b => b.status === 'available').length;

  // Booked boards can still be requested for future dates.
  function handleQuote() {
    const b = selected;
    setSelected(null);
    if (b) router.push(`${boardPath(b)}?request=1`);
  }

  return (
    <div className={view === 'map' ? 'mk-root mk-root-map' : 'mk-root'} style={{ minHeight: '100vh', flexShrink: 0, background: '#F8FAFC', fontFamily: "'Inter', -apple-system, sans-serif" }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes modalIn { from { opacity:0; transform:scale(0.96); } to { opacity:1; transform:none; } }
        @keyframes mkIn { from { opacity:0; transform:translateY(16px); } }
        .board-card { cursor: pointer; transition: border-color .2s; }
        .board-card:active { border-color: #1B4F8A; }
        /* Point at a card and its floodlights come on. */
        .bc-lamps { position: absolute; left: 12%; right: 12%; bottom: 0; z-index: 1; display: flex; justify-content: space-between; opacity: 0; transition: opacity .25s; pointer-events: none; }
        .bc-lamps i { width: 20px; height: 5px; border-radius: 3px 3px 0 0; background: #FFE9B0; box-shadow: 0 -16px 34px 14px rgba(255,200,80,.42), 0 -4px 12px 3px rgba(255,226,150,.8); }
        @media (hover: hover) {
          .bc-photo img { transition: opacity .35s ease, transform .7s cubic-bezier(.23,1,.32,1) !important; }
          .bc:hover .bc-photo img { transform: scale(1.05); }
          .bc:hover .bc-lamps { opacity: 1; }
          .bc:hover { border-color: #9FB9D6; }
          .bc:hover .bc-go { background: #FFC21A; color: #0B2A52; }
        }
        .filter-pill { transition: background .15s, color .15s, transform .16s cubic-bezier(.23,1,.32,1); cursor: pointer; border: none; font-family: inherit; }
        .filter-pill:active { transform: scale(.96); }
        .nav-link { color: #64748B; text-decoration: none; font-size: 0.875rem; font-weight: 500; transition: color 0.15s; }
        .nav-link:hover { color: #0F172A; }
        .mk-select { padding: 7px 26px 7px 10px; border-radius: 8px; border: 1px solid #E2E8F0; font-size: 0.8125rem; color: #374151;
          background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%2394A3B8' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat right 10px center;
          appearance: none; -webkit-appearance: none; font-family: inherit; cursor: pointer; outline: none; max-width: 100%; }
        @media (min-width: 641px) { .mk-select { max-width: 200px; } }
        .mk-select:focus { border-color: #1B4F8A; box-shadow: 0 0 0 3px rgba(27,79,138,0.1); }
        .mk-select.on { border-color: #1B4F8A; color: #1B4F8A; font-weight: 600; background-color: #EFF6FF; }
        .mk-select:disabled { opacity: 0.5; cursor: not-allowed; }
        .mk-seg { display: inline-flex; background: #fff; border: 1px solid #E2E8F0; border-radius: 10px; padding: 3px; gap: 2px; }
        .mk-seg button { border: none; background: none; font-family: inherit; font-size: 0.8125rem; font-weight: 500; color: #64748B;
          padding: 5px 12px; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s; }
        .mk-seg button:hover { color: #0F172A; }
        .mk-seg button.on { background: #1B4F8A; color: #fff; box-shadow: 0 1px 3px rgba(27,79,138,0.3); }
        .mk-map { height: min(72vh, 680px); }
        .mk-filter-btn { display: none; align-items: center; gap: 7px; height: 36px; padding: 0 13px; border-radius: 10px; border: 1px solid #E2E8F0; background: #fff; color: #0F172A; font-family: inherit; font-size: 0.8125rem; font-weight: 600; cursor: pointer; }
        .mk-filter-btn.on { border-color: #1B4F8A; color: #1B4F8A; background: #EFF6FF; }
        .mk-filter-btn b { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #1B4F8A; color: #fff; font-size: 0.6875rem; font-weight: 700; display: inline-grid; place-items: center; }
        .mk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 20px; }
        .bc { display: block; text-decoration: none; color: inherit; background: #fff; border: 1px solid #DCE6F0; border-radius: 12px; overflow: hidden; }
        .bc-photo { position: relative; height: 210px; background: #F1F5F9; overflow: hidden; }
        .bc-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
        .bc-mock { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px 28px; }
        .bc-mock svg { width: auto !important; max-width: 100%; height: 100%; }
        .bc-save { position: absolute; top: 10px; right: 10px; z-index: 2; }
        .bc-status { position: absolute; left: 10px; bottom: 10px; z-index: 2; }
        .bc-body { padding: 14px 16px 15px; min-width: 0; }
        .bc-name { font-size: 0.9375rem; font-weight: 700; color: #0F172A; margin: 0 0 3px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
        .bc-place { font-size: 0.8125rem; color: #64748B; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .bc-spec { font-size: 0.8125rem; color: #64748B; margin: 3px 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .bc-tags { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 9px; }
        .bc-fresh { display: inline-flex; align-items: center; gap: 5px; font-size: 0.6875rem; font-weight: 600; color: #047857; white-space: nowrap; }
        .bc-fresh::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: #10B981; }
        .bc-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; margin-top: 12px; }
        .bc-price { font-size: 1.0625rem; font-weight: 800; color: #0F172A; margin: 0; letter-spacing: -0.02em; white-space: nowrap; line-height: 1.2; }
        .bc-price small { font-size: 0.75rem; font-weight: 500; color: #94A3B8; letter-spacing: 0; }
        .bc-price.none { font-size: 0.8125rem; font-weight: 600; color: #64748B; letter-spacing: 0; }
        .bc-price-sub { font-size: 0.6875rem; color: #94A3B8; margin: 1px 0 0; }
        .bc-go { font-size: 0.8125rem; font-weight: 700; color: #1B4F8A; background: #EAF2FA; border-radius: 7px; padding: 7px 12px; white-space: nowrap; transition: background .18s, color .18s; }
        .mk-cities { display: flex; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
        .mk-root-map { height: 100vh; height: 100dvh; display: flex; flex-direction: column; overflow: hidden; }
        .mk-root-map .mk-body { max-width: none !important; width: 100%; box-sizing: border-box; padding: 10px 16px 0 !important; flex-shrink: 0; background: #fff; }
        .mk-root-map .mk-toolbar { margin-bottom: 8px !important; }
        .mk-root-map .mk-filters { margin-bottom: 10px !important; box-shadow: none !important; border: none !important; padding: 0 !important; background: none !important; }
        .mk-search-inline { position: relative; flex: 1 1 220px; max-width: 300px; }
        .mk-search-inline svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #94A3B8; pointer-events: none; }
        .mk-search-inline input { width: 100%; box-sizing: border-box; padding: 7px 10px 7px 32px; border-radius: 8px; border: 1px solid #E2E8F0; font: inherit; font-size: 0.8125rem; color: #0F172A; outline: none; background: #fff; }
        .mk-search-inline input:focus { border-color: #1B4F8A; box-shadow: 0 0 0 3px rgba(27,79,138,0.1); }
        .mk-search-inline input.on { border-color: #1B4F8A; background: #EFF6FF; }
        /* Map on a computer: search, filters and the Grid/Map switch share one row. */
        @media (min-width: 641px) {
          .mk-root-map .mk-body { display: flex; align-items: center; gap: 12px; padding: 10px 16px !important; }
          .mk-root-map .mk-filters { flex: 1; min-width: 0; gap: 6px !important; margin: 0 !important; }
          .mk-root-map .mk-toolbar { order: 2; margin: 0 !important; flex-wrap: nowrap !important; }
          .mk-root-map .mk-count, .mk-root-map .mk-total { display: none; }
          .mk-root-map .mk-select { flex: 1 1 104px; width: 104px; max-width: 158px; text-overflow: ellipsis; }
          .mk-root-map .mk-search-inline { flex: 1 1 170px; }
        }
        @media (max-width: 640px) {
          .mk-hero { padding: 24px 16px 104px !important; }
          .mk-hero .rs { height: 84px !important; }
          .mk-hero h1 { font-size: 1.875rem !important; margin-bottom: 14px !important; }
          .mk-hero h1 br { display: none; }
          .mk-hero-sub, .mk-hero-pill { display: none !important; }
          .mk-cities { flex-wrap: nowrap; overflow-x: auto; margin: 12px -16px 0; padding: 0 16px 2px; scrollbar-width: none; }
          .mk-cities::-webkit-scrollbar { display: none; }
          .mk-cities button { flex-shrink: 0; }
          .mk-body { padding: 16px 16px 24px !important; }
          .mk-filter-btn { display: inline-flex; }
          .mk-filters { display: none !important; }
          .mk-filters.open { display: flex !important; }
          .mk-filters .mk-select { flex: 1 1 calc(50% - 4px); min-width: 0; }
          .mk-map { height: 64vh; }
          .mk-root-map .mk-body { padding: 10px 12px 0 !important; }
          .mk-root-map .mk-filters.open { padding-bottom: 10px !important; }
          .mk-search-inline { flex-basis: 100%; max-width: none; }
          .mk-grid { grid-template-columns: 1fr; gap: 10px; }
          .bc { display: flex; border-radius: 14px; }
          .bc-photo { width: 116px; height: auto; min-height: 116px; flex-shrink: 0; }
          .bc-mock { padding: 10px; }
          .bc-save { top: 6px; left: 6px; right: auto; transform: scale(.86); transform-origin: top left; }
          .bc-status { left: 6px; bottom: 6px; }
          .bc-body { padding: 10px 12px 11px; flex: 1; display: flex; flex-direction: column; }
          .bc-name { font-size: 0.875rem; }
          .bc-tags { margin-top: 6px; }
          .bc-foot { margin-top: auto; padding-top: 8px; }
          .bc-price { font-size: 0.9375rem; }
          .bc-go { display: none; }
        }
      `}</style>

      {/* ── Navbar ── */}
      <SiteHeader active="boards" />

      {/* ── Hero (grid only: the map is a full-screen tool) ── */}
      {view === 'grid' && <div style={{
        background: 'linear-gradient(#0A1836, #1B4F8A 78%, #3A72B0)',
        padding: '56px 24px 168px', position: 'relative',
      }} className="mk-hero">
        <RoadStrip height={132} />
        <div style={{ maxWidth: 1052, margin: '0 auto', position: 'relative' }}>
          <div className="mk-hero-pill" style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            marginBottom: 14,
          }}>
            <span style={{ fontSize: '1rem', color: '#FFC21A', fontWeight: 600 }}>{loading ? '\u00a0' : SHOW_AVAILABILITY ? `${availableCount} boards available now` : `${availableCount} boards listed`}</span>
          </div>
          <h1 style={{
            fontFamily: "var(--font-archivo), 'Arial Black', sans-serif", fontStretch: '112%',
            fontSize: 'clamp(2rem, 4.4vw, 3.75rem)', fontWeight: 800, color: '#fff',
            letterSpacing: '-0.03em', lineHeight: 1, margin: '0 0 16px', textWrap: 'balance',
          }}>
            Find a billboard anywhere in Nigeria
          </h1>
          <p className="mk-hero-sub" style={{ fontSize: '1.0625rem', color: '#DCE8F6', margin: '0 0 26px', maxWidth: 480, lineHeight: 1.6 }}>
            {SHOW_PRICES ? 'Photos, locations and guide prices from the media owners. Request a board and get a quote.' : 'Photos and locations from the media owners. Request a board and our team sends you a quotation.'}
          </p>

          {/* Search bar */}
          <div style={{ position: 'relative', maxWidth: 540 }}>
            <svg style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              type="text"
              placeholder="Search city, area or road"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                width: '100%', padding: '14px 14px 14px 44px',
                background: '#fff', border: 'none', borderRadius: 12,
                fontSize: '0.9375rem', color: '#0F172A', outline: 'none',
                fontFamily: 'inherit', boxSizing: 'border-box',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
              }}
            />
          </div>

          {/* Quick city filters */}
          <div className="mk-cities">
            {['all', 'Lagos', 'Abuja', 'Port Harcourt', 'Kano', 'Ibadan'].map(city => (
              <button
                key={city}
                className="filter-pill"
                onClick={() => changeState(QUICK_CITY_STATE[city] ?? city)}
                style={{
                  padding: '6px 14px', borderRadius: 999, fontSize: '0.875rem', fontWeight: 600,
                  background: (stateFilter === (QUICK_CITY_STATE[city] ?? city))
                    ? '#FFC21A' : 'rgba(10,24,54,0.55)',
                  color: (stateFilter === (QUICK_CITY_STATE[city] ?? city))
                    ? '#0B2A52' : '#fff',
                }}
              >
                {city === 'all' ? 'All cities' : city}
              </button>
            ))}
          </div>
        </div>
      </div>}

      {/* ── Body ── */}
      <div className="mk-body" style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 24px' }}>

        {/* Campaign builder CTA (not part of the MVP request flow) */}
        {!MVP_MODE && <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
          background: 'linear-gradient(135deg, #1B4F8A 0%, #0EA5E9 100%)',
          borderRadius: 14, padding: '18px 24px', marginBottom: 24, flexWrap: 'wrap',
        }}>
          <div>
            <p style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#fff', margin: '0 0 4px' }}>Ready to plan your campaign?</p>
            <p style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,0.7)', margin: 0 }}>Use our self-service builder — pick boards, get a quote, and submit in minutes.</p>
          </div>
          <a href="/campaign-builder" style={{
            padding: '10px 22px', background: '#F59E0B', color: '#fff', borderRadius: 10,
            fontSize: '0.875rem', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap',
            boxShadow: '0 4px 14px -4px rgba(245,158,11,0.6)',
          }}>
            Plan a campaign →
          </a>
        </div>}

        {/* Toolbar */}
        <div className="mk-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <p data-result-count className="mk-count" style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>
              {loading ? 'Loading...' : `${filtered.length} board${filtered.length !== 1 ? 's' : ''}`}
            </p>
            {!loading && filtered.length !== boards.length && (
              <span className="mk-total" style={{ fontSize: '0.75rem', color: '#64748B' }}>of {boards.length} total</span>
            )}
            {filtersActive && (
              <button onClick={clearFilters} style={{ background: 'none', border: 'none', padding: 0, color: '#1B4F8A', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                Clear filters
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className={`mk-filter-btn${filterCount ? ' on' : ''}`} onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen} data-filter-toggle>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="10" y1="18" x2="14" y2="18"/></svg>
            Filters{filterCount > 0 && <b>{filterCount}</b>}
          </button>
          <div className="mk-seg" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === 'grid'} className={view === 'grid' ? 'on' : ''} onClick={() => changeView('grid')} data-view="grid">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
              Grid
            </button>
            <button role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'on' : ''} onClick={() => changeView('map')} onPointerEnter={() => loadMap()} onFocus={() => loadMap()} onTouchStart={() => loadMap()} data-view="map">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
              Map
            </button>
          </div>
          </div>
        </div>

        {/* Filters */}
        <div className={`mk-filters${filtersOpen ? ' open' : ''}`} style={{
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 20,
          background: '#fff', border: '1px solid #E8EDF2', borderRadius: 14, padding: 10,
          boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
        }}>
          {view === 'map' && (
            <div className="mk-search-inline">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="search" aria-label="Search boards" placeholder="Name, area or road…" value={search} onChange={e => setSearch(e.target.value)} className={search ? 'on' : ''} />
            </div>
          )}
          {SHOW_AVAILABILITY && <div className="mk-seg" aria-label="Availability">
            {(['available', 'all'] as const).map(st => (
              <button key={st} className={statusFilter === st ? 'on' : ''} onClick={() => setStatusFilter(st)}>
                {st === 'available' ? 'Available' : 'All'}
              </button>
            ))}
          </div>}
          <div className="mk-seg" aria-label="Static or digital" data-filter="kind">
            {(['all', 'static', 'digital'] as const).map(k => (
              <button key={k} className={kindFilter === k ? 'on' : ''} onClick={() => setKindFilter(k)}>
                {k === 'all' ? 'All' : k === 'static' ? 'Static' : 'Digital'}
              </button>
            ))}
          </div>

          <select aria-label="State" className={`mk-select${stateFilter !== 'all' ? ' on' : ''}`} value={stateFilter} onChange={e => changeState(e.target.value)}>
            <option value="all">All states</option>
            {stateOptions.map(st => <option key={st} value={st}>{stateLabel(st)}</option>)}
          </select>
          <select aria-label="Area" data-filter="area" className={`mk-select${areaFilter !== 'all' ? ' on' : ''}`} value={areaFilter} onChange={e => setAreaFilter(e.target.value)} disabled={areas.length === 0}>
            <option value="all">{areas.length === 0 ? 'No areas listed' : 'All areas'}</option>
            {areas.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <select aria-label="Format" className={`mk-select${formatFilter !== 'all' ? ' on' : ''}`} value={formatFilter} onChange={e => setFormatFilter(e.target.value)}>
            <option value="all">All formats</option>
            {FORMAT_GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>
          <select aria-label="Verification" data-filter="verification" className={`mk-select${verifyFilter !== 'all' ? ' on' : ''}`} value={verifyFilter} onChange={e => setVerifyFilter(e.target.value)}>
            {VERIFICATION_FILTERS.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>
          <select aria-label="What's nearby" data-filter="nearby" className={`mk-select${nearFilter !== 'all' ? ' on' : ''}`} value={nearFilter}
            onChange={e => { const v = e.target.value as IntelFilter | 'all'; setNearFilter(v); if (v !== 'all') trackMap('filter', v); }}>
            <option value="all">Surroundings</option>
            {INTEL_FILTERS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          {/* Most rates are private in MVP ("Request quote"), so a budget filter would mislead. */}
          {!MVP_MODE && <select aria-label="Budget" className={`mk-select${priceMax !== Infinity ? ' on' : ''}`} value={priceMax === Infinity ? '' : priceMax} onChange={e => setPriceMax(e.target.value ? Number(e.target.value) : Infinity)}>
            {BUDGET_BANDS.map(b => (
              <option key={b.label} value={b.value === Infinity ? '' : b.value}>{b.label}</option>
            ))}
          </select>}
        </div>

        {/* Loading */}
        {loading && (
          <div className="mk-grid" role="status" aria-label="Loading boards">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="bc" aria-hidden="true">
                <div className="bc-photo skeleton" style={{ borderRadius: 0 }} />
                <div className="bc-body">
                  <div className="skeleton" style={{ height: 17, width: '82%' }} />
                  <div className="skeleton" style={{ height: 13, width: '46%', marginTop: 9 }} />
                  <div className="skeleton" style={{ height: 13, width: '60%', marginTop: 9 }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty */}
        {!loading && filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: '80px 0' }}>
            <div style={{ width: 56, height: 56, borderRadius: 14, background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </div>
            {boards.length === 0 ? (
              <>
                <p style={{ fontSize: '1rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>No boards listed yet</p>
                <p style={{ fontSize: '0.875rem', color: '#64748B', margin: '0 0 24px', maxWidth: 360, marginLeft: 'auto', marginRight: 'auto', lineHeight: 1.6 }}>
                  OOH Platform is Nigeria&apos;s billboard marketplace. Media owners list their locations here; buyers request them and get a quote.
                </p>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <a href="/signup?role=agency" style={{ padding: '10px 22px', background: '#1B4F8A', color: '#fff', border: 'none', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' }}>
                    Create a buyer account →
                  </a>
                  <a href="/signup?role=owner" style={{ padding: '10px 22px', background: '#fff', color: '#1B4F8A', border: '1.5px solid #1B4F8A', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' }}>
                    List your board
                  </a>
                </div>
              </>
            ) : (
              <>
                <p style={{ fontSize: '1rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>No boards match your filters</p>
                <p style={{ fontSize: '0.875rem', color: '#64748B', margin: '0 0 20px' }}>Try adjusting your search or clearing filters</p>
                <button
                  onClick={clearFilters}
                  style={{ padding: '8px 18px', background: '#1B4F8A', color: '#fff', border: 'none', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Clear all filters
                </button>
              </>
            )}
          </div>
        )}

        {/* Grid */}
        {!loading && filtered.length > 0 && view === 'grid' && (
          <div className="mk-grid">
            {filtered.map((board, i) => {
              const fresh = freshText(board);
              const priced = hasPrice(board);
              const spec = [FORMAT_LABELS[board.format] ?? board.format, board.width && board.height ? `${board.width}m × ${board.height}m` : null, board.illuminated ? 'Lit' : null].filter(Boolean).join(' · ');
              return (
                <Link
                  key={board.id}
                  href={boardPath(board)}
                  className="board-card bc"
                  onClick={() => carryBoard(board)}
                  style={{ animation: `mkIn 0.45s cubic-bezier(.23,1,.32,1) ${Math.min(i, 8) * 0.035}s both` }}
                >
                  {/* Photo when we have one, otherwise the format illustration */}
                  <div className="bc-photo">
                    {board.photo_urls?.[0]
                      ? <BoardPhoto src={board.photo_urls[0]} alt={displayName(board.name)} eager={i < 3} sizes="(max-width: 640px) 120px, (max-width: 1000px) 50vw, 360px" />
                      : <div className="bc-mock"><BoardMockup format={board.format} illuminated={!!board.illuminated} status={board.status} /></div>}
                    <span className="bc-lamps" aria-hidden="true"><i /><i /><i /></span>
                    <span className="bc-save"><SaveButton boardId={board.id} name={displayName(board.name)} /></span>
                    {board.status !== 'available' && <span className="bc-status"><StatusBadge status={board.status} /></span>}
                  </div>

                  <div className="bc-body">
                    <p className="bc-name">{displayName(board.name)}</p>
                    <p className="bc-place">{[board.area, board.city].filter(Boolean).join(', ') || UNKNOWN}</p>
                    <p className="bc-spec">{spec}</p>
                    <div className="bc-tags">
                      {fresh ? <span className="bc-fresh" data-fresh>{fresh}</span> : <VerificationBadge status={board.verification_status} small />}
                      {board.activeListing && <TrustBadgePill badge={board.activeListing.badge} small />}
                    </div>
                    <div className="bc-foot">
                      <div>
                        <p className={`bc-price${priced ? '' : ' none'}`} title={!priced ? undefined : effectiveRate(board) ? PUBLIC_PRICE_NOTE : GUIDE_NOTE}>
                          {priced ? <>{rateText(board)}<small> /mo</small></> : 'Price on request'}
                        </p>
                        {priced && !effectiveRate(board) && <p className="bc-price-sub">Guide price</p>}
                      </div>
                      <span className="bc-go">View board</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Footer CTA */}
        {!loading && view === 'grid' && (
          <div id="how" style={{
            marginTop: 60, background: '#0F172A', borderRadius: 20,
            padding: '40px 32px', textAlign: 'center',
          }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              background: 'rgba(255,255,255,0.08)', borderRadius: 999, padding: '4px 12px', marginBottom: 20,
            }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#F59E0B' }} />
              <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.6)', fontWeight: 500 }}>How it works</span>
            </div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.03em', margin: '0 0 14px' }}>
              {MVP_MODE ? 'From enquiry to booking' : 'Book outdoor advertising in 3 steps'}
            </h2>
            <p style={{ fontSize: '0.9375rem', color: 'rgba(255,255,255,0.45)', margin: '0 auto 36px', maxWidth: 440 }}>
              {MVP_MODE ? 'No cold calls. No scattered WhatsApp chains.' : 'No cold calls. No site visits. No spreadsheets.'}
            </p>
            <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, maxWidth: 640, margin: '0 auto 36px', textAlign: 'left' }}>
              {(MVP_MODE ? [
                { num: '01', title: 'Browse & filter', body: 'Find boards by area, format and verification — in a grid or on the map.' },
                { num: '02', title: 'Send an enquiry', body: 'Pick your dates. We ask the media owner whether the board is free and what it costs.' },
                { num: '03', title: 'Agree, then we confirm', body: 'Accept the quote or negotiate. Our team then confirms with the owner; nothing is booked until they do.' },
              ] : [
                { num: '01', title: 'Browse & filter', body: 'Find boards by city, format, size, and budget on one page.' },
                { num: '02', title: 'Request a quote', body: 'Submit your campaign dates and budget. Owner responds in 24h.' },
                { num: '03', title: 'Go live', body: 'Sign digitally, upload creatives, and track compliance in real time.' },
              ]).map(({ num, title, body }) => (
                <div key={num} style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: '16px' }}>
                  <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#93C5FD', margin: '0 0 8px', letterSpacing: '0.06em' }}>{num}</p>
                  <p style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#fff', margin: '0 0 6px' }}>{title}</p>
                  <p style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,0.45)', margin: 0, lineHeight: 1.5 }}>{body}</p>
                </div>
              ))}
            </div>
            <button
              onClick={() => router.push(MVP_MODE ? '/signup?role=agency' : '/signup')}
              style={{
                padding: '12px 28px', background: '#1B4F8A', color: '#fff',
                border: 'none', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 700,
                cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              Create a free account →
            </button>
          </div>
        )}
      </div>

      {/* Map explorer: list + map filling the rest of the screen */}
      {!loading && filtered.length > 0 && view === 'map' && (
        <MapExplorer
          boards={explorerBoards}
          filterKey={filterKey}
          onOpen={openBoard}
          onGrid={() => changeView('grid')}
          initialCamera={camera}
          onCamera={saveCamera}
          intel={intel}
        />
      )}

      {/* Board detail modal */}
      {selected && (
        <BoardModal board={selected} onClose={() => setSelected(null)} onRequestQuote={handleQuote} intel={intel.get(selected.id)} />
      )}
      {!selected && <WhatsAppButton message="Hi, I'm looking at billboards on OOH Platform and I'd like some help choosing." bottom={view === 'map' ? 40 : 20} mobileBottom={view === 'map' ? 172 : undefined} />}
      {!selected && <ShortlistTray bottom={view === 'map' ? 16 : 20} mobileBottom={view === 'map' ? 172 : undefined} />}
    </div>
  );
}

export default function MarketplacePage() {
  return (
    <RequirePlatformAuth>
      <MarketplaceContent />
    </RequirePlatformAuth>
  );
}
