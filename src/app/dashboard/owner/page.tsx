'use client';

/**
 * The media owner's main dashboard. Tabs: Boards (their inventory), Bookings,
 * Messages, Earnings, Calendar, Analytics, Rate card and Invoices.
 * In launch mode only the Boards tab shows (mvpTabs in src/lib/mvp.ts); an
 * owner's home page is their requests list instead.
 */

import OwnerApprovalNotice from '@/components/owner/OwnerApprovalNotice';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import DownloadInvoice from '@/components/invoice/DownloadInvoice';
import LocationPinPickerLoader from './post-board/LocationPinPickerLoader';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { supabase } from '@/lib/supabase';
import { SkeletonGrid, SkeletonTable } from '@/components/ui/Skeleton';
import OnboardingWizard from '@/components/onboarding/OnboardingWizard';
import { useToast } from '@/components/ui/Toast';
import { getActivityActor, logActivity } from '@/lib/activity-log';
import PrintStatusPanel from '@/components/print/PrintStatusPanel';
import { attachVisibleRates, fillOwnerAgreedRates } from '@/lib/board-rates';
import { type PrintTask, PRINT_STATUS_LABELS, PRINT_STATUS_STYLE, fetchPrintTasksForBookings } from '@/lib/print-tasks';
import { VerificationBadge } from '@/lib/board-verification';
import { mvpTabs } from '@/lib/mvp';
import { BOARD_PUBLIC_COLUMNS, withBoardPrivate } from '@/lib/board-private';

// ── Types ──────────────────────────────────────────────────────────────────

type Board = {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  format: string;
  asking_rate: number;
  width: number;
  height: number;
  illuminated: boolean;
  face_count: number;
  latitude: number | null;
  longitude: number | null;
  status: 'available' | 'booked' | 'unavailable' | 'decommissioned';
  rate_card: RateCardData | null;
  photo_urls: string[] | null;
  contact_phone: string | null;
  area: string | null;
  verification_status: string | null;
  created_at: string;
};

type Booking = {
  id: string;
  board_id: string;
  campaign_id?: string | null;
  status: string;
  offered_rate: number;
  agreed_rate: number | null;
  start_date: string;
  end_date: string;
  duration_months: number | null;
  created_at: string;
  mpo_number?: string | null;
  mpo_issued_at?: string | null;
  mpo_agency_name?: string | null;
  boards: { name: string; city: string; format: string };
  campaigns: { id: string; name: string; client_name: string | null; agency_id: string | null; client_id: string | null };
};

type Message = {
  id: string;
  booking_id: string;
  sender_role: string;
  content: string;
  message_type: string;
  offered_rate: number | null;
  created_at: string;
  bookings: { boards: { name: string } };
};

type BoardForm = {
  name: string;
  format: string;
  address: string;
  city: string;
  area: string;
  state: string;
  width: string;
  height: string;
  asking_rate: string;
  face_count: string;
  illuminated: boolean;
  latitude: string;
  longitude: string;
  contact_phone: string;
};

const EMPTY_FORM: BoardForm = {
  name: '', format: 'billboard', address: '', city: '', area: '', state: '',
  width: '', height: '', asking_rate: '', face_count: '1',
  illuminated: false, latitude: '', longitude: '', contact_phone: '',
};

// ── Helpers ────────────────────────────────────────────────────────────────

function formatNaira(n: number | null | undefined) {
  if (!n) return '₦0';
  if (n >= 1_000_000) return '₦' + (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return '₦' + (n / 1_000).toFixed(0) + 'K';
  return '₦' + Number(n).toLocaleString('en-NG');
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateShort(d: string) {
  return new Date(d).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

function getDaysLeft(end: string) {
  return Math.ceil((new Date(end).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

const FORMAT_LABELS: Record<string, string> = {
  billboard: 'Billboard', unipole: 'Unipole', gantry: 'Gantry',
  bridge_panel: 'Bridge Panel', wall_drape: 'Wall Drape',
};

const FORMAT_OPTIONS = [
  { value: 'billboard',    label: 'Billboard' },
  { value: 'unipole',      label: 'Unipole' },
  { value: 'gantry',       label: 'Gantry' },
  { value: 'bridge_panel', label: 'Bridge Panel' },
  { value: 'wall_drape',   label: 'Wall Drape' },
];

const NIGERIA_STATES = [
  'Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River',
  'Delta','Ebonyi','Edo','Ekiti','Enugu','FCT - Abuja','Gombe','Imo','Jigawa','Kaduna',
  'Kano','Katsina','Kebbi','Kogi','Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo',
  'Osun','Oyo','Plateau','Rivers','Sokoto','Taraba','Yobe','Zamfara',
];

// ── Small components ───────────────────────────────────────────────────────

function BoardStatusPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; dot: string; label: string }> = {
    available:      { bg: '#ECFDF5', color: '#065F46', dot: '#10B981', label: 'Available' },
    booked:         { bg: '#EFF6FF', color: '#1E3A8A', dot: '#3B82F6', label: 'Booked' },
    unavailable:    { bg: '#FFFBEB', color: '#92400E', dot: '#F59E0B', label: 'Unavailable' },
    decommissioned: { bg: '#F1F5F9', color: '#475569', dot: '#94A3B8', label: 'Decommissioned' },
  };
  const cfg = map[status] || map.available;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: cfg.bg, color: cfg.color, padding: '3px 9px', borderRadius: '999px', fontSize: '0.6875rem', fontWeight: 600 }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: cfg.dot }} />
      {cfg.label}
    </span>
  );
}

function BookingPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; dot: string; label: string }> = {
    pending:     { bg: '#FFFBEB', color: '#92400E', dot: '#F59E0B', label: 'Pending' },
    negotiating: { bg: '#EFF6FF', color: '#1E3A8A', dot: '#3B82F6', label: 'Negotiating' },
    agreed:      { bg: '#F5F3FF', color: '#3730A3', dot: '#8B5CF6', label: 'Agreed' },
    signed:      { bg: '#F5F3FF', color: '#3730A3', dot: '#8B5CF6', label: 'Signed' },
    live:        { bg: '#ECFDF5', color: '#065F46', dot: '#10B981', label: 'Live' },
    completed:   { bg: '#EFF6FF', color: '#1E3A8A', dot: '#3B82F6', label: 'Completed' },
    declined:    { bg: '#FEF2F2', color: '#7F1D1D', dot: '#EF4444', label: 'Declined' },
  };
  const cfg = map[status] || map.pending;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: cfg.bg, color: cfg.color, padding: '3px 9px', borderRadius: '999px', fontSize: '0.6875rem', fontWeight: 600 }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: cfg.dot }} />
      {cfg.label}
    </span>
  );
}

function StatBlock({ label, value, bar, sub }: { label: string; value: string; bar: string; sub?: string }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: '12px', padding: '18px 20px' }}>
      <p style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 8px' }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ display: 'block', width: 3, height: 28, background: bar, borderRadius: 2, flexShrink: 0 }} />
        <span style={{ fontSize: '1.875rem', fontWeight: 700, color: '#0F172A', letterSpacing: '-0.03em', fontFamily: 'monospace' }}>{value}</span>
      </div>
      {sub && <p style={{ fontSize: '0.6875rem', color: '#CBD5E1', margin: '4px 0 0' }}>{sub}</p>}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#374151', marginBottom: 5 }}>
      {children}
    </label>
  );
}

function FieldInput({ value, onChange, type = 'text', placeholder, required }: {
  value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string; required?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      required={required}
      style={{
        width: '100%', padding: '8px 10px',
        border: '1px solid #E2E8F0', borderRadius: '7px',
        fontSize: '0.875rem', outline: 'none',
        fontFamily: 'inherit', boxSizing: 'border-box',
        color: '#0F172A', background: '#fff',
      }}
      onFocus={e => e.currentTarget.style.borderColor = '#7C3AED'}
      onBlur={e => e.currentTarget.style.borderColor = '#E2E8F0'}
    />
  );
}

// ── Rate Card ─────────────────────────────────────────────────────────────

type RateCardData = {
  baseRate: number;
  seasons: { id: string; label: string; emoji: string; multiplier: number }[];
  durations: { months: number; label: string; discount: number }[];
};

const DEFAULT_SEASONS = [
  { id: 'regular',  label: 'Regular',          emoji: '📅', multiplier: 1.0  },
  { id: 'q4',       label: 'Q4 (Oct–Dec)',      emoji: '📈', multiplier: 1.3  },
  { id: 'festive',  label: 'Festive (Dec–Jan)', emoji: '🎉', multiplier: 1.5  },
  { id: 'ramadan',  label: 'Ramadan',           emoji: '🌙', multiplier: 1.2  },
];

const DEFAULT_DURATIONS = [
  { months: 1,  label: '1 month',  discount: 0    },
  { months: 3,  label: '3 months', discount: 0.05 },
  { months: 6,  label: '6 months', discount: 0.10 },
  { months: 12, label: '12 months',discount: 0.15 },
];

function loadRateCard(board: Board): RateCardData {
  // Supabase is the source of truth; fall back to localStorage cache, then defaults
  if (board.rate_card) return board.rate_card;
  try {
    const raw = localStorage.getItem(`ooh_rate_card_${board.id}`);
    if (raw) return JSON.parse(raw) as RateCardData;
  } catch {}
  return { baseRate: board.asking_rate, seasons: DEFAULT_SEASONS.map(s => ({ ...s })), durations: DEFAULT_DURATIONS.map(d => ({ ...d })) };
}

async function saveRateCard(boardId: string, card: RateCardData) {
  // Persist to both Supabase and localStorage
  localStorage.setItem(`ooh_rate_card_${boardId}`, JSON.stringify(card));
  await supabase.from('boards').update({ rate_card: card }).eq('id', boardId);
}

function RateCardTab({ boards, formatNaira, onSave }: { boards: Board[]; formatNaira: (n: number) => string; onSave: () => void }) {
  const [selectedBoardId, setSelectedBoardId] = useState<string>(boards[0]?.id || '');
  const [card, setCard] = useState<RateCardData | null>(null);
  const [previewSeason, setPreviewSeason] = useState<string>('regular');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedBoard = boards.find(b => b.id === selectedBoardId);

  useEffect(() => {
    if (selectedBoardId && selectedBoard) {
      setCard(loadRateCard(selectedBoard));
    }
  }, [selectedBoardId]);

  if (boards.length === 0) {
    return (
      <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '4rem', textAlign: 'center' }}>
        <p style={{ fontSize: '0.875rem', color: '#94A3B8', margin: 0 }}>Add boards first to configure rate cards</p>
      </div>
    );
  }

  if (!card || !selectedBoard) return null;

  function updateSeason(id: string, multiplier: number) {
    setCard(prev => prev ? ({ ...prev, seasons: prev.seasons.map(s => s.id === id ? { ...s, multiplier } : s) }) : prev);
  }

  function updateDiscount(months: number, discount: number) {
    setCard(prev => prev ? ({ ...prev, durations: prev.durations.map(d => d.months === months ? { ...d, discount } : d) }) : prev);
  }

  async function handleSave() {
    if (!card) return;
    setSaving(true);
    await saveRateCard(selectedBoardId, card);
    setSaving(false);
    setSaved(true);
    onSave();
    setTimeout(() => setSaved(false), 2000);
  }

  const effectiveRate = (season: typeof DEFAULT_SEASONS[0], dur: typeof DEFAULT_DURATIONS[0]) =>
    Math.round(card.baseRate * season.multiplier * (1 - dur.discount));

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
        <div>
          <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Rate Card</h2>
          <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>
            Set seasonal multipliers and duration discounts per board. Rates appear automatically in negotiations.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          style={{ padding: '9px 20px', background: saved ? '#10B981' : saving ? '#A78BFA' : '#7C3AED', color: '#fff', border: 'none', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', transition: 'background 0.3s' }}
        >
          {saving ? 'Saving…' : saved ? '✓ Saved' : 'Save rate card'}
        </button>
      </div>

      {/* Board selector */}
      <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '14px 18px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: 16 }}>
        <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#374151', margin: 0, flexShrink: 0 }}>Board</p>
        <select
          value={selectedBoardId}
          onChange={e => setSelectedBoardId(e.target.value)}
          style={{ flex: 1, padding: '8px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', color: '#0F172A', fontFamily: 'inherit', cursor: 'pointer', outline: 'none', background: '#fff' }}
        >
          {boards.map(b => (
            <option key={b.id} value={b.id}>{b.name} — {b.city}</option>
          ))}
        </select>
        <div style={{ flexShrink: 0, textAlign: 'right' }}>
          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '0 0 2px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Current asking rate</p>
          <p style={{ fontSize: '1rem', fontWeight: 800, color: '#7C3AED', fontFamily: 'monospace', margin: 0 }}>{formatNaira(selectedBoard.asking_rate)}/mo</p>
        </div>
      </div>

      <div className="resp-form-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>

        {/* Base rate */}
        <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '18px 20px' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 12px' }}>Base rate (₦/month)</p>
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontSize: '0.9375rem', fontWeight: 700, color: '#7C3AED' }}>₦</span>
            <input
              type="number"
              value={card.baseRate}
              onChange={e => setCard(prev => prev ? ({ ...prev, baseRate: parseFloat(e.target.value) || 0 }) : prev)}
              style={{ width: '100%', padding: '10px 12px 10px 28px', border: '1.5px solid #DDD6FE', borderRadius: 9, fontSize: '1.125rem', fontWeight: 700, fontFamily: 'monospace', color: '#0F172A', outline: 'none', boxSizing: 'border-box', background: '#FAFAFF' }}
              onFocus={e => e.currentTarget.style.borderColor = '#7C3AED'}
              onBlur={e => e.currentTarget.style.borderColor = '#DDD6FE'}
            />
          </div>
          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '6px 0 0' }}>
            This overrides the board&apos;s asking rate for negotiation guidance. It doesn&apos;t change what&apos;s publicly listed.
          </p>
        </div>

        {/* Duration discounts */}
        <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '18px 20px' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 12px' }}>Duration discounts</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {card.durations.map(dur => (
              <div key={dur.months} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: '#475569', minWidth: 80 }}>{dur.label}</span>
                <div style={{ flex: 1, position: 'relative' }}>
                  <input
                    type="range"
                    min={0} max={30} step={1}
                    value={Math.round(dur.discount * 100)}
                    onChange={e => updateDiscount(dur.months, parseFloat(e.target.value) / 100)}
                    style={{ width: '100%', accentColor: '#7C3AED' }}
                  />
                </div>
                <span style={{
                  minWidth: 48, textAlign: 'right', fontSize: '0.8125rem', fontWeight: 700,
                  color: dur.discount === 0 ? '#94A3B8' : '#7C3AED',
                  fontFamily: 'monospace',
                }}>
                  {dur.discount === 0 ? '—' : `-${Math.round(dur.discount * 100)}%`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Seasonal multipliers */}
      <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '18px 20px', marginBottom: '1rem' }}>
        <p style={{ fontSize: '0.75rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 14px' }}>Seasonal multipliers</p>
        <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
          {card.seasons.map(season => (
            <div
              key={season.id}
              style={{
                background: previewSeason === season.id ? '#F5F3FF' : '#F8FAFC',
                border: `1.5px solid ${previewSeason === season.id ? '#DDD6FE' : '#E8EDF2'}`,
                borderRadius: 10, padding: '14px',
                cursor: 'pointer', transition: 'all 0.15s',
              }}
              onClick={() => setPreviewSeason(season.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: '1.125rem' }}>{season.emoji}</span>
                {previewSeason === season.id && (
                  <span style={{ fontSize: '0.5625rem', fontWeight: 700, color: '#7C3AED', background: '#EDE9FE', padding: '2px 6px', borderRadius: 999, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Preview</span>
                )}
              </div>
              <p style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', margin: '0 0 8px' }}>{season.label}</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="number"
                  min={0.5} max={3} step={0.05}
                  value={season.multiplier}
                  onClick={e => e.stopPropagation()}
                  onChange={e => updateSeason(season.id, parseFloat(e.target.value) || 1)}
                  style={{ width: '60px', padding: '5px 8px', border: '1px solid #E2E8F0', borderRadius: 6, fontSize: '0.875rem', fontWeight: 700, fontFamily: 'monospace', color: '#0F172A', outline: 'none', textAlign: 'center' }}
                  onFocus={e => { e.stopPropagation(); e.currentTarget.style.borderColor = '#7C3AED'; }}
                  onBlur={e => e.currentTarget.style.borderColor = '#E2E8F0'}
                />
                <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>×</span>
                <span style={{
                  fontSize: '0.75rem', fontWeight: 700,
                  color: season.multiplier > 1 ? '#059669' : season.multiplier < 1 ? '#DC2626' : '#94A3B8',
                }}>
                  {season.multiplier > 1 ? `+${Math.round((season.multiplier - 1) * 100)}%` : season.multiplier < 1 ? `-${Math.round((1 - season.multiplier) * 100)}%` : 'base'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Preview matrix */}
      <div style={{ background: '#0F172A', borderRadius: 12, padding: '20px 22px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div>
            <p style={{ fontSize: '0.875rem', fontWeight: 700, color: '#F8FAFC', margin: '0 0 3px' }}>Effective rate matrix</p>
            <p style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)', margin: 0 }}>
              Rates after seasonal multiplier + duration discount — what you&apos;d quote in negotiations
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {card.seasons.map(s => (
              <button
                key={s.id}
                onClick={() => setPreviewSeason(s.id)}
                style={{
                  padding: '4px 10px', borderRadius: 6, fontSize: '0.6875rem', fontWeight: 600, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  background: previewSeason === s.id ? '#7C3AED' : 'rgba(255,255,255,0.08)',
                  color: previewSeason === s.id ? '#fff' : 'rgba(255,255,255,0.5)',
                }}
              >
                {s.emoji} {s.label.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Matrix grid */}
        <div style={{ display: 'grid', gridTemplateColumns: `120px repeat(${card.durations.length}, 1fr)`, gap: '1px', background: 'rgba(255,255,255,0.05)', borderRadius: 8, overflow: 'hidden' }}>
          {/* Header row */}
          <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.03)' }} />
          {card.durations.map(d => (
            <div key={d.months} style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.03)', textAlign: 'center' }}>
              <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'rgba(255,255,255,0.5)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{d.label}</p>
              {d.discount > 0 && <p style={{ fontSize: '0.5625rem', color: '#10B981', margin: '2px 0 0', fontWeight: 600 }}>-{Math.round(d.discount * 100)}%</p>}
            </div>
          ))}
          {/* Data rows — one per season, highlight selected */}
          {card.seasons.map(season => {
            const isActive = previewSeason === season.id;
            return (
              <>
                <div key={season.id + '-label'} style={{ padding: '10px 12px', background: isActive ? 'rgba(124,58,237,0.2)' : 'rgba(255,255,255,0.02)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: '0.875rem' }}>{season.emoji}</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: isActive ? 700 : 500, color: isActive ? '#C4B5FD' : 'rgba(255,255,255,0.4)' }}>{season.label.split(' ')[0]}</span>
                  {season.multiplier !== 1 && (
                    <span style={{ fontSize: '0.5625rem', color: season.multiplier > 1 ? '#10B981' : '#F87171', fontWeight: 700 }}>
                      {season.multiplier > 1 ? `+${Math.round((season.multiplier - 1) * 100)}%` : `-${Math.round((1 - season.multiplier) * 100)}%`}
                    </span>
                  )}
                </div>
                {card.durations.map(dur => {
                  const rate = effectiveRate(season, dur);
                  return (
                    <div key={season.id + '-' + dur.months} style={{ padding: '10px 12px', background: isActive ? 'rgba(124,58,237,0.12)' : 'rgba(255,255,255,0.02)', textAlign: 'center', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>
                      <p style={{ fontSize: '0.875rem', fontWeight: isActive ? 800 : 600, color: isActive ? '#E9D5FF' : 'rgba(255,255,255,0.55)', margin: 0, fontFamily: 'monospace', letterSpacing: '-0.01em' }}>
                        {formatNaira(rate)}
                      </p>
                      {dur.months > 1 && (
                        <p style={{ fontSize: '0.5625rem', color: 'rgba(255,255,255,0.25)', margin: '2px 0 0' }}>
                          {formatNaira(rate * dur.months)} total
                        </p>
                      )}
                    </div>
                  );
                })}
              </>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Main content ───────────────────────────────────────────────────────────

function OwnerContent() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [creativesByBooking, setCreativesByBooking] = useState<Record<string, { id: string; file_url: string; file_name: string; file_size: number | null; status: string; notes: string | null }>>({});
  const [printTasksByBooking, setPrintTasksByBooking] = useState<Record<string, PrintTask>>({});
  const [printPanelFor, setPrintPanelFor] = useState<Booking | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wizardName, setWizardName] = useState('');
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'boards' | 'bookings' | 'messages' | 'earnings' | 'calendar' | 'analytics' | 'rate-card' | 'invoices'>('boards');
  const [reviewingCreative, setReviewingCreative] = useState<{ bookingId: string; fileUrl: string; fileName: string; creativeId: string } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const searchParams = useSearchParams();

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'bookings' || tab === 'messages' || tab === 'earnings' || tab === 'calendar' || tab === 'analytics' || tab === 'rate-card' || tab === 'invoices') {
      setActiveTab(tab as typeof activeTab);
    }
  }, [searchParams]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setWizardName(user?.user_metadata?.full_name || '');
    });
  }, []);

  // Invoices state
  type MPI = {
    id: string;
    invoice_number: string;
    client_name: string;
    status: string;
    total_amount: number;
    due_date: string | null;
    campaign_id: string | null;
    compiled_invoice_id: string | null;
    created_at: string;
    campaign?: { id: string; name: string } | null;
    items?: { description: string; total: number; booking_id?: string | null }[];
  };
  const [ownerInvoices, setOwnerInvoices] = useState<MPI[]>([]);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [showMPIPanel, setShowMPIPanel] = useState(false);
  const [mpiForm, setMpiForm] = useState({ bookingId: '', agencyName: '', agencyEmail: '', dueDate: '', notes: '', taxRate: '0' });
  const [mpiSaving, setMpiSaving] = useState(false);

  async function fetchOwnerInvoices() {
    const { data: { session: invSession } } = await supabase.auth.getSession();
    const invUid = invSession?.user?.id;
    if (!invUid) { setInvoicesLoaded(true); return; }
    const { data } = await supabase
      .from('invoices')
      .select('*, campaign:campaigns(id, name), items:invoice_items(description, total, booking_id)')
      .eq('invoice_type', 'media_partner')
      .eq('owner_id', invUid)
      .order('created_at', { ascending: false });
    if (data) setOwnerInvoices(data as unknown as MPI[]);
    setInvoicesLoaded(true);
  }

  async function createMPI() {
    if (!mpiForm.agencyName.trim()) { showToast('Enter agency name', 'error'); return; }
    if (!mpiForm.bookingId) { showToast('Select a booking', 'error'); return; }
    setMpiSaving(true);
    try {
      const res = await fetch('/api/invoices/media-partner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          booking_id: mpiForm.bookingId,
          agency_name: mpiForm.agencyName.trim(),
          agency_email: mpiForm.agencyEmail.trim() || undefined,
          due_date: mpiForm.dueDate || undefined,
          notes: mpiForm.notes.trim() || undefined,
          tax_rate: parseFloat(mpiForm.taxRate) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setOwnerInvoices(prev => [data as MPI, ...prev]);
      setShowMPIPanel(false);
      setMpiForm({ bookingId: '', agencyName: '', agencyEmail: '', dueDate: '', notes: '', taxRate: '0' });
      showToast('Invoice created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed', 'error');
    } finally {
      setMpiSaving(false);
    }
  }

  async function sendMPI(id: string) {
    const res = await fetch('/api/invoices/media-partner', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: 'sent' }),
    });
    if (res.ok) {
      setOwnerInvoices(prev => prev.map(i => i.id === id ? { ...i, status: 'sent' } : i));
      showToast('Invoice sent to agency');
    } else {
      showToast('Send failed', 'error');
    }
  }

  // Board management state
  const [showPanel, setShowPanel] = useState(false);
  const [editingBoard, setEditingBoard] = useState<Board | null>(null);
  const [form, setForm] = useState<BoardForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const { toast: showToast } = useToast();
  const [copiedBoardId, setCopiedBoardId] = useState<string | null>(null);
  const [panelPhotos, setPanelPhotos] = useState<string[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);

  useEffect(() => { fetchData(); }, []);

  async function fetchData() {
    try {
      const { data: { session: ownerSession } } = await supabase.auth.getSession();
      const uid = ownerSession?.user?.id;
      if (!uid) { setBoards([]); setBookings([]); setLoading(false); return; }
      setUserId(uid);

      const [boardsRes, bookingsRes] = await Promise.all([
        supabase.from('boards').select(BOARD_PUBLIC_COLUMNS).eq('owner_id', uid).order('created_at', { ascending: false }).limit(200),
        supabase
          .from('bookings')
          .select('*, boards!inner(name, city, format, owner_id), campaigns(id, name, client_name, agency_id, client_id)')
          .eq('boards.owner_id', uid)
          .not('status', 'eq', 'declined')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (boardsRes.error) throw boardsRes.error;
      if (bookingsRes.error) throw bookingsRes.error;

      // Rates live in the private board_rates table (migration 035) — the owner may always read their own.
      if (boardsRes.data) setBoards(await attachVisibleRates(await withBoardPrivate(boardsRes.data as unknown as Board[])) as Board[]);
      if (bookingsRes.data) {
        const bks = await fillOwnerAgreedRates(bookingsRes.data as unknown as Booking[]);
        setBookings(bks);
        if (bks.length > 0) {
          // Messages scoped to this owner's bookings only
          const bookingIds = bks.map(b => b.id);
          const [crRes, msgRes] = await Promise.all([
            supabase
              .from('creative_uploads')
              .select('id, booking_id, file_url, file_name, file_size, status, notes')
              .in('booking_id', bookingIds)
              .order('created_at', { ascending: false }),
            supabase
              .from('messages')
              .select('*, bookings(boards(name))')
              .in('booking_id', bookingIds)
              .eq('sender_role', 'agency')
              .order('created_at', { ascending: false })
              .limit(20),
          ]);
          if (crRes.data) {
            const crMap: Record<string, typeof crRes.data[0]> = {};
            crRes.data.forEach(c => { if (!crMap[c.booking_id]) crMap[c.booking_id] = c; });
            setCreativesByBooking(crMap);
          }
          if (msgRes.data) setMessages(msgRes.data as unknown as Message[]);
          setPrintTasksByBooking(await fetchPrintTasksForBookings(bookingIds));
        }
      }
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }


  function openAdd() {
    setEditingBoard(null);
    setForm(EMPTY_FORM);
    setPanelPhotos([]);
    setShowPanel(true);
  }

  function openEdit(board: Board) {
    setEditingBoard(board);
    setForm({
      name: board.name,
      format: board.format,
      address: board.address || '',
      city: board.city || '',
      area: board.area || '',
      state: board.state || '',
      width: board.width ? String(board.width) : '',
      height: board.height ? String(board.height) : '',
      asking_rate: board.asking_rate ? String(board.asking_rate) : '',
      face_count: board.face_count ? String(board.face_count) : '1',
      illuminated: board.illuminated || false,
      latitude: board.latitude != null ? String(board.latitude) : '',
      longitude: board.longitude != null ? String(board.longitude) : '',
      contact_phone: board.contact_phone || '',
    });
    setPanelPhotos(board.photo_urls ?? []);
    setShowPanel(true);
  }

  async function saveBoard() {
    if (!form.name || !form.format || !form.city) return;
    setSaving(true);

    const payload = {
      name: form.name.trim(),
      format: form.format,
      address: form.address.trim() || null,
      city: form.city.trim(),
      area: form.area.trim() || null,
      state: form.state || null,
      width: form.width ? parseFloat(form.width) : null,
      height: form.height ? parseFloat(form.height) : null,
      // blank = buyers see "Request quote"
      asking_rate: form.asking_rate ? parseFloat(form.asking_rate) : null,
      face_count: parseInt(form.face_count) || 1,
      illuminated: form.illuminated,
      latitude: form.latitude ? parseFloat(form.latitude) : null,
      longitude: form.longitude ? parseFloat(form.longitude) : null,
      photo_urls: panelPhotos.length > 0 ? panelPhotos : null,
      contact_phone: form.contact_phone.trim() || null,
    };

    if (editingBoard) {
      const { error } = await supabase.from('boards').update(payload).eq('id', editingBoard.id);
      if (error) { showToast('Failed to update board', 'error'); setSaving(false); return; }
      showToast(`${form.name} updated`);
    } else {
      if (!userId) { showToast('Session expired — please refresh', 'error'); setSaving(false); return; }
      const { error } = await supabase.from('boards').insert({ ...payload, status: 'available', owner_id: userId });
      if (error) { showToast('Failed to add board', 'error'); setSaving(false); return; }
      showToast(`${form.name} added to your inventory`);
    }

    await fetchData();
    setShowPanel(false);
    setEditingBoard(null);
    setForm(EMPTY_FORM);
    setSaving(false);
  }

  async function toggleBoardStatus(board: Board) {
    if (board.status === 'booked') return; // can't toggle booked boards
    const next = board.status === 'available' ? 'unavailable' : 'available';
    const { error } = await supabase.from('boards').update({ status: next }).eq('id', board.id);
    if (!error) {
      setBoards(prev => prev.map(b => b.id === board.id ? { ...b, status: next as Board['status'] } : b));
      showToast(`${board.name} set to ${next}`);
      const actor = await getActivityActor();
      await logActivity({
        entityType: 'board',
        entityId: board.id,
        action: 'board.status_changed',
        summary: `${board.name} marked ${next}`,
        ...actor,
        changes: { status: { from: board.status, to: next } },
      });
    }
  }

  // ── Derived stats ──────────────────────────────────────────────────────

  const bookedCount = boards.filter(b => b.status === 'booked').length;
  const availableCount = boards.filter(b => b.status === 'available').length;
  const occupancyRate = boards.length > 0 ? Math.round((bookedCount / boards.length) * 100) : 0;
  const activeBookings = bookings.filter(b => ['live', 'agreed', 'signed'].includes(b.status));
  const monthlyEarnings = activeBookings.reduce((sum, b) => sum + (b.agreed_rate || b.offered_rate || 0), 0);
  const pendingBookings = bookings.filter(b => ['pending', 'negotiating'].includes(b.status));

  // ── Render ─────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ padding: '24px 20px', maxWidth: 1200, margin: '0 auto' }}>
        <SkeletonGrid cols={3} rows={1} />
        <div style={{ marginTop: 24 }}>
          <SkeletonTable rows={5} cols={4} />
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '50vh' }}>
        <div style={{ textAlign: 'center', maxWidth: 400 }}>
          <div style={{ width: 48, height: 48, background: '#FEF2F2', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <p style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>Failed to load dashboard</p>
          <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: '0 0 16px' }}>{fetchError}</p>
          <button onClick={() => { setFetchError(null); setLoading(true); fetchData(); }} style={{ background: '#7C3AED', color: '#fff', border: 'none', padding: '9px 20px', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Try again</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "'Inter', -apple-system, sans-serif" }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }
        .fade { animation: fadeUp 0.25s ease forwards; opacity: 0; }
        .row-hover:hover { background: #F5F8FF !important; }
        .row-hover:hover .row-actions { opacity: 1 !important; }
        .row-actions { opacity: 0; transition: opacity 0.15s; }
        .msg-row:hover { background: #F5F8FF; }
      `}</style>

      {/* ── Welcome strip ── */}
      <div className="welcome-strip" style={{
        background: '#fff', border: '1px solid #E8EDF2', borderRadius: 16,
        padding: '18px 24px', marginBottom: '1.5rem',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
      }}>
        {/* Left: avatar + greeting */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 46, height: 46, borderRadius: 13, flexShrink: 0,
            background: 'linear-gradient(135deg, #7C3AED 0%, #8B5CF6 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 9l9-6 9 6"/><line x1="9" y1="21" x2="9" y2="13"/><line x1="15" y1="21" x2="15" y2="13"/>
            </svg>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
              <h1 style={{ fontSize: '1.0625rem', fontWeight: 700, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                My boards
              </h1>
              <span style={{ fontSize: '0.625rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7C3AED', background: '#F5F3FF', padding: '2px 8px', borderRadius: 999 }}>
                Owner Portal
              </span>
            </div>
            <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
        </div>
        {/* Right: stats + action */}
        <div className="welcome-stats" style={{ display: 'flex', alignItems: 'center', gap: 24, flexShrink: 0 }}>
          <div className="welcome-num" style={{ textAlign: 'center' }}>
            <p style={{ fontSize: '1.5rem', fontWeight: 800, color: '#7C3AED', fontFamily: 'monospace', margin: '0 0 2px', letterSpacing: '-0.03em' }}>{boards.length}</p>
            <p style={{ fontSize: '0.625rem', fontWeight: 600, color: '#94A3B8', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total boards</p>
          </div>
          <div className="welcome-num" style={{ width: 1, height: 36, background: '#F1F5F9' }} />
          <div className="welcome-num" style={{ textAlign: 'center' }}>
            <p style={{ fontSize: '1.5rem', fontWeight: 800, color: '#10B981', fontFamily: 'monospace', margin: '0 0 2px', letterSpacing: '-0.03em' }}>{formatNaira(monthlyEarnings)}</p>
            <p style={{ fontSize: '0.625rem', fontWeight: 600, color: '#94A3B8', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>This month</p>
          </div>
          <div className="welcome-num" style={{ width: 1, height: 36, background: '#F1F5F9' }} />
          <div className="welcome-num" style={{ textAlign: 'center' }}>
            <p style={{ fontSize: '1.5rem', fontWeight: 800, fontFamily: 'monospace', margin: '0 0 2px', letterSpacing: '-0.03em', color: occupancyRate >= 60 ? '#10B981' : '#F59E0B' }}>{occupancyRate}%</p>
            <p style={{ fontSize: '0.625rem', fontWeight: 600, color: '#94A3B8', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Occupancy</p>
          </div>
          <div className="welcome-num" style={{ width: 1, height: 36, background: '#F1F5F9' }} />
          <button
            onClick={openAdd}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: '#7C3AED', color: '#fff', border: 'none',
              padding: '9px 16px', borderRadius: 10,
              fontSize: '0.8125rem', fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
            }}
          >
            <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>+</span> Add board
          </button>
        </div>
      </div>

      {/* ── Stat cards ── */}
      <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '1.75rem' }}>
        <StatBlock label="Total Boards" value={String(boards.length)} bar="#7C3AED" sub="In your inventory" />
        <StatBlock label="Booked" value={String(bookedCount)} bar="#10B981" sub={`${availableCount} available`} />
        <StatBlock label="Occupancy Rate" value={`${occupancyRate}%`} bar={occupancyRate >= 60 ? '#10B981' : '#F59E0B'} sub="Board utilisation" />
        <StatBlock label="Pending Actions" value={String(pendingBookings.length)} bar={pendingBookings.length > 0 ? '#F59E0B' : '#10B981'} sub="Awaiting your response" />
      </div>

      {/* ── Pending actions alert ── */}
      {pendingBookings.length > 0 && (
        <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px', padding: '12px 16px', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#92400E', margin: 0 }}>
            {pendingBookings.length} booking{pendingBookings.length !== 1 ? 's' : ''} awaiting your response
          </p>
          <button
            onClick={() => (mvpTabs('owner') ? window.location.assign('/dashboard/owner/negotiations') : setActiveTab('bookings'))}
            style={{ marginLeft: 'auto', fontSize: '0.75rem', fontWeight: 600, color: '#D97706', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {mvpTabs('owner') ? 'Open deals →' : 'View bookings →'}
          </button>
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="resp-tabs" style={{ display: 'flex', gap: 4, background: '#F1F5F9', padding: 4, borderRadius: 10, width: 'fit-content', marginBottom: '1.25rem' }}>
        {[
          { key: 'boards',     label: `My Boards (${boards.length})`,       badge: 0 },
          { key: 'bookings',   label: `Bookings (${bookings.length})`,       badge: pendingBookings.length },
          { key: 'calendar',   label: 'Calendar',                             badge: 0 },
          { key: 'messages',   label: `Messages (${messages.length})`,        badge: 0 },
          { key: 'earnings',   label: 'Earnings',                             badge: 0 },
          { key: 'analytics',  label: 'Analytics',                            badge: 0 },
          { key: 'rate-card',  label: 'Rate Card',                            badge: 0 },
          { key: 'invoices',   label: `Invoices (${ownerInvoices.length})`,    badge: 0 },
        ].filter(t => !mvpTabs('owner') || mvpTabs('owner')!.includes(t.key)).map(tab => (
          <button
            key={tab.key}
            onClick={() => { setActiveTab(tab.key as typeof activeTab); if (tab.key === 'invoices' && !invoicesLoaded) fetchOwnerInvoices(); }}
            style={{
              padding: '6px 14px', borderRadius: 7, border: 'none',
              background: activeTab === tab.key ? '#fff' : 'transparent',
              color: activeTab === tab.key ? '#0F172A' : '#64748B',
              fontSize: '0.8125rem', fontWeight: activeTab === tab.key ? 600 : 400,
              cursor: 'pointer', fontFamily: 'inherit',
              boxShadow: activeTab === tab.key ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            {tab.label}
            {tab.badge ? (
              <span style={{ background: '#FFFBEB', color: '#D97706', borderRadius: '999px', padding: '0 5px', fontSize: '0.625rem', fontWeight: 700 }}>
                {tab.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* ── Boards tab ── */}
      {activeTab === 'boards' && <OwnerApprovalNotice />}
      {activeTab === 'boards' && (
        <div className="table-scroll" style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: '12px', overflow: 'hidden' }}>
          {boards.length === 0 ? (
            <div style={{ padding: '5rem 2rem', textAlign: 'center' }}>
              <div style={{ width: 52, height: 52, background: '#F5F3FF', borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="12" rx="2"/><line x1="8" y1="15" x2="8" y2="21"/><line x1="16" y1="15" x2="16" y2="21"/><line x1="5" y1="21" x2="19" y2="21"/>
                </svg>
              </div>
              <p style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>No boards listed yet</p>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: '0 0 20px' }}>
                Add your billboard inventory so agencies can discover and book your spaces
              </p>
              <button
                onClick={openAdd}
                style={{ background: '#7C3AED', color: '#fff', border: 'none', padding: '10px 22px', borderRadius: '8px', fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                + List your first board
              </button>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  {['Board', 'Location', 'Format', 'Dimensions', 'Asking rate', 'Status', ''].map(h => (
                    <th key={h} style={{ padding: '10px 16px', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'left', borderBottom: '1px solid #F1F5F9', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {boards.map((board, i) => (
                  <tr
                    key={board.id}
                    className="row-hover fade"
                    style={{ borderBottom: i < boards.length - 1 ? '1px solid #F8FAFC' : 'none', transition: 'background 0.1s', animationDelay: `${i * 0.04}s`, background: '#fff' }}
                  >
                    <td style={{ padding: '13px 16px' }}>
                      <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>{board.name}</p>
                      {board.address && (
                        <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{board.address}</p>
                      )}
                    </td>
                    <td style={{ padding: '13px 16px', fontSize: '0.8125rem', color: '#475569', whiteSpace: 'nowrap' }}>
                      {[board.area, board.city, board.state].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td style={{ padding: '13px 16px' }}>
                      <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '2px 7px', borderRadius: '4px' }}>
                        {FORMAT_LABELS[board.format] || board.format || '—'}
                      </span>
                    </td>
                    <td style={{ padding: '13px 16px', fontSize: '0.75rem', color: '#64748B', whiteSpace: 'nowrap' }}>
                      {board.width && board.height ? `${board.width}m × ${board.height}m` : '—'}
                    </td>
                    <td style={{ padding: '13px 16px', fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {board.asking_rate
                        ? <>{formatNaira(board.asking_rate)}<span style={{ fontSize: '0.6875rem', fontWeight: 400, color: '#94A3B8' }}>/mo</span></>
                        : <span style={{ fontSize: '0.75rem', fontWeight: 500, color: '#94A3B8', fontFamily: 'inherit' }}>Request quote</span>}
                    </td>
                    <td style={{ padding: '13px 16px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <BoardStatusPill status={board.status} />
                        <VerificationBadge status={board.verification_status} small />
                      </div>
                    </td>
                    <td style={{ padding: '13px 16px' }}>
                      <div className="row-actions" style={{ display: 'flex', gap: 4 }}>
                        <button
                          onClick={() => {
                            const url = `${window.location.origin}/boards/${board.id}`;
                            navigator.clipboard.writeText(url).then(() => {
                              setCopiedBoardId(board.id);
                              setTimeout(() => setCopiedBoardId(null), 2000);
                            });
                          }}
                          title="Copy shareable link"
                          style={{ background: copiedBoardId === board.id ? '#ECFDF5' : '#F1F5F9', border: 'none', cursor: 'pointer', padding: '5px 8px', borderRadius: '6px', fontSize: '0.6875rem', fontWeight: 600, color: copiedBoardId === board.id ? '#065F46' : '#475569', fontFamily: 'inherit', transition: 'all 0.2s' }}
                        >
                          {copiedBoardId === board.id ? '✓ Copied' : 'Share'}
                        </button>
                        <button
                          onClick={() => openEdit(board)}
                          title="Edit board"
                          style={{ background: '#F1F5F9', border: 'none', cursor: 'pointer', padding: '5px 8px', borderRadius: '6px', fontSize: '0.6875rem', fontWeight: 600, color: '#475569', fontFamily: 'inherit' }}
                        >
                          Edit
                        </button>
                        {(board.status === 'available' || board.status === 'unavailable') && (
                          <button
                            onClick={() => toggleBoardStatus(board)}
                            title={board.status === 'available' ? 'Mark as unavailable' : 'Mark as available'}
                            style={{
                              background: board.status === 'available' ? '#FFFBEB' : '#ECFDF5',
                              color: board.status === 'available' ? '#92400E' : '#065F46',
                              border: 'none', cursor: 'pointer', padding: '5px 8px',
                              borderRadius: '6px', fontSize: '0.6875rem', fontWeight: 600, fontFamily: 'inherit',
                            }}
                          >
                            {board.status === 'available' ? 'Unavailable' : 'Available'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── Bookings tab ── */}
      {activeTab === 'bookings' && (
        <div className="table-scroll" style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: '12px', overflow: 'hidden' }}>
          {bookings.length === 0 ? (
            <div style={{ padding: '5rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: 52, height: 52, background: '#EFF6FF', borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1B4F8A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              </div>
              <p style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>No bookings yet</p>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: '0 0 20px' }}>Agencies will book your boards once you list them on the marketplace</p>
              <a href="/dashboard/owner/boards" style={{ background: '#1B4F8A', color: '#fff', border: 'none', padding: '10px 22px', borderRadius: '8px', fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none', display: 'inline-block' }}>Manage Boards</a>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  {['Board', 'Campaign / Client', 'Rate', 'Flight dates', 'Artwork', 'Print', 'Status'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'left', borderBottom: '1px solid #F1F5F9', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking, i) => {
                  const rate = booking.agreed_rate || booking.offered_rate;
                  const daysLeft = booking.end_date ? getDaysLeft(booking.end_date) : null;
                  return (
                    <tr key={booking.id} className="row-hover fade" style={{ borderBottom: i < bookings.length - 1 ? '1px solid #F8FAFC' : 'none', transition: 'background 0.1s', animationDelay: `${i * 0.04}s`, background: '#fff' }}>
                      <td style={{ padding: '13px 16px' }}>
                        <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>{booking.boards?.name || '—'}</p>
                        <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>{booking.boards?.city || '—'}</p>
                      </td>
                      <td style={{ padding: '13px 16px' }}>
                        <p style={{ fontSize: '0.8125rem', fontWeight: 500, color: '#0F172A', margin: '0 0 2px' }}>{booking.campaigns?.name || '—'}</p>
                        <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>{booking.campaigns?.client_name || '—'}</p>
                      </td>
                      <td style={{ padding: '13px 16px' }}>
                        <p style={{ fontSize: '0.875rem', fontWeight: 700, color: booking.agreed_rate ? '#10B981' : '#0F172A', margin: '0 0 2px', fontFamily: 'monospace' }}>
                          {formatNaira(rate)}<span style={{ fontSize: '0.6875rem', fontWeight: 400, color: '#94A3B8' }}>/mo</span>
                        </p>
                        {booking.agreed_rate && <p style={{ fontSize: '0.6875rem', color: '#10B981', margin: 0, fontWeight: 600 }}>Agreed</p>}
                      </td>
                      <td style={{ padding: '13px 16px' }}>
                        {booking.start_date && booking.end_date ? (
                          <>
                            <p style={{ fontSize: '0.75rem', color: '#475569', margin: '0 0 2px', whiteSpace: 'nowrap' }}>
                              {formatDateShort(booking.start_date)} → {formatDateShort(booking.end_date)}
                            </p>
                            {daysLeft !== null && (
                              <p style={{ fontSize: '0.6875rem', color: daysLeft < 7 && daysLeft > 0 ? '#EF4444' : '#94A3B8', margin: 0 }}>
                                {daysLeft > 0 ? `${daysLeft}d remaining` : daysLeft === 0 ? 'Ends today' : 'Expired'}
                              </p>
                            )}
                          </>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '10px 16px' }}>
                        {(() => {
                          const cr = creativesByBooking[booking.id];
                          if (!cr) {
                            return <span style={{ fontSize: '0.6875rem', color: '#CBD5E1' }}>—</span>;
                          }
                          const statusLabel: Record<string, { label: string; color: string; bg: string }> = {
                            uploaded:          { label: 'Ready',    color: '#92400E', bg: '#FFFBEB' },
                            approved:          { label: 'Approved', color: '#065F46', bg: '#ECFDF5' },
                            changes_requested: { label: 'Revising', color: '#7F1D1D', bg: '#FEF2F2' },
                            printing:          { label: 'Printing', color: '#1E3A8A', bg: '#EFF6FF' },
                            live:              { label: 'Live',     color: '#065F46', bg: '#ECFDF5' },
                          };
                          const s = statusLabel[cr.status] || statusLabel.uploaded;
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <a
                                href={cr.file_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={cr.file_name}
                                style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#1B4F8A', textDecoration: 'none', background: '#EFF6FF', padding: '3px 8px', borderRadius: 5, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}
                              >
                                ↓ Download
                              </a>
                              {cr.status === 'uploaded' && (
                                <button
                                  onClick={() => { setReviewingCreative({ bookingId: booking.id, fileUrl: cr.file_url, fileName: cr.file_name, creativeId: cr.id }); setReviewNote(''); }}
                                  style={{ fontSize: '0.625rem', fontWeight: 600, color: '#475569', background: '#F1F5F9', border: 'none', padding: '2px 6px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                                >
                                  Review
                                </button>
                              )}
                              {cr.status !== 'uploaded' && (
                                <span style={{ fontSize: '0.625rem', fontWeight: 700, color: s.color, background: s.bg, padding: '2px 6px', borderRadius: 4, display: 'inline-block' }}>{s.label}</span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '10px 16px' }}>
                        {(() => {
                          const pt = printTasksByBooking[booking.id];
                          if (!pt) return <span style={{ fontSize: '0.6875rem', color: '#CBD5E1' }}>—</span>;
                          const s = PRINT_STATUS_STYLE[pt.status];
                          return (
                            <button
                              onClick={() => setPrintPanelFor(booking)}
                              title={`Responsible: ${pt.responsible_party}`}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: s.bg, color: s.color, border: 'none', padding: '3px 8px', borderRadius: 5, fontSize: '0.6875rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                            >
                              {PRINT_STATUS_LABELS[pt.status]}
                            </button>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '13px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <BookingPill status={booking.status} />
                          {['pending', 'negotiating'].includes(booking.status) && (
                            <a
                              href={`/dashboard/owner/negotiations/${booking.id}`}
                              style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#1B4F8A', textDecoration: 'none', background: '#EFF6FF', padding: '3px 8px', borderRadius: 5, whiteSpace: 'nowrap' }}
                            >
                              Respond →
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E8EDF2' }}>
                  <td colSpan={2} style={{ padding: '12px 16px', fontSize: '0.8125rem', fontWeight: 700, color: '#0F172A' }}>
                    Total active earnings / month
                  </td>
                  <td colSpan={3} style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '1rem', fontWeight: 800, color: '#10B981' }}>
                    {formatNaira(monthlyEarnings)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      )}

      {/* ── Messages tab ── */}
      {activeTab === 'messages' && (
        <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: '12px', overflow: 'hidden' }}>
          {messages.length === 0 ? (
            <div style={{ padding: '5rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: 52, height: 52, background: '#F5F3FF', borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              </div>
              <p style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 6px' }}>No messages yet</p>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>Offer negotiations and messages from agencies will appear here</p>
            </div>
          ) : messages.map((msg, i) => {
            const tc: Record<string, { bg: string; border: string; label: string; labelColor: string }> = {
              offer:         { bg: '#EFF6FF', border: '#BFDBFE', label: '💰 Offer',         labelColor: '#1E3A8A' },
              counter_offer: { bg: '#F5F3FF', border: '#DDD6FE', label: '🔄 Counter offer', labelColor: '#3730A3' },
              accepted:      { bg: '#ECFDF5', border: '#A7F3D0', label: '✅ Accepted',       labelColor: '#065F46' },
              declined:      { bg: '#FEF2F2', border: '#FECACA', label: '❌ Declined',       labelColor: '#7F1D1D' },
              message:       { bg: '#fff',    border: '#F1F5F9', label: '',                 labelColor: '' },
            };
            const cfg = tc[msg.message_type] || tc.message;
            return (
              <div key={msg.id} className="msg-row fade" style={{ padding: '14px 20px', borderBottom: i < messages.length - 1 ? '1px solid #F8FAFC' : 'none', background: cfg.bg, borderLeft: `3px solid ${cfg.border}`, transition: 'background 0.1s', animationDelay: `${i * 0.04}s` }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      {cfg.label && <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: cfg.labelColor }}>{cfg.label}</span>}
                      {msg.offered_rate && <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace' }}>{formatNaira(msg.offered_rate)}/mo</span>}
                    </div>
                    <p style={{ fontSize: '0.875rem', color: '#0F172A', margin: '0 0 4px', lineHeight: 1.5 }}>{msg.content}</p>
                    <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>
                      {msg.bookings?.boards?.name || '—'} · {new Date(msg.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}
                    </p>
                  </div>
                  <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 500, flexShrink: 0 }}>Agency</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Calendar tab ── */}
      {activeTab === 'calendar' && (() => {
        const today = new Date();
        const year  = today.getFullYear();
        const month = today.getMonth(); // 0-indexed
        const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const monthName = today.toLocaleDateString('en-NG', { month: 'long', year: 'numeric' });

        // Build a map: day → list of bookings active on that day
        const dayBookings: Record<number, Booking[]> = {};
        for (let d = 1; d <= daysInMonth; d++) {
          const date = new Date(year, month, d);
          dayBookings[d] = bookings.filter(b => {
            if (!b.start_date || !b.end_date) return false;
            const start = new Date(b.start_date);
            const end   = new Date(b.end_date);
            return date >= start && date <= end && !['declined'].includes(b.status);
          });
        }

        const STATUS_COLOR: Record<string, string> = {
          live: '#10B981', agreed: '#8B5CF6', signed: '#8B5CF6',
          pending: '#F59E0B', negotiating: '#3B82F6', completed: '#94A3B8',
        };

        return (
          <div>
            {/* Summary */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: '1.25rem' }}>
              {[
                { label: 'Boards booked this month', value: String(new Set(bookings.filter(b => dayBookings[today.getDate()]?.find(db => db.id === b.id)).map(b => b.board_id)).size), color: '#10B981', bg: '#ECFDF5' },
                { label: 'Active bookings today',    value: String(dayBookings[today.getDate()]?.length || 0),                                                                          color: '#1B4F8A', bg: '#EFF6FF' },
                { label: 'Pending responses',        value: String(pendingBookings.length),                                                                                             color: '#D97706', bg: '#FFFBEB' },
              ].map(s => (
                <div key={s.label} style={{ background: s.bg, borderRadius: 12, padding: '16px 18px' }}>
                  <p style={{ fontSize: '1.5rem', fontWeight: 800, color: s.color, fontFamily: 'monospace', margin: '0 0 4px' }}>{s.value}</p>
                  <p style={{ fontSize: '0.6875rem', fontWeight: 600, color: s.color, opacity: 0.8, margin: 0 }}>{s.label}</p>
                </div>
              ))}
            </div>

            {/* Calendar grid */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: 0 }}>{monthName}</h2>
                <div style={{ display: 'flex', gap: 12 }}>
                  {[
                    { color: '#10B981', label: 'Live' },
                    { color: '#8B5CF6', label: 'Agreed/Signed' },
                    { color: '#F59E0B', label: 'Pending' },
                    { color: '#3B82F6', label: 'Negotiating' },
                  ].map(l => (
                    <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ width: 8, height: 8, borderRadius: 2, background: l.color, flexShrink: 0 }} />
                      <span style={{ fontSize: '0.6875rem', color: '#64748B' }}>{l.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ padding: '16px 20px' }}>
                {/* Day headers */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 4 }}>
                  {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
                    <div key={d} style={{ textAlign: 'center', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', padding: '4px 0' }}>{d}</div>
                  ))}
                </div>

                {/* Calendar cells */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
                  {/* Empty cells for first week offset */}
                  {Array.from({ length: firstDay }, (_, i) => (
                    <div key={`empty-${i}`} />
                  ))}
                  {/* Day cells */}
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const day = i + 1;
                    const isToday = day === today.getDate();
                    const dayBks = dayBookings[day] || [];
                    const hasActive = dayBks.some(b => ['live','agreed','signed'].includes(b.status));
                    const hasPending = dayBks.some(b => ['pending','negotiating'].includes(b.status));
                    return (
                      <div key={day} style={{ minHeight: 72, padding: '6px', borderRadius: 8, background: isToday ? '#EFF6FF' : dayBks.length > 0 ? '#FAFBFF' : '#fff', border: `1px solid ${isToday ? '#BFDBFE' : '#F1F5F9'}`, position: 'relative' }}>
                        <p style={{ fontSize: '0.75rem', fontWeight: isToday ? 800 : 500, color: isToday ? '#1B4F8A' : '#374151', margin: '0 0 4px' }}>{day}</p>
                        {/* Booking dots */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          {dayBks.slice(0, 3).map((b, bi) => (
                            <div key={bi} style={{ height: 5, borderRadius: 2, background: STATUS_COLOR[b.status] || '#94A3B8', opacity: 0.85 }} />
                          ))}
                          {dayBks.length > 3 && <p style={{ fontSize: '0.5625rem', color: '#94A3B8', margin: 0 }}>+{dayBks.length - 3}</p>}
                        </div>
                        {hasPending && !hasActive && (
                          <div style={{ position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: '50%', background: '#F59E0B' }} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Upcoming bookings timeline */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden', marginTop: '1.25rem' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F5F9' }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>Upcoming & active bookings</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Bookings active in the next 30 days</p>
              </div>
              {(() => {
                const upcoming = bookings.filter(b => {
                  if (!b.start_date || !b.end_date) return false;
                  const end = new Date(b.end_date);
                  const future = new Date(); future.setDate(future.getDate() + 30);
                  return end >= today && new Date(b.start_date) <= future && !['declined'].includes(b.status);
                }).sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());

                if (upcoming.length === 0) return (
                  <div style={{ padding: '2.5rem', textAlign: 'center' }}>
                    <p style={{ fontSize: '0.875rem', color: '#94A3B8', margin: 0 }}>No upcoming bookings in the next 30 days</p>
                  </div>
                );

                return upcoming.map((b, i) => {
                  const start = new Date(b.start_date);
                  const end = new Date(b.end_date);
                  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000*60*60*24));
                  const elapsed = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000*60*60*24)));
                  const progress = Math.min(100, Math.round((elapsed / totalDays) * 100));
                  return (
                    <div key={b.id} style={{ padding: '14px 20px', borderBottom: i < upcoming.length - 1 ? '1px solid #F8FAFC' : 'none' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <div>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A' }}>{b.boards?.name || '—'}</span>
                          <span style={{ fontSize: '0.75rem', color: '#94A3B8', marginLeft: 8 }}>{b.boards?.city || ''}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.75rem', color: '#94A3B8', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                            {formatDateShort(b.start_date)} → {formatDateShort(b.end_date)}
                          </span>
                          <BookingPill status={b.status} />
                          {['pending','negotiating'].includes(b.status) && (
                            <a href={`/dashboard/owner/negotiations/${b.id}`} style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#1B4F8A', textDecoration: 'none', background: '#EFF6FF', padding: '3px 8px', borderRadius: 5 }}>
                              Respond →
                            </a>
                          )}
                        </div>
                      </div>
                      {['live','agreed','signed'].includes(b.status) && (
                        <div>
                          <div style={{ height: 5, background: '#F1F5F9', borderRadius: 999, overflow: 'hidden' }}>
                            <div style={{ height: '100%', borderRadius: 999, background: STATUS_COLOR[b.status] || '#10B981', width: `${progress}%`, transition: 'width 0.6s' }} />
                          </div>
                          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '3px 0 0' }}>{progress}% of booking period elapsed</p>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        );
      })()}

      {/* ── Earnings tab ── */}
      {activeTab === 'earnings' && (() => {
        const agreedBookings = bookings.filter(b => b.agreed_rate && ['agreed', 'signed', 'live', 'completed'].includes(b.status));
        const totalValue = agreedBookings.reduce((s, b) => s + (b.agreed_rate || 0) * (b.duration_months || 1), 0);
        const avgRate = agreedBookings.length > 0 ? Math.round(agreedBookings.reduce((s, b) => s + (b.agreed_rate || 0), 0) / agreedBookings.length) : 0;

        // Per-board revenue map
        const boardRevMap: Record<string, { name: string; city: string; format: string; total: number; count: number; current: number }> = {};
        agreedBookings.forEach(b => {
          if (!boardRevMap[b.board_id]) {
            boardRevMap[b.board_id] = { name: b.boards?.name || '—', city: b.boards?.city || '', format: b.boards?.format || '', total: 0, count: 0, current: 0 };
          }
          boardRevMap[b.board_id].total += (b.agreed_rate || 0) * (b.duration_months || 1);
          boardRevMap[b.board_id].count += 1;
          if (['agreed', 'signed', 'live'].includes(b.status)) {
            boardRevMap[b.board_id].current += b.agreed_rate || 0;
          }
        });
        const boardRevList = Object.values(boardRevMap).sort((a, b) => b.total - a.total);
        const maxTotal = boardRevList[0]?.total || 1;

        return (
          <div>
            {/* Summary cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: '1.5rem' }}>
              {[
                { label: 'Monthly Revenue', value: formatNaira(monthlyEarnings), color: '#10B981', sub: `${activeBookings.length} active booking${activeBookings.length !== 1 ? 's' : ''}` },
                { label: 'Total Portfolio Value', value: formatNaira(totalValue), color: '#7C3AED', sub: 'Across all agreed bookings' },
                { label: 'Avg Rate / Board', value: formatNaira(avgRate), color: '#1B4F8A', sub: 'Per month (agreed only)' },
              ].map(card => (
                <div key={card.label} style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '18px 20px' }}>
                  <p style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 8px' }}>{card.label}</p>
                  <p style={{ fontSize: '1.875rem', fontWeight: 700, color: card.color, letterSpacing: '-0.03em', margin: '0 0 4px', fontFamily: 'monospace' }}>{card.value}</p>
                  <p style={{ fontSize: '0.6875rem', color: '#CBD5E1', margin: 0 }}>{card.sub}</p>
                </div>
              ))}
            </div>

            {/* Board performance */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden', marginBottom: '1.25rem' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F5F9' }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>Board performance</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Revenue contribution per board</p>
              </div>
              {boardRevList.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ width: 44, height: 44, background: '#ECFDF5', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                  </div>
                  <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 4px' }}>No agreed bookings yet</p>
                  <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Revenue per board will show once agencies agree on rates</p>
                </div>
              ) : boardRevList.map((board, i) => (
                <div key={i} style={{ padding: '14px 20px', borderBottom: i < boardRevList.length - 1 ? '1px solid #F8FAFC' : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div>
                      <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A' }}>{board.name}</span>
                      <span style={{ fontSize: '0.75rem', color: '#94A3B8', marginLeft: 8 }}>{board.city}</span>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace' }}>{formatNaira(board.total)}</span>
                      {board.current > 0 && (
                        <span style={{ fontSize: '0.6875rem', color: '#10B981', fontWeight: 600, marginLeft: 8 }}>+{formatNaira(board.current)}/mo</span>
                      )}
                    </div>
                  </div>
                  <div style={{ height: 6, background: '#F1F5F9', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ height: '100%', borderRadius: 999, background: '#7C3AED', width: `${Math.round((board.total / maxTotal) * 100)}%`, transition: 'width 0.6s ease' }} />
                  </div>
                  <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '4px 0 0' }}>{board.count} booking{board.count !== 1 ? 's' : ''}</p>
                </div>
              ))}
            </div>

            {/* Booking history */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F5F9' }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>Booking history</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>All agreed deals</p>
              </div>
              {agreedBookings.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ width: 44, height: 44, background: '#EFF6FF', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1B4F8A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><line x1="12" y1="12" x2="12" y2="16"/><line x1="10" y1="14" x2="14" y2="14"/></svg>
                  </div>
                  <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 4px' }}>No booking history yet</p>
                  <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Agreed deals will show up here with invoice tracking</p>
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC' }}>
                      {['Board', 'Campaign', 'Monthly rate', 'Duration', 'Total value', 'Status', 'Invoice'].map(h => (
                        <th key={h} style={{ padding: '10px 16px', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'left', borderBottom: '1px solid #F1F5F9', whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {agreedBookings.map((b, i) => (
                      <tr key={b.id} className="row-hover fade" style={{ borderBottom: i < agreedBookings.length - 1 ? '1px solid #F8FAFC' : 'none', background: '#fff', animationDelay: `${i * 0.04}s` }}>
                        <td style={{ padding: '12px 16px' }}>
                          <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>{b.boards?.name || '—'}</p>
                          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>{b.boards?.city || ''}</p>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '0.8125rem', color: '#475569' }}>
                          {b.campaigns?.name || '—'}
                        </td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '0.875rem', fontWeight: 700, color: '#10B981', whiteSpace: 'nowrap' }}>
                          {formatNaira(b.agreed_rate)}<span style={{ fontSize: '0.6875rem', fontWeight: 400, color: '#94A3B8' }}>/mo</span>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '0.8125rem', color: '#475569', whiteSpace: 'nowrap' }}>
                          {b.duration_months ? `${b.duration_months} mo` : b.start_date && b.end_date ? `${formatDate(b.start_date)} → ${formatDate(b.end_date)}` : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                          {formatNaira((b.agreed_rate || 0) * (b.duration_months || 1))}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <BookingPill status={b.status} />
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          <DownloadInvoice bookingId={b.id} type="owner" variant="inline" label="PDF" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E8EDF2' }}>
                      <td colSpan={4} style={{ padding: '12px 16px', fontSize: '0.8125rem', fontWeight: 700, color: '#0F172A' }}>Total portfolio value</td>
                      <td colSpan={3} style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '1rem', fontWeight: 800, color: '#7C3AED' }}>{formatNaira(totalValue)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          </div>
        );
      })()}

      {/* ── Analytics tab ── */}
      {activeTab === 'analytics' && (() => {
        // ── Monthly revenue (last 6 months) ──────────────────────────────
        const now = new Date();
        const months = Array.from({ length: 6 }, (_, i) => {
          const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
          return { year: d.getFullYear(), month: d.getMonth(), label: d.toLocaleDateString('en-NG', { month: 'short', year: '2-digit' }) };
        });
        const monthRevenue = months.map(m => {
          const total = bookings
            .filter(b => {
              if (!['agreed','signed','live','completed'].includes(b.status)) return false;
              const created = new Date(b.created_at);
              return created.getFullYear() === m.year && created.getMonth() === m.month;
            })
            .reduce((s, b) => s + (b.agreed_rate || b.offered_rate || 0) * (b.duration_months || 1), 0);
          return { ...m, total };
        });
        const maxMonthRev = Math.max(...monthRevenue.map(m => m.total), 1);

        // ── Board utilization ─────────────────────────────────────────────
        const boardUtil = boards.map(board => {
          const bks = bookings.filter(bk => bk.board_id === board.id && !['declined'].includes(bk.status));
          const activeBks = bks.filter(bk => ['agreed','signed','live'].includes(bk.status));
          const pendingBks = bks.filter(bk => ['pending','negotiating'].includes(bk.status));
          const totalEarned = bks.filter(bk => ['agreed','signed','live','completed'].includes(bk.status))
            .reduce((s, bk) => s + (bk.agreed_rate || 0) * (bk.duration_months || 1), 0);
          const pendingValue = pendingBks.reduce((s, bk) => s + (bk.offered_rate || 0), 0);
          // Occupancy: estimate based on booked months vs 12 months assumed potential
          const bookedMonths = bks
            .filter(bk => ['agreed','signed','live','completed'].includes(bk.status))
            .reduce((s, bk) => s + (bk.duration_months || 1), 0);
          const occupancy = Math.min(100, Math.round((bookedMonths / 12) * 100));
          return { board, bks: bks.length, activeBks: activeBks.length, pendingBks: pendingBks.length, totalEarned, pendingValue, occupancy };
        }).sort((a, b) => b.totalEarned - a.totalEarned);

        // ── Pipeline funnel ───────────────────────────────────────────────
        const pipeline = [
          { label: 'Pending',     status: ['pending'],           color: '#F59E0B', bg: '#FFFBEB' },
          { label: 'Negotiating', status: ['negotiating'],        color: '#3B82F6', bg: '#EFF6FF' },
          { label: 'Agreed',      status: ['agreed','signed'],    color: '#7C3AED', bg: '#F5F3FF' },
          { label: 'Live',        status: ['live'],               color: '#10B981', bg: '#ECFDF5' },
          { label: 'Completed',   status: ['completed'],          color: '#1B4F8A', bg: '#EFF6FF' },
        ].map(stage => ({
          ...stage,
          count: bookings.filter(b => stage.status.includes(b.status)).length,
          value: bookings.filter(b => stage.status.includes(b.status)).reduce((s, b) => s + (b.agreed_rate || b.offered_rate || 0), 0),
        }));

        const totalPipeline = pipeline.reduce((s, p) => s + p.value, 0);

        return (
          <div>
            {/* ── Monthly revenue chart ── */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '20px', marginBottom: '1.25rem' }}>
              <div style={{ marginBottom: 16 }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>Revenue trend</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Monthly revenue from agreed bookings · last 6 months</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 120 }}>
                {monthRevenue.map((m, i) => {
                  const pct = maxMonthRev > 0 ? Math.max(4, Math.round((m.total / maxMonthRev) * 100)) : 4;
                  const isCurrentMonth = m.year === now.getFullYear() && m.month === now.getMonth();
                  return (
                    <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <p style={{ fontSize: '0.5625rem', fontWeight: 700, color: m.total > 0 ? '#7C3AED' : '#E2E8F0', margin: 0, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                        {m.total > 0 ? (m.total >= 1_000_000 ? '₦'+(m.total/1_000_000).toFixed(1)+'M' : '₦'+(m.total/1000).toFixed(0)+'K') : '—'}
                      </p>
                      <div style={{ width: '100%', position: 'relative', height: 80, display: 'flex', alignItems: 'flex-end' }}>
                        <div style={{
                          width: '100%', height: `${pct}%`, borderRadius: '4px 4px 0 0',
                          background: m.total > 0 ? (isCurrentMonth ? '#7C3AED' : 'rgba(124,58,237,0.35)') : '#F1F5F9',
                          transition: 'height 0.6s ease',
                        }} />
                      </div>
                      <p style={{ fontSize: '0.625rem', color: isCurrentMonth ? '#7C3AED' : '#94A3B8', fontWeight: isCurrentMonth ? 700 : 400, margin: 0 }}>{m.label}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── Pipeline funnel ── */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '20px', marginBottom: '1.25rem' }}>
              <div style={{ marginBottom: 14 }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>Booking pipeline</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>All bookings by stage · {formatNaira(totalPipeline)} total pipeline value</p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                {pipeline.map(stage => (
                  <div key={stage.label} style={{ background: stage.bg, borderRadius: 10, padding: '14px 12px', textAlign: 'center' }}>
                    <p style={{ fontSize: '1.75rem', fontWeight: 800, color: stage.color, margin: '0 0 2px', fontFamily: 'monospace', letterSpacing: '-0.02em' }}>{stage.count}</p>
                    <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: stage.color, margin: '0 0 4px' }}>{stage.label}</p>
                    {stage.value > 0 && (
                      <p style={{ fontSize: '0.5625rem', color: stage.color, opacity: 0.7, margin: 0, fontFamily: 'monospace' }}>{formatNaira(stage.value)}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* ── Board utilization ── */}
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #F1F5F9' }}>
                <h2 style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>Board performance</h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Utilisation rate, pipeline and earned revenue per board</p>
              </div>
              {boardUtil.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ width: 44, height: 44, background: '#FFF7ED', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                  </div>
                  <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 4px' }}>No boards listed yet</p>
                  <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Add boards to track their utilisation and revenue</p>
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC' }}>
                      {['Board', 'Utilisation', 'Active bookings', 'Pipeline', 'Total earned'].map(h => (
                        <th key={h} style={{ padding: '10px 16px', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'left', borderBottom: '1px solid #F1F5F9', whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {boardUtil.map((row, i) => (
                      <tr key={row.board.id} style={{ borderBottom: i < boardUtil.length - 1 ? '1px solid #F8FAFC' : 'none', background: '#fff' }}>
                        <td style={{ padding: '12px 16px' }}>
                          <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#0F172A', margin: '0 0 2px' }}>{row.board.name}</p>
                          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>{row.board.city} · {row.board.format}</p>
                        </td>
                        <td style={{ padding: '12px 16px', minWidth: 130 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ flex: 1, height: 6, background: '#F1F5F9', borderRadius: 3, overflow: 'hidden' }}>
                              <div style={{ height: '100%', borderRadius: 3, background: row.occupancy >= 70 ? '#10B981' : row.occupancy >= 40 ? '#F59E0B' : '#E2E8F0', width: `${row.occupancy}%`, transition: 'width 0.6s ease' }} />
                            </div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace', flexShrink: 0 }}>{row.occupancy}%</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '0.875rem', color: '#0F172A', fontWeight: row.activeBks > 0 ? 700 : 400 }}>
                          {row.activeBks > 0
                            ? <span style={{ color: '#10B981' }}>{row.activeBks} live</span>
                            : <span style={{ color: '#CBD5E1' }}>—</span>
                          }
                          {row.pendingBks > 0 && <span style={{ fontSize: '0.75rem', color: '#F59E0B', fontWeight: 600, marginLeft: 6 }}>+{row.pendingBks} pending</span>}
                        </td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '0.875rem', color: row.pendingValue > 0 ? '#F59E0B' : '#CBD5E1', fontWeight: row.pendingValue > 0 ? 700 : 400 }}>
                          {row.pendingValue > 0 ? formatNaira(row.pendingValue) : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '0.875rem', fontWeight: 700, color: row.totalEarned > 0 ? '#7C3AED' : '#CBD5E1' }}>
                          {row.totalEarned > 0 ? formatNaira(row.totalEarned) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {boardUtil.some(r => r.totalEarned > 0) && (
                    <tfoot>
                      <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E8EDF2' }}>
                        <td colSpan={4} style={{ padding: '12px 16px', fontSize: '0.8125rem', fontWeight: 700, color: '#0F172A' }}>Total earned (all boards)</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontSize: '1rem', fontWeight: 800, color: '#7C3AED' }}>
                          {formatNaira(boardUtil.reduce((s, r) => s + r.totalEarned, 0))}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}
            </div>
          </div>
        );
      })()}

      {/* ── Add / Edit board slide-in panel ── */}
      {showPanel && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)' }} onClick={() => setShowPanel(false)} />
          <div style={{ position: 'relative', width: 520, background: '#fff', height: '100%', boxShadow: '-8px 0 32px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', fontFamily: 'inherit', overflowY: 'auto' }}>

            {/* Panel header */}
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, background: '#fff', zIndex: 1 }}>
              <div>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>
                  {editingBoard ? 'Edit board' : 'List a new board'}
                </h2>
                <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>
                  {editingBoard ? 'Update your board details' : 'Add a board to make it bookable by agencies'}
                </p>
              </div>
              <button onClick={() => setShowPanel(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', fontSize: '1.125rem', display: 'flex', padding: 4 }}>✕</button>
            </div>

            {/* Form */}
            <div style={{ padding: '20px 24px', flex: 1 }}>
              {/* Basic info */}
              <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 12px' }}>Basic info</p>

              <div style={{ marginBottom: 14 }}>
                <FieldLabel>Board name *</FieldLabel>
                <FieldInput value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} placeholder="e.g. Lagos-Ikeja Bridge Unipole A" required />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <FieldLabel>Format *</FieldLabel>
                  <select
                    value={form.format}
                    onChange={e => setForm(f => ({ ...f, format: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: '7px', fontSize: '0.875rem', outline: 'none', background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' as const }}
                  >
                    {FORMAT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <FieldLabel>Number of faces</FieldLabel>
                  <select
                    value={form.face_count}
                    onChange={e => setForm(f => ({ ...f, face_count: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: '7px', fontSize: '0.875rem', outline: 'none', background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' as const }}
                  >
                    {[1,2,3,4].map(n => <option key={n} value={n}>{n} face{n > 1 ? 's' : ''}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <FieldLabel>Street address</FieldLabel>
                <FieldInput value={form.address} onChange={v => setForm(f => ({ ...f, address: v }))} placeholder="e.g. Along Airport Road, Ikeja" />
              </div>

              <div style={{ marginBottom: 14 }}>
                <FieldLabel>Area</FieldLabel>
                <FieldInput value={form.area} onChange={v => setForm(f => ({ ...f, area: v }))} placeholder="e.g. Ikeja GRA, Lekki Phase 1, Wuse 2" />
              </div>

              <div style={{ marginBottom: 14 }}>
                <FieldLabel>WhatsApp / contact phone</FieldLabel>
                <FieldInput value={form.contact_phone} onChange={v => setForm(f => ({ ...f, contact_phone: v }))} placeholder="e.g. 08012345678" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <FieldLabel>City *</FieldLabel>
                  <FieldInput value={form.city} onChange={v => setForm(f => ({ ...f, city: v }))} placeholder="e.g. Lagos" required />
                </div>
                <div>
                  <FieldLabel>State</FieldLabel>
                  <select
                    value={form.state}
                    onChange={e => setForm(f => ({ ...f, state: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: '7px', fontSize: '0.875rem', outline: 'none', background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' as const }}
                  >
                    <option value="">Select state...</option>
                    {NIGERIA_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              {/* Dimensions + rate */}
              <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '20px 0 12px' }}>Dimensions & pricing</p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <FieldLabel>Width (m)</FieldLabel>
                  <FieldInput type="number" value={form.width} onChange={v => setForm(f => ({ ...f, width: v }))} placeholder="e.g. 12" />
                </div>
                <div>
                  <FieldLabel>Height (m)</FieldLabel>
                  <FieldInput type="number" value={form.height} onChange={v => setForm(f => ({ ...f, height: v }))} placeholder="e.g. 4" />
                </div>
                <div>
                  <FieldLabel>Asking rate (₦/month)</FieldLabel>
                  <FieldInput type="number" value={form.asking_rate} onChange={v => setForm(f => ({ ...f, asking_rate: v }))} placeholder="Blank = Request quote" />
                </div>
              </div>

              {form.asking_rate && (
                <div style={{ background: '#F5F3FF', borderRadius: 7, padding: '8px 12px', marginBottom: 14 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#3730A3' }}>
                    Asking rate: {formatNaira(parseFloat(form.asking_rate))}/month
                    {form.width && form.height ? ` · ${form.width}m × ${form.height}m` : ''}
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                <input
                  type="checkbox" id="illuminated"
                  checked={form.illuminated}
                  onChange={e => setForm(f => ({ ...f, illuminated: e.target.checked }))}
                  style={{ width: 14, height: 14, cursor: 'pointer', accentColor: '#7C3AED' }}
                />
                <label htmlFor="illuminated" style={{ fontSize: '0.875rem', color: '#374151', cursor: 'pointer' }}>
                  Illuminated (backlit / LED)
                </label>
              </div>

              {/* Location pin picker */}
              <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 8px' }}>
                Map pin <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(tap the map to pin your board&apos;s exact location)</span>
              </p>
              <div style={{ marginBottom: 20 }}>
                <LocationPinPickerLoader
                  lat={form.latitude ? parseFloat(form.latitude) : null}
                  lng={form.longitude ? parseFloat(form.longitude) : null}
                  city={form.city}
                  onChange={(la, lo) => setForm(f => ({ ...f, latitude: la.toFixed(6), longitude: lo.toFixed(6) }))}
                  onClear={() => setForm(f => ({ ...f, latitude: '', longitude: '' }))}
                />
              </div>

              {/* ── Board photos ── */}
              <div style={{ marginBottom: 20 }}>
                <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 8px' }}>
                  Board photos <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: '#CBD5E1' }}>· agencies and buyers see these on the map</span>
                </p>

                {/* Existing photos */}
                {panelPhotos.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    {panelPhotos.map((url, i) => (
                      <div key={url} style={{ position: 'relative', width: 72, height: 56, borderRadius: 8, overflow: 'hidden', border: '1px solid #E2E8F0', flexShrink: 0 }}>
                        <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        {i === 0 && (
                          <div style={{ position: 'absolute', top: 2, left: 2, background: '#1B4F8A', color: '#fff', fontSize: '0.5rem', fontWeight: 700, padding: '1px 5px', borderRadius: 3 }}>COVER</div>
                        )}
                        <button
                          type="button"
                          onClick={() => setPanelPhotos(prev => prev.filter((_, idx) => idx !== i))}
                          style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, borderRadius: '50%', background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}
                        >✕</button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Upload button */}
                {panelPhotos.length < 6 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', background: '#F8FAFC', border: '1.5px dashed #CBD5E1', borderRadius: 8, cursor: photoUploading ? 'not-allowed' : 'pointer', transition: 'border-color 0.15s' }}
                    onMouseEnter={e => { if (!photoUploading) (e.currentTarget as HTMLElement).style.borderColor = '#7C3AED'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = '#CBD5E1'; }}>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: 'none' }}
                      disabled={photoUploading}
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        if (!files.length) return;
                        setPhotoUploading(true);
                        const uploaded: string[] = [];
                        for (const file of files.slice(0, 6 - panelPhotos.length)) {
                          const path = `boards/${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
                          const { data, error } = await supabase.storage.from('board-photos').upload(path, file, { cacheControl: '3600', upsert: false });
                          if (!error && data) {
                            const { data: { publicUrl } } = supabase.storage.from('board-photos').getPublicUrl(data.path);
                            uploaded.push(publicUrl);
                          }
                        }
                        setPanelPhotos(prev => [...prev, ...uploaded]);
                        setPhotoUploading(false);
                        e.target.value = '';
                      }}
                    />
                    {photoUploading
                      ? <><div style={{ width: 13, height: 13, border: '2px solid #E2E8F0', borderTopColor: '#7C3AED', borderRadius: '50%', animation: 'spin 0.7s linear infinite', flexShrink: 0 }} /><span style={{ fontSize: '0.8125rem', color: '#64748B' }}>Uploading…</span></>
                      : <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" strokeWidth="2.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><span style={{ fontSize: '0.8125rem', color: '#64748B' }}>Add photos <span style={{ color: '#94A3B8' }}>({6 - panelPhotos.length} remaining)</span></span></>
                    }
                  </label>
                )}
              </div>

              <button
                onClick={saveBoard}
                disabled={saving || !form.name || !form.city}
                style={{
                  width: '100%', padding: '12px',
                  background: saving || !form.name || !form.city ? '#94A3B8' : '#7C3AED',
                  color: '#fff', border: 'none', borderRadius: '8px',
                  fontSize: '0.875rem', fontWeight: 600,
                  cursor: saving || !form.name || !form.city ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {saving ? 'Saving...' : editingBoard ? 'Save changes' : 'Add board to inventory'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print status panel */}
      {printPanelFor && (
        <PrintStatusPanel
          bookingId={printPanelFor.id}
          campaignId={printPanelFor.campaigns?.id || printPanelFor.campaign_id || ''}
          boardId={printPanelFor.board_id}
          boardName={printPanelFor.boards?.name || 'Board'}
          campaignAgencyId={printPanelFor.campaigns?.agency_id ?? null}
          campaignClientId={printPanelFor.campaigns?.client_id ?? null}
          onClose={() => setPrintPanelFor(null)}
          onChange={task => {
            if (task) setPrintTasksByBooking(prev => ({ ...prev, [printPanelFor.id]: task }));
          }}
        />
      )}

      {/* Artwork review modal */}
      {reviewingCreative && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(2px)' }} onClick={() => setReviewingCreative(null)} />
          <div style={{ position: 'relative', width: '100%', maxWidth: 440, background: '#fff', borderRadius: 16, boxShadow: '0 24px 48px rgba(0,0,0,0.15)', padding: 28, fontFamily: 'inherit' }}>
            <div style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Review artwork</h2>
              <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>{reviewingCreative.fileName}</p>
            </div>
            <a
              href={reviewingCreative.fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: '#EFF6FF', borderRadius: 8, color: '#1B4F8A', textDecoration: 'none', fontSize: '0.8125rem', fontWeight: 600, marginBottom: 16 }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Download artwork file
            </a>
            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: 6 }}>
                Note to agency (required if requesting changes)
              </label>
              <textarea
                value={reviewNote}
                onChange={e => setReviewNote(e.target.value)}
                placeholder="e.g. Bleed is missing, logo is cut off on the right side…"
                rows={3}
                style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #E2E8F0', borderRadius: 8, fontSize: '0.8125rem', fontFamily: 'inherit', resize: 'vertical', outline: 'none', boxSizing: 'border-box', color: '#0F172A' }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                disabled={reviewSaving}
                onClick={async () => {
                  setReviewSaving(true);
                  await supabase.from('creative_uploads').update({ status: 'changes_requested', notes: reviewNote || null }).eq('id', reviewingCreative.creativeId);
                  setCreativesByBooking(prev => ({ ...prev, [reviewingCreative.bookingId]: { ...prev[reviewingCreative.bookingId], status: 'changes_requested', notes: reviewNote || null } }));
                  setReviewSaving(false);
                  setReviewingCreative(null);
                  showToast('Change request sent to agency');
                }}
                style={{ padding: '10px', background: '#fff', color: '#DC2626', border: '1.5px solid #FECACA', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 700, cursor: reviewSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
              >
                Request changes
              </button>
              <button
                disabled={reviewSaving}
                onClick={async () => {
                  setReviewSaving(true);
                  await supabase.from('creative_uploads').update({ status: 'approved', reviewed_at: new Date().toISOString() }).eq('id', reviewingCreative.creativeId);
                  setCreativesByBooking(prev => ({ ...prev, [reviewingCreative.bookingId]: { ...prev[reviewingCreative.bookingId], status: 'approved' } }));
                  setReviewSaving(false);
                  setReviewingCreative(null);
                  showToast('Artwork approved — ready for print!');
                }}
                style={{ padding: '10px', background: '#10B981', color: '#fff', border: 'none', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 700, cursor: reviewSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', boxShadow: '0 2px 8px rgba(16,185,129,0.3)' }}
              >
                {reviewSaving ? '…' : '✓ Approve for print'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Invoices tab ── */}
      {activeTab === 'invoices' && (
        <div>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>Media Partner Invoices</h2>
              <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>Invoices you raise and send to agencies for your boards</p>
            </div>
            <button
              onClick={() => setShowMPIPanel(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1B4F8A', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              + Create Invoice
            </button>
          </div>

          {/* ── MPO-pending section ── */}
          {(() => {
            // Bookings where agency issued an MPO and no MPI has been raised yet for that booking
            const invoicedBookingIds = new Set(
              ownerInvoices.flatMap(inv => (inv.items ?? []).map((it: { booking_id?: string | null }) => it.booking_id).filter(Boolean))
            );
            const mpoBookings = bookings.filter(b =>
              b.mpo_issued_at &&
              !invoicedBookingIds.has(b.id)
            );
            if (mpoBookings.length === 0) return null;
            return (
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', flexShrink: 0 }} />
                  <h3 style={{ fontSize: '0.875rem', fontWeight: 700, color: '#92400E', margin: 0 }}>MPO Received — Invoice Required</h3>
                  <span style={{ fontSize: '0.6875rem', fontWeight: 700, background: '#FEF3C7', color: '#92400E', padding: '2px 8px', borderRadius: 999 }}>{mpoBookings.length}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {mpoBookings.map(b => (
                    <div key={b.id} style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 38, height: 38, background: '#FEF3C7', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.125rem', flexShrink: 0 }}>📄</div>
                        <div>
                          <p style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', margin: '0 0 2px' }}>{b.boards?.name}</p>
                          <p style={{ fontSize: '0.75rem', color: '#92400E', margin: '0 0 1px', fontWeight: 600 }}>MPO: {b.mpo_number} · From: {b.mpo_agency_name}</p>
                          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>
                            {b.campaigns?.name} · ₦{Number(b.agreed_rate ?? b.offered_rate).toLocaleString('en-NG')}/mo ·
                            Issued {new Date(b.mpo_issued_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setMpiForm({
                            bookingId: b.id,
                            agencyName: b.mpo_agency_name || '',
                            agencyEmail: '',
                            dueDate: '',
                            notes: `Re: MPO ${b.mpo_number}`,
                            taxRate: '0',
                          });
                          setShowMPIPanel(true);
                        }}
                        style={{ background: '#F59E0B', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                      >
                        Create Invoice →
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Status legend */}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { status: 'draft', label: 'Draft', bg: '#F1F5F9', color: '#475569' },
              { status: 'sent', label: 'Sent to Agency', bg: '#EFF6FF', color: '#1D4ED8' },
              { status: 'acknowledged', label: 'Compiled by Agency', bg: '#F5F3FF', color: '#3730A3' },
              { status: 'paid', label: 'Paid', bg: '#ECFDF5', color: '#065F46' },
            ].map(s => (
              <span key={s.status} style={{ fontSize: '0.6875rem', fontWeight: 600, background: s.bg, color: s.color, padding: '3px 10px', borderRadius: 999 }}>{s.label}: {ownerInvoices.filter(i => i.status === s.status).length}</span>
            ))}
          </div>

          {ownerInvoices.length === 0 ? (
            <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, padding: '3rem', textAlign: 'center' }}>
              <p style={{ fontSize: '2rem', margin: '0 0 8px' }}>🧾</p>
              <p style={{ fontSize: '0.9375rem', fontWeight: 600, color: '#0F172A', margin: '0 0 4px' }}>No invoices yet</p>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: '0 0 16px' }}>Create your first media partner invoice to send to an agency</p>
              <button onClick={() => setShowMPIPanel(true)} style={{ background: '#1B4F8A', color: '#fff', border: 'none', padding: '9px 18px', borderRadius: 9, fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Create Invoice</button>
            </div>
          ) : (
            <div className="table-scroll" style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 12, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC' }}>
                    {['Invoice #', 'Agency', 'Items', 'Amount', 'Due', 'Status', 'Actions'].map(h => (
                      <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: '0.6875rem', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ownerInvoices.map((inv, i) => {
                    const sc: Record<string, { bg: string; color: string; label: string }> = {
                      draft:        { bg: '#F1F5F9', color: '#475569', label: 'Draft' },
                      sent:         { bg: '#EFF6FF', color: '#1D4ED8', label: 'Sent' },
                      acknowledged: { bg: '#F5F3FF', color: '#3730A3', label: 'Compiled' },
                      paid:         { bg: '#ECFDF5', color: '#065F46', label: 'Paid' },
                      overdue:      { bg: '#FEF2F2', color: '#991B1B', label: 'Overdue' },
                    };
                    const cfg = sc[inv.status] ?? sc.draft;
                    return (
                      <tr key={inv.id} style={{ borderBottom: i < ownerInvoices.length - 1 ? '1px solid #F8FAFC' : 'none' }}>
                        <td style={{ padding: '12px 14px' }}>
                          <a href={`/dashboard/owner/invoices/${inv.id}`} style={{ fontSize: '0.8125rem', fontWeight: 700, color: '#1B4F8A', fontFamily: 'monospace', textDecoration: 'none' }}>{inv.invoice_number}</a>
                          {inv.compiled_invoice_id && <span style={{ display: 'block', fontSize: '0.625rem', color: '#8B5CF6', fontWeight: 600, marginTop: 2 }}>↗ Compiled into client invoice</span>}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A', margin: 0 }}>{inv.client_name}</p>
                          {inv.campaign && <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '2px 0 0' }}>{inv.campaign.name}</p>}
                        </td>
                        <td style={{ padding: '12px 14px', fontSize: '0.8125rem', color: '#64748B' }}>{inv.items?.length ?? 0} item{(inv.items?.length ?? 0) !== 1 ? 's' : ''}</td>
                        <td style={{ padding: '12px 14px', fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace' }}>
                          ₦{Number(inv.total_amount).toLocaleString('en-NG')}
                        </td>
                        <td style={{ padding: '12px 14px', fontSize: '0.8125rem', color: inv.due_date && new Date(inv.due_date) < new Date() && inv.status !== 'paid' ? '#DC2626' : '#64748B' }}>
                          {inv.due_date ? new Date(inv.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—'}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: cfg.bg, color: cfg.color, padding: '3px 9px', borderRadius: 999, fontSize: '0.6875rem', fontWeight: 600 }}>
                            {cfg.label}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
                            <a href={`/dashboard/owner/invoices/${inv.id}`} style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748B', textDecoration: 'none', background: '#F8FAFC', border: '1px solid #E2E8F0', padding: '3px 9px', borderRadius: 6 }}>View →</a>
                            {inv.status === 'draft' && (
                              <button
                                onClick={() => sendMPI(inv.id)}
                                style={{ fontSize: '0.75rem', fontWeight: 600, color: '#1B4F8A', background: '#EFF6FF', border: 'none', padding: '3px 9px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit' }}
                              >
                                Send to Agency →
                              </button>
                            )}
                            {inv.status === 'acknowledged' && (
                              <a href={`/invoice/${inv.compiled_invoice_id}`} target="_blank" style={{ fontSize: '0.75rem', fontWeight: 600, color: '#8B5CF6', textDecoration: 'none' }}>Client invoice →</a>
                            )}
                            {inv.status === 'paid' && (
                              <span style={{ fontSize: '0.75rem', color: '#10B981', fontWeight: 600 }}>✓ Paid</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Create MPI Panel */}
          {showMPIPanel && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
              onClick={e => { if (e.target === e.currentTarget) setShowMPIPanel(false); }}
            >
              <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 560, padding: '24px 24px 32px', maxHeight: '90vh', overflowY: 'auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>Create Media Partner Invoice</h3>
                  <button onClick={() => setShowMPIPanel(false)} style={{ background: 'none', border: 'none', fontSize: '1.25rem', color: '#94A3B8', cursor: 'pointer', lineHeight: 1 }}>×</button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {/* Booking selector */}
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Select Booking *</label>
                    <select
                      value={mpiForm.bookingId}
                      onChange={e => setMpiForm(f => ({ ...f, bookingId: e.target.value }))}
                      style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', background: '#fff', color: '#0F172A' }}
                    >
                      <option value="">— Select a booking —</option>
                      {bookings.filter(b => ['agreed', 'signed', 'live', 'complete'].includes(b.status)).map(b => (
                        <option key={b.id} value={b.id}>
                          {b.boards?.name} · {b.campaigns?.name} · ₦{Number(b.agreed_rate ?? b.offered_rate).toLocaleString('en-NG')}
                        </option>
                      ))}
                    </select>
                    {bookings.filter(b => ['agreed', 'signed', 'live', 'complete'].includes(b.status)).length === 0 && (
                      <p style={{ fontSize: '0.6875rem', color: '#F59E0B', margin: '4px 0 0' }}>No agreed/active bookings found. Bookings must be agreed/signed/live to invoice.</p>
                    )}
                  </div>

                  {/* Agency name */}
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Agency Name *</label>
                    <input
                      type="text"
                      placeholder="e.g. MediaReach OMD"
                      value={mpiForm.agencyName}
                      onChange={e => setMpiForm(f => ({ ...f, agencyName: e.target.value }))}
                      style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', boxSizing: 'border-box' }}
                    />
                  </div>

                  {/* Agency email */}
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Agency Email (optional)</label>
                    <input
                      type="email"
                      placeholder="agency@example.com"
                      value={mpiForm.agencyEmail}
                      onChange={e => setMpiForm(f => ({ ...f, agencyEmail: e.target.value }))}
                      style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', boxSizing: 'border-box' }}
                    />
                  </div>

                  {/* Due date + VAT */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Due Date</label>
                      <input
                        type="date"
                        value={mpiForm.dueDate}
                        onChange={e => setMpiForm(f => ({ ...f, dueDate: e.target.value }))}
                        style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>VAT %</label>
                      <input
                        type="number"
                        min="0"
                        max="25"
                        value={mpiForm.taxRate}
                        onChange={e => setMpiForm(f => ({ ...f, taxRate: e.target.value }))}
                        style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', boxSizing: 'border-box' }}
                      />
                    </div>
                  </div>

                  {/* Notes */}
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Notes (optional)</label>
                    <textarea
                      rows={3}
                      placeholder="Payment terms, bank details, etc."
                      value={mpiForm.notes}
                      onChange={e => setMpiForm(f => ({ ...f, notes: e.target.value }))}
                      style={{ width: '100%', padding: '9px 12px', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: '0.875rem', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
                    <button
                      onClick={() => setShowMPIPanel(false)}
                      style={{ flex: 1, padding: '10px', borderRadius: 9, border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: '0.875rem', fontWeight: 600, color: '#64748B', cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={createMPI}
                      disabled={mpiSaving}
                      style={{ flex: 2, padding: '10px', borderRadius: 9, border: 'none', background: mpiSaving ? '#94A3B8' : '#1B4F8A', fontSize: '0.875rem', fontWeight: 700, color: '#fff', cursor: mpiSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
                    >
                      {mpiSaving ? 'Creating…' : 'Create Invoice'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Rate Card tab ── */}
      {activeTab === 'rate-card' && (
        <RateCardTab boards={boards} formatNaira={formatNaira} onSave={() => showToast('Rate card saved')} />
      )}

      <OnboardingWizard role="owner" userName={wizardName} />
    </div>
  );
}

// ── Page export ────────────────────────────────────────────────────────────

export default function OwnerDashboardPage() {
  return (
    <RoleGuard role="owner">
      <OwnerContent />
    </RoleGuard>
  );
}
