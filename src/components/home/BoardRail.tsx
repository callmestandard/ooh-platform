'use client';

/** A strip of real boards on the home page. Swipe, drag, or use the arrows. */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import BoardPhoto from '@/components/ui/BoardPhoto';
import { boardFormatLabel } from '@/lib/board-formats';
import { boardPath } from '@/lib/public-links';
import { displayName } from '@/lib/display-name';
import { carryBoard } from '@/lib/board-carry';
import type { HomeBoard } from './NightMap';

/** Verified boards with a readable name, a few from each city so one city can't fill the strip. */
function choose(boards: HomeBoard[]) {
  const perCity = new Map<string, number>();
  return boards.filter(b => {
    const name = displayName(b.name), city = b.city ?? '';
    if (b.verification_status === 'pending' || !b.photo_urls?.[0] || !/^[A-Za-z]/.test(name) || name.length < 12 || name.length > 60) return false;
    const n = perCity.get(city) ?? 0;
    if (n >= 3) return false;
    perCity.set(city, n + 1);
    return true;
  }).slice(0, 12);
}

export default function BoardRail({ boards }: { boards: HomeBoard[] | null }) {
  const rail = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const picks = boards ? choose(boards) : null;

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const check = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
    check();
    el.addEventListener('scroll', check, { passive: true });
    return () => el.removeEventListener('scroll', check);
  }, [boards]);

  if (picks && !picks.length) return null;
  const move = (dir: number) => rail.current?.scrollBy({ left: dir * rail.current.clientWidth * 0.7, behavior: 'smooth' });

  return (
    <section className="rl">
      <style>{CSS}</style>
      <div className="rl-head">
        <h2>Boards you can ask for</h2>
        <div className="rl-move">
          <button type="button" onClick={() => move(-1)} disabled={edge.start} aria-label="Earlier boards"><Chevron d="m15 5-7 7 7 7" /></button>
          <button type="button" onClick={() => move(1)} disabled={edge.end} aria-label="More boards"><Chevron d="m9 5 7 7-7 7" /></button>
        </div>
      </div>
      <div ref={rail} className="rl-rail" tabIndex={-1}>
        {picks ? picks.map(b => (
          <Link key={b.id} href={boardPath(b)} className="rl-card" onClick={() => carryBoard(b)}>
            <span className="rl-photo">
              <BoardPhoto src={b.photo_urls![0]} alt="" sizes="(max-width: 640px) 78vw, 380px" />
            </span>
            <b>{displayName(b.name)}</b>
            <span>{[b.city, boardFormatLabel(b.format), b.width && b.height ? `${b.width}m × ${b.height}m` : null].filter(Boolean).join(', ')}</span>
          </Link>
        )) : Array.from({ length: 5 }, (_, i) => <div key={i} className="rl-card" aria-hidden="true"><span className="rl-photo skeleton" /></div>)}
        <Link href="/marketplace" className="rl-all">See all {boards ? boards.length : ''} boards</Link>
      </div>
    </section>
  );
}

const Chevron = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const CSS = `
  .rl { background: #F3F8FC; padding: 100px 0 90px; --gut: max(40px, calc(50vw - 600px)); }
  .rl-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding: 0 var(--gut); margin-bottom: 28px; }
  .rl h2 { font-family: var(--font-archivo), 'Arial Black', sans-serif; font-stretch: 112%; font-weight: 800; font-size: clamp(2rem, 3.6vw, 3.25rem); line-height: 1; letter-spacing: -.03em; color: #0B2A52; margin: 0; }
  .rl-move { display: flex; gap: 8px; }
  .rl-move button { width: 46px; height: 46px; border-radius: 10px; border: 0; background: #0B2A52; color: #fff; display: grid; place-items: center; cursor: pointer; transition: transform .16s cubic-bezier(.23,1,.32,1), opacity .2s, background .15s; }
  .rl-move button:hover { background: #1B4F8A; } .rl-move button:active { transform: scale(.94); } .rl-move button:disabled { opacity: .25; cursor: default; }
  .rl-rail { display: flex; gap: 20px; overflow-x: auto; padding: 6px var(--gut) 18px; scroll-padding: 0 var(--gut); scroll-snap-type: x proximity; scrollbar-width: none; outline: none; }
  .rl-rail::-webkit-scrollbar { display: none; }
  .rl-card { flex: 0 0 min(380px, 78vw); scroll-snap-align: start; text-decoration: none; color: #0B2A52; display: flex; flex-direction: column; gap: 4px; }
  .rl-photo { position: relative; display: block; aspect-ratio: 16 / 10; border-radius: 6px; overflow: hidden; border: 6px solid #2B323D; margin-bottom: 12px; }
  .rl-photo img { transition: opacity .35s ease, transform .6s cubic-bezier(.23,1,.32,1) !important; }
  .rl-card b { font-size: 1.0625rem; line-height: 1.3; font-weight: 700; }
  .rl-card > span:last-child:not(.rl-photo) { font-size: .9375rem; color: #45607F; }
  .rl-all { flex: 0 0 240px; aspect-ratio: auto; align-self: flex-start; height: min(238px, 48.75vw); display: grid; place-items: center; text-align: center; padding: 20px; background: #FFC21A; color: #0B2A52; border-radius: 6px; font-weight: 700; font-size: 1.125rem; text-decoration: none; transition: background .15s, transform .16s cubic-bezier(.23,1,.32,1); }
  .rl-all:hover { background: #FFCE45; } .rl-all:active { transform: scale(.98); }
  @media (hover: hover) { .rl-card:hover img { transform: scale(1.05); } .rl-card:hover b { color: #1B4F8A; } }
  @media (max-width: 720px) { .rl { padding: 64px 0 56px; --gut: 20px; } .rl-move { display: none; } .rl-rail { gap: 14px; } }
`;
