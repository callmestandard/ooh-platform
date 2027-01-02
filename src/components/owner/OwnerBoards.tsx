'use client';

/**
 * The owner's inventory: every board as a photo card or on the map, with what
 * is still missing from each one. Editing and status changes stay with the page.
 */

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import BoardPhoto from '@/components/ui/BoardPhoto';
import { VerificationBadge } from '@/lib/board-verification';
import { boardFormatLabel } from '@/lib/board-formats';
import { displayName } from '@/lib/display-name';
import type { MapBoard } from '@/app/marketplace/MarketplaceMap';

const MarketplaceMap = dynamic(() => import('@/app/marketplace/MarketplaceMap'), {
  ssr: false,
  loading: () => <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: '0.875rem' }}>Loading map…</div>,
});

export type OwnerBoard = {
  id: string; name: string; address: string | null; area: string | null; city: string | null; state: string | null;
  format: string; width: number | null; height: number | null; illuminated: boolean | null; asking_rate: number | null;
  latitude: number | null; longitude: number | null; photo_urls: string[] | null;
  status: 'available' | 'booked' | 'unavailable' | 'decommissioned'; verification_status: string | null;
};

const STATUS = {
  available: ['Available', '#047857'], booked: ['Booked', '#1D4ED8'],
  unavailable: ['Unavailable', '#B45309'], decommissioned: ['Archived', '#475569'],
} as const;

const GAPS = [
  { key: 'photo', add: 'Add a photo', filter: 'Need a photo', missing: (b: OwnerBoard) => !b.photo_urls?.some(Boolean) },
  { key: 'pin', add: 'Pin on the map', filter: 'Not on the map', missing: (b: OwnerBoard) => b.latitude == null || b.longitude == null },
  { key: 'size', add: 'Add the size', filter: 'Need a size', missing: (b: OwnerBoard) => !b.width || !b.height },
] as const;

export default function OwnerBoards<B extends OwnerBoard>({ boards, formatNaira, onEdit, onToggleStatus }: {
  boards: B[];
  formatNaira: (n: number) => string;
  onEdit: (b: B) => void;
  onToggleStatus: (b: B) => void;
}) {
  const [view, setView] = useState<'cards' | 'map'>('cards');
  const [gap, setGap] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const shown = useMemo(() => {
    const g = GAPS.find(x => x.key === gap);
    const q = query.trim().toLowerCase();
    return boards.filter(b => (!g || g.missing(b)) && (!q || [b.name, b.address, b.area, b.city].some(t => (t ?? '').toLowerCase().includes(q))));
  }, [boards, gap, query]);

  const mapBoards = useMemo<MapBoard[]>(() => shown.filter(b => b.latitude != null && b.longitude != null).map(b => ({
    id: b.id, name: displayName(b.name), area: b.area, city: b.city ?? '', format: b.format, photo_urls: b.photo_urls,
    verification_status: b.verification_status, latitude: b.latitude!, longitude: b.longitude!,
    rate: b.asking_rate ? formatNaira(b.asking_rate) : 'No rate yet', perMonth: !!b.asking_rate,
    digital: ['digital', 'led'].includes(b.format), size: b.width && b.height ? `${b.width}m × ${b.height}m` : null,
  })), [shown, formatNaira]);

  function share(b: B) {
    navigator.clipboard.writeText(`${window.location.origin}/boards/${b.id}`).then(() => {
      setCopied(b.id);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  return (
    <section aria-label="Your boards" data-owner-boards>
      <style>{CSS}</style>
      <div className="ob-bar">
        <div className="ob-find">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
          <input type="search" aria-label="Search your boards" placeholder="Search your boards…" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="ob-chips" role="group" aria-label="Show">
          <button type="button" aria-pressed={!gap} onClick={() => setGap(null)}>All <b>{boards.length}</b></button>
          {GAPS.map(g => {
            const n = boards.filter(g.missing).length;
            return n > 0 || gap === g.key ? (
              <button key={g.key} type="button" aria-pressed={gap === g.key} onClick={() => setGap(gap === g.key ? null : g.key)} data-gap={g.key}>{g.filter} <b>{n}</b></button>
            ) : null;
          })}
        </div>
        <div className="ob-view" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>Cards</button>
          <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')} data-owner-map>Map</button>
        </div>
      </div>

      {view === 'map' ? (
        <>
          <div className="ob-map">
            <MarketplaceMap boards={mapBoards} openLabel="Edit board" onOpen={id => { const b = boards.find(x => x.id === id); if (b) onEdit(b); }} />
          </div>
          {shown.length > mapBoards.length && (
            <p className="ob-note">{shown.length - mapBoards.length} of these boards {shown.length - mapBoards.length === 1 ? 'has' : 'have'} no pin yet, so buyers can’t find {shown.length - mapBoards.length === 1 ? 'it' : 'them'} on the map.</p>
          )}
        </>
      ) : shown.length === 0 ? (
        <p className="ob-none">{gap && !query ? 'Nothing left to fix here.' : 'No boards match.'} <button type="button" onClick={() => { setGap(null); setQuery(''); }}>Show all boards</button></p>
      ) : (
        <div className="ob-grid">
          {shown.map((b, i) => {
            const [label, color] = STATUS[b.status] ?? STATUS.available;
            const gaps = GAPS.filter(g => g.missing(b));
            const name = displayName(b.name);
            return (
              <article key={b.id} className="ob-card" data-owner-board={b.id}>
                <button type="button" className="ob-photo" onClick={() => onEdit(b)} aria-label={`Edit ${name}`}>
                  {b.photo_urls?.[0]
                    ? <BoardPhoto src={b.photo_urls[0]} alt="" eager={i < 3} sizes="(max-width: 640px) 100vw, 360px" />
                    : <span className="ob-blank" aria-hidden><i /><em>No photo yet</em></span>}
                  <span className="ob-status"><i style={{ background: color }} />{label}</span>
                </button>
                <div className="ob-body">
                  <h3>{name}</h3>
                  <p>{[b.area, b.city, b.state].filter((v, j, a) => v && a.indexOf(v) === j).join(', ') || 'No location yet'}</p>
                  <p>{[boardFormatLabel(b.format), b.width && b.height ? `${b.width}m × ${b.height}m` : null, b.illuminated ? 'Lit' : null].filter(Boolean).join(', ')}</p>
                  <div className="ob-line">
                    <span className="ob-rate">{b.asking_rate ? <>{formatNaira(b.asking_rate)}<small> a month</small></> : <small>No rate yet</small>}</span>
                    <VerificationBadge status={b.verification_status} small />
                  </div>
                  {gaps.length > 0 && (
                    <div className="ob-gaps">
                      {gaps.map(g => <button key={g.key} type="button" onClick={() => onEdit(b)}>{g.add}</button>)}
                    </div>
                  )}
                </div>
                <div className="ob-acts">
                  <button type="button" onClick={() => onEdit(b)}>Edit</button>
                  <button type="button" onClick={() => share(b)} aria-live="polite">{copied === b.id ? 'Link copied' : 'Copy link'}</button>
                  {(b.status === 'available' || b.status === 'unavailable') && (
                    <button type="button" onClick={() => onToggleStatus(b)}>{b.status === 'available' ? 'Mark unavailable' : 'Mark available'}</button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

const CSS = `
.ob-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; margin-bottom: 16px; }
.ob-bar button, .ob-acts button, .ob-gaps button, .ob-none button { font: 600 0.8125rem/1 inherit; font-family: inherit; cursor: pointer; touch-action: manipulation; }
.ob-find { position: relative; flex: 0 1 240px; color: #64748B; }
.ob-find svg { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); pointer-events: none; }
.ob-find input { width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px 0 35px; border: 1px solid #D5DFEA; border-radius: 10px; background: #fff; font: inherit; font-size: 0.875rem; color: #0F172A; outline: none; }
.ob-find input:focus { border-color: #1B4F8A; box-shadow: 0 0 0 3px rgba(27,79,138,.14); }
.ob-chips { display: flex; gap: 6px; flex-wrap: wrap; flex: 1; }
.ob-chips button { height: 36px; padding: 0 12px; border: 1px solid #D5DFEA; border-radius: 999px; background: #fff; color: #334155; white-space: nowrap; }
.ob-chips button b { font-variant-numeric: tabular-nums; color: #64748B; margin-left: 3px; }
.ob-chips button[aria-pressed=true] { background: #0B2A52; border-color: #0B2A52; color: #fff; }
.ob-chips button[aria-pressed=true] b { color: #FFC21A; }
.ob-view { display: flex; background: #E8EEF5; border-radius: 10px; padding: 3px; }
.ob-view button { height: 34px; padding: 0 16px; border: none; border-radius: 8px; background: none; color: #475569; }
.ob-view button[aria-pressed=true] { background: #fff; color: #0F172A; box-shadow: 0 1px 3px rgba(15,23,42,.14); }
.ob-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 18px; }
.ob-card { display: flex; flex-direction: column; background: #fff; border: 1px solid #DCE6F0; border-radius: 12px; overflow: hidden; }
.ob-photo { position: relative; display: block; width: 100%; height: 180px; padding: 0; border: none; background: #EAF0F6; cursor: pointer; overflow: hidden; }
.ob-status { position: absolute; left: 10px; bottom: 10px; display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: #fff; color: #0F172A; font: 600 0.75rem/1 inherit; font-family: inherit; }
.ob-status i { width: 7px; height: 7px; border-radius: 50%; }
.ob-blank { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px; padding-bottom: 18px; }
.ob-blank i { position: relative; width: 92px; height: 46px; border: 2px dashed #8FA6BF; border-radius: 4px; background: #fff; }
.ob-blank i::after { content: ''; position: absolute; left: 30px; right: 30px; top: 100%; height: 16px; border: solid #8FA6BF; border-width: 0 2px; }
.ob-blank em { font-style: normal; font-size: 0.8125rem; color: #52667D; }
.ob-body { padding: 14px 16px 12px; flex: 1; display: flex; flex-direction: column; }
.ob-body h3 { margin: 0 0 4px; font-size: 0.9375rem; font-weight: 700; line-height: 1.3; color: #0F172A; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ob-body p { margin: 0 0 2px; font-size: 0.8125rem; color: #526175; line-height: 1.45; }
.ob-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 10px; }
.ob-rate { font-size: 1rem; font-weight: 800; color: #0F172A; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ob-rate small { font-size: 0.8125rem; font-weight: 500; color: #64748B; }
.ob-gaps { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.ob-gaps button { min-height: 32px; padding: 0 11px; border: none; border-radius: 8px; background: #FFF3CC; color: #6B4700; }
.ob-gaps button:hover { background: #FFE699; }
.ob-acts { display: flex; border-top: 1px solid #E8EDF2; }
.ob-acts button { flex: 1 1 auto; min-height: 44px; padding: 0 8px; border: none; background: none; color: #1B4F8A; white-space: nowrap; }
.ob-acts button + button { border-left: 1px solid #E8EDF2; }
.ob-acts button:hover { background: #F3F7FB; }
.ob-bar button:focus-visible, .ob-card button:focus-visible, .ob-none button:focus-visible { outline: 2px solid #1B4F8A; outline-offset: -2px; }
.ob-map { height: min(66vh, 640px); border: 1px solid #DCE6F0; border-radius: 12px; overflow: hidden; }
.ob-note { margin: 10px 2px 0; font-size: 0.8125rem; color: #526175; }
.ob-none { margin: 0; padding: 48px 16px; text-align: center; font-size: 0.875rem; color: #526175; }
.ob-none button { border: none; background: none; color: #1B4F8A; }
@media (max-width: 640px) {
  .ob-find { flex: 1 1 100%; order: -2; }
  .ob-find input { font-size: 1rem; }
  .ob-view { order: -1; flex: 1 1 100%; } .ob-view button { flex: 1; }
  .ob-chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  .ob-grid { grid-template-columns: 1fr; }
}
`;
