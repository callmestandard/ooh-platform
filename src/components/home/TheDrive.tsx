'use client';

/**
 * The top of the home page: a drive down a Nigerian highway. The visitor types
 * a brand and sees it on a billboard; scrolling drives past three boards that
 * explain how booking works, while the afternoon turns to night.
 *
 * All the words are normal HTML on top of the 3D picture, so the page reads and
 * works without it (old phones, reduced motion, search engines).
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Brand, RoadScene } from './road-scene';

const PAINTS = [
  { name: 'Yellow', bg: '#FFC21A', ink: '#0B2A52' },
  { name: 'Red', bg: '#D8262C', ink: '#FFFFFF' },
  { name: 'Green', bg: '#0A7A43', ink: '#FFFFFF' },
  { name: 'Blue', bg: '#0E4FB3', ink: '#FFFFFF' },
  { name: 'White', bg: '#FFFFFF', ink: '#0B2A52' },
];
const DEFAULT_TEXT = 'Your brand here';

const STEPS = [
  { title: 'Find the right spot', body: 'Browse real boards by city and road, with photos, size and format. Save the ones you like.', side: 'right' },
  { title: 'Get a written quotation', body: 'Send your dates. We check with the media owner that the board is free, then quote you.', side: 'low' },
  { title: 'We confirm the booking', body: 'Accept the quotation online and our team confirms it with the owner. Nothing is booked until then.', side: 'left' },
] as const;
const STOPS = STEPS.length + 2; // hero + steps + finish

export default function TheDrive() {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<RoadScene | null>(null);
  const [text, setText] = useState('');
  const [paint, setPaint] = useState(0);
  const [stop, setStop] = useState(0);
  const [mode, setMode] = useState<'loading' | 'live' | 'flat'>('loading');

  const brand: Brand = { text: text.trim() || DEFAULT_TEXT, bg: PAINTS[paint].bg, ink: PAINTS[paint].ink };
  const latest = useRef(brand);
  useEffect(() => { latest.current = brand; scene.current?.setBrand(brand); });

  useEffect(() => {
    const el = root.current, cv = canvas.current;
    if (!el || !cv) return;
    let gone = false;
    const cleanups: (() => void)[] = [];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    // Very small phones and data saver get the plain version.
    const light = (nav.deviceMemory ?? 8) <= 1 || !!nav.connection?.saveData;

    const start = async () => {
      try {
        if (light) throw new Error('light device');
        const [{ createRoadScene }] = await Promise.all([import('./road-scene'), document.fonts.ready]);
        if (gone) return;
        const font = getComputedStyle(el).getPropertyValue('--font-archivo').trim() || 'Arial Black, sans-serif';
        const s = createRoadScene(cv, { brand: latest.current, font, still });
        scene.current = s;
        cleanups.push(() => { s.dispose(); scene.current = null; });
        setMode('live');

        const onScroll = () => {
          const room = el.offsetHeight - window.innerHeight;
          const p = room > 0 ? (window.scrollY - el.offsetTop) / room : 0;
          s.setProgress(p);
          setStop(Math.round(Math.min(1, Math.max(0, p)) * (STOPS - 1)));
        };
        const onPointer = (e: PointerEvent) => {
          if (e.pointerType === 'mouse') s.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
        };
        // Only draw while it is on screen.
        const seen = new IntersectionObserver(([e]) => s.setRunning(e.isIntersecting));
        const size = new ResizeObserver(() => { s.resize(); onScroll(); });
        const lost = (e: Event) => { e.preventDefault(); s.setRunning(false); setMode('flat'); };
        seen.observe(cv); size.observe(cv.parentElement!);
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('pointermove', onPointer, { passive: true });
        cv.addEventListener('webglcontextlost', lost);
        cleanups.push(() => {
          seen.disconnect(); size.disconnect();
          window.removeEventListener('scroll', onScroll);
          window.removeEventListener('pointermove', onPointer);
          cv.removeEventListener('webglcontextlost', lost);
        });
        onScroll();
      } catch {
        if (!gone) setMode('flat');
      }
    };
    start();
    return () => { gone = true; cleanups.forEach(f => f()); };
  }, []);

  const go = (i: number) => {
    const el = root.current;
    if (el) window.scrollTo({ top: el.offsetTop + (i / (STOPS - 1)) * (el.offsetHeight - window.innerHeight), behavior: 'smooth' });
  };

  return (
    <section ref={root} className="dr" data-mode={mode} data-stop={stop} aria-label="How OOH Platform works">
      <style>{CSS}</style>
      <div className="dr-stage">
        <canvas ref={canvas} className="dr-canvas" aria-hidden="true" />
        {mode === 'flat' && (
          <div className="dr-flat" aria-hidden="true">
            <div style={{ background: brand.bg, color: brand.ink }}>{brand.text}</div><i />
          </div>
        )}

        <div className="dr-shade" data-on={stop === 2 || stop === STOPS - 1} aria-hidden="true" />

        {/* Stop 0: the promise, and a board to play with */}
        <div className="dr-hero" data-on={stop === 0} inert={mode === 'live' && stop !== 0}>
          <h1>Find and book billboards across Nigeria</h1>
          <p>See real boards, ask for the ones you want, and get a written quotation from our team.</p>
          <div className="dr-try">
            <label htmlFor="dr-brand">See your brand up there</label>
            <div className="dr-try-row">
              <input id="dr-brand" value={text} maxLength={24} autoComplete="off" spellCheck={false}
                placeholder="Brand name" onChange={e => setText(e.target.value)} />
              <div className="dr-paints" role="group" aria-label="Board colour">
                {PAINTS.map((p, i) => (
                  <button key={p.name} type="button" aria-label={p.name} aria-pressed={i === paint} onClick={() => setPaint(i)} style={{ background: p.bg }} />
                ))}
              </div>
            </div>
          </div>
          <div className="dr-ctas">
            <Link href="/marketplace" className="dr-go" data-cta="explore">Find a board</Link>
            <Link href="/signup?role=owner" className="dr-alt">List your locations</Link>
          </div>
        </div>

        {/* Stops 1 to 3: how it works */}
        <ol className="dr-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} data-side={s.side} data-on={stop === i + 1}>
              <h2>{s.title}</h2>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>

        {/* Last stop: their board, at night */}
        <div className="dr-end" data-on={stop === STOPS - 1} inert={mode === 'live' && stop !== STOPS - 1}>
          <h2>{text.trim() ? `${text.trim()}, seen by the whole road` : 'Seen by the whole road, day and night'}</h2>
          <Link href="/marketplace" className="dr-go">Find a board</Link>
        </div>

        <nav className="dr-dots" aria-label="Stops on the road">
          {['Start', ...STEPS.map(s => s.title), 'Your board'].map((l, i) => (
            <button key={l} type="button" aria-label={l} aria-current={stop === i ? 'step' : undefined} onClick={() => go(i)} />
          ))}
        </nav>
        <button type="button" className="dr-cue" data-on={mode === 'live' && stop === 0} onClick={() => go(1)} tabIndex={stop === 0 ? 0 : -1}>
          Scroll to drive
        </button>
      </div>
    </section>
  );
}

const CSS = `
  .dr { position: relative; height: 520vh; background: #14284F; --out: cubic-bezier(.23,1,.32,1); }
  .dr-stage { position: sticky; top: 60px; height: calc(100vh - 60px); height: calc(100svh - 60px); min-height: 520px; overflow: hidden; background: linear-gradient(#559FE6, #B9DCF3 52%, #D6ECF8 70%, #C0693A 70.2%, #A95A30); }
  .dr-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; opacity: 0; transition: opacity .9s ease; }
  .dr[data-mode=live] .dr-canvas { opacity: 1; }
  .dr h1, .dr h2 { font-family: var(--font-archivo), 'Arial Black', sans-serif; font-stretch: 112%; font-weight: 800; letter-spacing: -.03em; text-wrap: balance; margin: 0; }

  .dr-go, .dr-alt { display: inline-flex; align-items: center; justify-content: center; min-height: 54px; padding: 0 28px; border-radius: 10px; font-size: 1.0625rem; font-weight: 700; text-decoration: none; transition: transform .16s var(--out), background .16s, box-shadow .16s; }
  .dr-go { background: #FFC21A; color: #0B2A52; box-shadow: 0 5px 0 #C98F00; }
  .dr-go:hover { background: #FFCE45; transform: translateY(-1px); box-shadow: 0 6px 0 #C98F00; }
  .dr-go:active { transform: translateY(4px); box-shadow: 0 1px 0 #C98F00; }
  .dr-alt { background: #fff; color: #0B2A52; }
  .dr-alt:hover { background: #EAF3FA; } .dr-alt:active { transform: scale(.97); }

  .dr-hero { position: absolute; left: max(40px, calc(50vw - 640px)); top: 50%; width: min(560px, 44vw); transform: translateY(-54%); color: #0B2A52; transition: opacity .35s ease, transform .6s var(--out), visibility 0s; }
  .dr-hero h1 { font-size: clamp(2.5rem, 4.7vw, 4.5rem); line-height: .98; color: #0B2A52; }
  .dr-hero > p { font-size: 1.1875rem; line-height: 1.5; color: #0B2A52; margin: 20px 0 0; max-width: 25em; font-weight: 500; }
  .dr-try { margin-top: 26px; background: #fff; border-radius: 14px; padding: 14px 16px 16px; max-width: 470px; box-shadow: 0 18px 40px -20px rgba(11,42,82,.5); }
  .dr-try label { display: block; font-size: .875rem; font-weight: 600; color: #0B2A52; margin-bottom: 8px; }
  .dr-try-row { display: flex; gap: 14px; align-items: center; }
  .dr-try input { flex: 1; min-width: 0; height: 46px; border: 2px solid #C7D6E6; border-radius: 8px; padding: 0 12px; font: 600 1.0625rem 'Inter', sans-serif; color: #0B2A52; background: #fff; outline: none; transition: border-color .15s; }
  .dr-try input:focus { border-color: #0E4FB3; }
  .dr-try input::placeholder { color: #61758C; font-weight: 500; }
  .dr-paints { display: flex; gap: 6px; }
  .dr-paints button { width: 28px; height: 28px; border-radius: 50%; border: 1px solid rgba(11,42,82,.25); padding: 0; cursor: pointer; transition: transform .16s var(--out), box-shadow .16s; }
  .dr-paints button[aria-pressed=true] { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #0B2A52; }
  .dr-paints button:hover { transform: scale(1.1); } .dr-paints button:active { transform: scale(.94); }
  .dr-ctas { display: flex; gap: 12px; margin-top: 24px; flex-wrap: wrap; }

  .dr-steps { list-style: none; margin: 0; padding: 0; }
  .dr-steps li { position: absolute; width: min(430px, 38vw); color: #fff; }
  .dr-steps h2, .dr-end h2 { font-size: clamp(2rem, 3.7vw, 3.375rem); line-height: 1; color: inherit; }
  .dr-steps p { font-size: 1.1875rem; line-height: 1.5; margin: 16px 0 0; color: inherit; font-weight: 500; }
  .dr-steps li[data-side=right] { right: max(40px, calc(50vw - 640px)); top: 24%; color: #0B2A52; }
  .dr-steps li[data-side=left] { left: max(40px, calc(50vw - 640px)); top: 24%; }
  .dr-steps li[data-side=low] { left: max(40px, calc(50vw - 640px)); bottom: 7%; width: min(760px, 70vw); }
  .dr-shade { position: absolute; inset: 50% 0 0; background: linear-gradient(transparent, rgba(9,20,44,.88) 62%); opacity: 0; transition: opacity .5s; pointer-events: none; }
  .dr-shade[data-on=true] { opacity: 1; }
  .dr-end { position: absolute; left: 0; right: 0; bottom: 6%; padding: 0 24px; display: flex; flex-direction: column; align-items: center; gap: 24px; text-align: center; color: #fff; }
  .dr-end h2 { max-width: 18em; }

  /* One caption at a time, sliding the way the car moves. */
  .dr[data-mode=live] .dr-steps li, .dr[data-mode=live] .dr-end { opacity: 0; visibility: hidden; transform: translateY(34px); transition: opacity .28s ease, transform .6s var(--out), visibility 0s .3s; }
  .dr[data-mode=live] .dr-steps li[data-on=true], .dr[data-mode=live] .dr-end[data-on=true] { opacity: 1; visibility: visible; transform: none; transition: opacity .5s ease .08s, transform .7s var(--out) .05s, visibility 0s; }
  .dr[data-mode=live] .dr-hero[data-on=false] { opacity: 0; visibility: hidden; transform: translateY(calc(-54% - 40px)); transition: opacity .28s ease, transform .6s var(--out), visibility 0s .3s; }

  .dr-dots { position: absolute; right: 18px; top: 50%; transform: translateY(-50%); display: grid; gap: 2px; }
  .dr-dots button { width: 28px; height: 28px; padding: 0; border: 0; background: none; cursor: pointer; display: grid; place-items: center; }
  .dr-dots button::before { content: ''; width: 5px; height: 12px; border-radius: 2px; background: #fff; box-shadow: 0 0 0 1px rgba(11,42,82,.35); transition: height .3s var(--out), background .2s; }
  .dr-dots button[aria-current]::before { height: 26px; background: #FFC21A; }
  .dr-cue { position: absolute; left: 50%; bottom: 20px; translate: -50% 0; border: 0; border-radius: 8px; background: rgba(11,42,82,.82); color: #fff; font: 600 .875rem 'Inter', sans-serif; padding: 10px 16px; cursor: pointer; opacity: 0; visibility: hidden; transition: opacity .3s; }
  .dr-cue[data-on=true] { opacity: 1; visibility: visible; animation: drCue 1.8s ease-in-out 1.6s 3; }
  @keyframes drCue { 50% { transform: translateY(-7px); } }

  /* No 3D: a painted board, and the steps as a normal list. */
  .dr[data-mode=flat] { height: auto; }
  .dr[data-mode=flat] .dr-stage { position: relative; top: 0; height: auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 40px; padding: 48px max(24px, calc(50vw - 600px)) 0; }
  .dr[data-mode=flat] .dr-hero { position: static; transform: none; width: auto; max-width: 560px; }
  .dr[data-mode=flat] .dr-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; background: #0B2A52; margin: 0 calc(-1 * max(24px, calc(50vw - 600px))); padding: 48px max(24px, calc(50vw - 600px)); order: 3; }
  .dr[data-mode=flat] .dr-steps li { position: static; width: auto; color: #fff; }
  .dr[data-mode=flat] .dr-steps h2 { font-size: 1.5rem; }
  .dr[data-mode=flat] .dr-end, .dr[data-mode=flat] .dr-dots, .dr[data-mode=flat] .dr-cue, .dr[data-mode=flat] .dr-canvas, .dr[data-mode=flat] .dr-shade { display: none; }
  .dr-flat { position: absolute; right: max(24px, calc(50vw - 600px)); top: 90px; width: min(500px, 40vw); }
  .dr-flat div { aspect-ratio: 2; border: 10px solid #2B323D; display: grid; place-items: center; text-align: center; padding: 16px; font: 800 clamp(1.5rem, 4vw, 3.25rem)/1 var(--font-archivo), sans-serif; overflow-wrap: anywhere; }
  .dr-flat i { display: block; width: 26px; height: 190px; background: #4A5361; margin: 0 auto; }

  /* Reduced motion: the picture stays still and the steps are a plain list. */
  @media (prefers-reduced-motion: reduce) {
    .dr { height: auto; }
    .dr-stage { position: relative; top: 0; height: calc(100svh - 60px); overflow: visible; }
    .dr-steps { position: absolute; top: 100%; left: 0; right: 0; }
    .dr:not([data-mode=flat]) { padding-bottom: 300px; background: #0B2A52; }
    .dr:not([data-mode=flat]) .dr-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; padding: 48px max(24px, calc(50vw - 600px)); }
    .dr:not([data-mode=flat]) .dr-steps li { position: static; width: auto; opacity: 1; visibility: visible; transform: none; color: #fff; }
    .dr-steps h2 { font-size: 1.5rem; }
    .dr-end, .dr-dots, .dr-cue { display: none; }
  }

  @media (max-width: 860px) {
    .dr { height: 460vh; }
    .dr-stage { min-height: 480px; }
    .dr-hero { left: 20px; right: 20px; top: 22px; bottom: 20px; width: auto; transform: none; display: flex; flex-direction: column; }
    .dr[data-mode=live] .dr-hero[data-on=false] { transform: translateY(-30px); }
    .dr-hero h1 { font-size: clamp(2rem, 9.4vw, 3rem); }
    .dr-hero > p { font-size: 1rem; margin-top: 12px; }
    .dr-try { margin-top: auto; max-width: none; width: 100%; padding: 10px 12px 12px; }
    .dr-ctas { margin-top: 14px; flex-wrap: nowrap; }
    .dr-ctas a { flex: 1; padding: 0 10px; font-size: .9375rem; min-height: 50px; white-space: nowrap; }
    .dr-paints button { width: 26px; height: 26px; }
    .dr-steps li, .dr-steps li[data-side] { left: 0; right: 0; top: auto; bottom: 0; width: auto; padding: 24px 20px 30px; background: #0B2A52; color: #fff; }
    .dr-steps p { font-size: 1.0625rem; margin-top: 10px; }
    .dr-end { bottom: 0; padding: 60px 20px 34px; background: linear-gradient(transparent, rgba(9,20,44,.9) 40%); }
    .dr-dots { right: 4px; top: 42%; }
    .dr-cue { display: none; }
    .dr-shade[data-on=true] { opacity: 0; }
    .dr[data-mode=flat] .dr-steps { grid-template-columns: 1fr; }
    .dr-flat { display: none; }
    .dr[data-mode=flat] .dr-hero { gap: 0; padding-bottom: 32px; } .dr[data-mode=flat] .dr-try { margin-top: 24px; }
  }
  @media (max-width: 860px) and (prefers-reduced-motion: reduce) {
    .dr { height: auto; }
    .dr-stage { height: calc(100svh - 60px); }
    .dr:not([data-mode=flat]) { padding-bottom: 640px; }
    .dr:not([data-mode=flat]) .dr-steps { grid-template-columns: minmax(0, 1fr); gap: 0; padding: 24px 0; }
  }
  @media (max-height: 700px) and (min-width: 861px) {
    .dr-hero h1 { font-size: clamp(2.25rem, 3.9vw, 3.25rem); } .dr-try { margin-top: 16px; } .dr-ctas { margin-top: 16px; }
  }
`;
