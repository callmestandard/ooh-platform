'use client';

/**
 * Nigeria at night on the home page: every state with boards glows, and every
 * board with a known position is a light. The list and the map highlight each
 * other; choosing a state opens its boards.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MAP_H, MAP_W, STATES, toMap } from './nigeria-map';

export type HomeBoard = {
  id: string; name: string; city: string | null; state: string | null; area: string | null; format: string | null;
  width: number | null; height: number | null; latitude: number | null; longitude: number | null;
  photo_urls: string[] | null; verification_status: string | null;
};

const label = (s: string) => (s === 'FCT' ? 'Abuja (FCT)' : s);
const [LAGOS_X, LAGOS_Y] = toMap(3.4, 6.5);

export default function NightMap({ boards }: { boards: HomeBoard[] | null }) {
  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(false);
  const [on, setOn] = useState<string | null>(null);

  useEffect(() => {
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setLit(true); obs.disconnect(); } }, { threshold: 0.25 });
    if (root.current) obs.observe(root.current);
    return () => obs.disconnect();
  }, []);

  const { rows, cities } = useMemo(() => {
    const count = new Map<string, number>(), towns = new Set<string>();
    for (const b of boards ?? []) {
      const st = (b.state ?? '').trim();
      if (st) count.set(st, (count.get(st) ?? 0) + 1);
      if (b.city?.trim()) towns.add(b.city.trim());
    }
    return { rows: [...count].map(([state, n]) => ({ state, n })).sort((a, b) => b.n - a.n || a.state.localeCompare(b.state)), cities: towns.size };
  }, [boards]);
  const counts = useMemo(() => new Map(rows.map(r => [r.state, r.n])), [rows]);
  const most = rows[0]?.n ?? 1;

  const lights = useMemo(() => (boards ?? []).flatMap(b => {
    if (typeof b.latitude !== 'number' || typeof b.longitude !== 'number') return [];
    const [x, y] = toMap(b.longitude, b.latitude);
    if (x < 0 || y < 0 || x > MAP_W || y > MAP_H) return []; // a wrongly placed pin
    return [{ id: b.id, state: (b.state ?? '').trim(), x: Math.round(x), y: Math.round(y), wait: Math.hypot(x - LAGOS_X, y - LAGOS_Y) * 1.6 }];
  }), [boards]);

  if (boards && !rows.length) return null;
  const open = (state: string) => router.push(`/marketplace?state=${encodeURIComponent(state)}`);
  const hot = STATES.find(s => s.name === on);

  return (
    <section ref={root} id="states" className="nm" data-lit={lit && !!boards} data-boards-by-state>
      <style>{CSS}</style>
      <div className="nm-in">
        <div className="nm-side">
          <h2>{boards ? `${boards.length} boards in ${cities} cities` : 'Boards across Nigeria'}</h2>
          <p>Every light is a real board. Choose a state to see what is there.</p>
          <ul>
            {rows.map((r, i) => (
              <li key={r.state} style={{ '--w': r.n / most, '--d': `${i * 45}ms` } as React.CSSProperties}>
                <Link href={`/marketplace?state=${encodeURIComponent(r.state)}`} data-state-card data-on={on === r.state}
                  onMouseEnter={() => setOn(r.state)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(r.state)} onBlur={() => setOn(null)}>
                  <span>{label(r.state)}</span><b>{r.n}</b>
                </Link>
              </li>
            ))}
            {!boards && Array.from({ length: 10 }, (_, i) => <li key={i} className="nm-wait" />)}
          </ul>
        </div>

        <div className="nm-map">
          <svg viewBox={`-6 -6 ${MAP_W + 12} ${MAP_H + 12}`} role="img" aria-label="Map of Nigeria showing where boards are listed">
            {STATES.map(s => {
              const n = counts.get(s.name) ?? 0;
              return (
                <path key={s.name} d={s.d} className="nm-state" data-has={n > 0} data-on={on === s.name}
                  style={{ '--glow': n ? 0.22 + 0.5 * Math.sqrt(n / most) : 0 } as React.CSSProperties}
                  onMouseEnter={n ? () => setOn(s.name) : undefined} onMouseLeave={n ? () => setOn(null) : undefined}
                  onClick={n ? () => open(s.name) : undefined} />
              );
            })}
            <g className="nm-lights">
              {lights.map(l => (
                <g key={l.id} transform={`translate(${l.x} ${l.y})`} data-dim={!!on && on !== l.state}>
                  <circle r="11" className="nm-halo" style={{ transitionDelay: `${l.wait}ms` }} />
                  <circle r="3" className="nm-core" style={{ transitionDelay: `${l.wait}ms` }} />
                </g>
              ))}
            </g>
          </svg>
          {hot && counts.has(hot.name) && (
            <div className="nm-tip" style={{ left: `${(hot.cx / MAP_W) * 100}%`, top: `${(hot.cy / MAP_H) * 100}%` }} aria-hidden="true">
              {label(hot.name)} <b>{counts.get(hot.name)}</b>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const CSS = `
  .nm { background: linear-gradient(#0A1836, #0B2145 60%, #0B2A52); color: #fff; padding: 110px 0 120px; }
  .nm-in { max-width: 1280px; margin: 0 auto; padding: 0 40px; display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: 56px; align-items: center; }
  .nm h2 { font-family: var(--font-archivo), 'Arial Black', sans-serif; font-stretch: 112%; font-weight: 800; font-size: clamp(2rem, 3.6vw, 3.25rem); line-height: 1; letter-spacing: -.03em; color: #fff; margin: 0; text-wrap: balance; }
  .nm-side p { color: #C5D6EC; font-size: 1.0625rem; line-height: 1.5; margin: 16px 0 24px; }
  .nm ul { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 20px; }
  .nm li { break-inside: avoid; }
  .nm-wait { height: 38px; }
  .nm li a { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 38px; color: #E6EFFA; text-decoration: none; font-size: .9375rem; font-weight: 500; }
  .nm li a::before, .nm li a::after { content: ''; position: absolute; left: 0; bottom: 2px; height: 2px; }
  .nm li a::before { right: 0; background: rgba(255,255,255,.12); }
  .nm li a::after { width: 100%; background: #FFC21A; transform-origin: left; transform: scaleX(0); transition: transform .9s cubic-bezier(.23,1,.32,1) var(--d); }
  .nm[data-lit=true] li a::after { transform: scaleX(var(--w)); }
  .nm li a b { font-weight: 700; color: #FFC21A; font-variant-numeric: tabular-nums; }
  .nm li a[data-on=true] { color: #FFC21A; }
  .nm li a:focus-visible { outline: 2px solid #FFC21A; }
  .nm-map { position: relative; }
  .nm-map svg { display: block; width: 100%; height: auto; overflow: visible; }
  .nm-state { fill: #14325F; stroke: #0B1E40; stroke-width: 2; transition: fill .25s; }
  .nm-state[data-has=true] { cursor: pointer; }
  .nm[data-lit=true] .nm-state[data-has=true] { fill: color-mix(in srgb, #2C6FC4 calc(var(--glow) * 100%), #14325F); transition: fill .8s ease .2s; }
  .nm[data-lit=true] .nm-state[data-on=true] { fill: #3B82DB; transition: fill .15s; }
  .nm-lights { pointer-events: none; }
  .nm-lights g { transition: opacity .2s; } .nm-lights g[data-dim=true] { opacity: .3; }
  .nm-halo { fill: #FFC21A; opacity: 0; transition: opacity .7s ease; }
  .nm-core { fill: #FFF2C9; opacity: 0; transform: scale(.4); transition: opacity .3s ease, transform .5s cubic-bezier(.23,1,.32,1); }
  .nm[data-lit=true] .nm-halo { opacity: .2; } .nm[data-lit=true] .nm-core { opacity: 1; transform: none; }
  .nm-tip { position: absolute; translate: -50% -230%; background: #fff; color: #0B2A52; border-radius: 8px; padding: 7px 12px; font-size: .875rem; font-weight: 600; white-space: nowrap; pointer-events: none; box-shadow: 0 10px 24px -8px rgba(0,0,0,.5); transition: left .25s cubic-bezier(.23,1,.32,1), top .25s cubic-bezier(.23,1,.32,1); }
  .nm-tip b { margin-left: 6px; }
  @media (max-width: 980px) {
    .nm { padding: 64px 0 72px; }
    .nm-in { grid-template-columns: minmax(0, 1fr); gap: 28px; padding: 0 20px; }
    .nm-side { display: contents; } .nm-side h2 { order: 0; } .nm-side p { order: 1; margin: -12px 0 0; } .nm-map { order: 2; } .nm ul { order: 3; }
    .nm li a { min-height: 44px; }
  }
`;
